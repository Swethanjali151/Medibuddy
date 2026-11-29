import assert from 'node:assert/strict';
import test from 'node:test';
import { startServer } from '../server/app.js';
import { getRuntimeConfig } from '../server/config.js';
import { createDatabase } from '../server/db.js';
import { createEmailService } from '../server/emailService.js';
import { processWebhookRequest } from '../server/routerEngine.js';
import { EXPECTED_SAMPLE_SUMMARY, SAMPLE_CALL_OUTCOMES } from '../server/sampleData.js';

function createTestConfig(overrides = {}) {
  return {
    ...getRuntimeConfig({ NODE_ENV: 'test' }),
    port: 0,
    webhookSecret: 'unit-test-secret-xyz',
    emailMode: 'simulator',
    testRecipientEmail: 'test-inbox@medibuddy-test.local',
    dbPath: ':memory:',
    ...overrides,
  };
}

test('HTTP concurrent 12-request sample burst yields exact 5 FCR, 7 Non-FCR, 6 emails, 1 suppressed', async () => {
  const config = createTestConfig();
  const srv = await startServer(config);

  try {
    const responses = await Promise.all(
      SAMPLE_CALL_OUTCOMES.map(async (item) => {
        const res = await fetch(`${srv.baseUrl}/api/webhook/call-outcome`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-webhook-secret': config.webhookSecret,
          },
          body: JSON.stringify(item.payload),
        });
        return { label: item.label, status: res.status, body: await res.json() };
      }),
    );

    for (const r of responses) {
      assert.equal(r.status, 200, `${r.label} should return HTTP 200`);
      assert.equal(r.body.ok, true);
    }

    const state = srv.db.getState();
    assert.equal(state.stats.fcrCount, EXPECTED_SAMPLE_SUMMARY.fcrRows);
    assert.equal(state.stats.nonFcrCount, EXPECTED_SAMPLE_SUMMARY.nonFcrRows);
    assert.equal(state.stats.emailsSent, EXPECTED_SAMPLE_SUMMARY.emailsSent);
    assert.equal(state.stats.duplicatesSuppressed, EXPECTED_SAMPLE_SUMMARY.duplicatesSuppressed);
    assert.equal(state.stats.emailsFailed, 0);
    assert.equal(state.emails.length, 6);

    // Verify FCR includes all 3 repeats for TEST-CUST-1001
    const cust1001Fcr = state.fcrRequests.filter((r) => r.customer_number === 'TEST-CUST-1001');
    assert.equal(cust1001Fcr.length, 3);

    // Verify TEST-CUST-2001 DIAGNOSTIC_CENTRE_CHANGE on Oct 24 has 1 SENT and 1 DUPLICATE_SUPPRESSED
    const oct24Diag = state.nonFcrRequests.filter(
      (r) =>
        r.customer_number === 'TEST-CUST-2001' &&
        r.issue === 'DIAGNOSTIC_CENTRE_CHANGE' &&
        r.day_ist === '2026-10-24',
    );
    assert.equal(oct24Diag.length, 2);
    assert.equal(oct24Diag.filter((r) => r.email_status === 'SENT').length, 1);
    assert.equal(oct24Diag.filter((r) => r.email_status === 'DUPLICATE_SUPPRESSED').length, 1);

    // Verify midnight rollover on Oct 25 sent a new email
    const oct25Diag = state.nonFcrRequests.filter(
      (r) =>
        r.customer_number === 'TEST-CUST-2001' &&
        r.issue === 'DIAGNOSTIC_CENTRE_CHANGE' &&
        r.day_ist === '2026-10-25',
    );
    assert.equal(oct25Diag.length, 1);
    assert.equal(oct25Diag[0].email_status, 'SENT');
  } finally {
    await srv.stop();
  }
});

test('Atomic lock eliminates race conditions across 50 simultaneous identical Non-FCR requests with async email delay', async () => {
  const config = createTestConfig();
  const db = createDatabase(':memory:');
  const emailService = createEmailService(config);

  try {
    const payload = {
      customer_number: 'RACE-CUST-001',
      issue: 'FACILITIES_COMPLAINT',
      timestamp: '2026-10-25T14:00:00+05:30',
      service: 'LAB_TESTS',
    };

    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        processWebhookRequest({
          headers: { 'x-webhook-secret': config.webhookSecret },
          body: payload,
          config,
          db,
          emailService,
          testOptions: { simulateDelayMs: 35 },
        }),
      ),
    );

    const sent = results.filter((r) => r.body.emailStatus === 'SENT');
    const suppressed = results.filter((r) => r.body.emailStatus === 'DUPLICATE_SUPPRESSED');

    assert.equal(sent.length, 1, 'Exactly 1 email must win the atomic lock');
    assert.equal(suppressed.length, 49, 'All 49 concurrent duplicates must be suppressed');

    const state = db.getState();
    assert.equal(state.emails.length, 1);
    assert.equal(state.nonFcrRequests.length, 50);
  } finally {
    db.close();
  }
});

test('High-throughput burst (120 parallel HTTP requests) completes cleanly with zero lock errors', async () => {
  const config = createTestConfig();
  const srv = await startServer(config);

  try {
    const burst = Array.from({ length: 120 }, (_, i) => {
      const cust = `BURST-${String(i % 20).padStart(3, '0')}`;
      const isFcr = i % 3 === 0;
      return {
        customer_number: cust,
        issue: isFcr ? 'APPOINTMENT_STATUS' : 'HUMAN_AGENT_REQUEST',
        timestamp: '2026-10-25T12:00:00+05:30',
        service: i % 2 === 0 ? 'SURGERY' : 'ONLINE_CONSULTATION',
      };
    });

    const responses = await Promise.all(
      burst.map((payload) =>
        fetch(`${srv.baseUrl}/api/webhook/call-outcome`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-webhook-secret': config.webhookSecret,
          },
          body: JSON.stringify(payload),
        }),
      ),
    );

    assert.equal(
      responses.every((r) => r.status === 200),
      true,
    );

    const state = srv.db.getState();
    assert.equal(state.stats.totalProcessed, 120);
    assert.equal(state.stats.fcrCount, 40);
    assert.equal(state.stats.nonFcrCount, 80);
    assert.equal(state.stats.emailsSent, state.emails.length);
  } finally {
    await srv.stop();
  }
});

test('Email provider failure marks FAILED (not SENT), leaves Email Sent At blank, and allows retry', async () => {
  const config = createTestConfig();
  const db = createDatabase(':memory:');
  const emailService = createEmailService(config);

  try {
    const payload = {
      customer_number: 'FAIL-CUST-100',
      issue: 'HUMAN_AGENT_REQUEST',
      timestamp: '2026-10-25T16:00:00+05:30',
      service: 'SURGERY',
    };

    const failedAttempt = await processWebhookRequest({
      headers: { 'x-webhook-secret': config.webhookSecret },
      body: payload,
      config,
      db,
      emailService,
      testOptions: { simulateFailure: true },
    });

    assert.equal(failedAttempt.statusCode, 200);
    assert.equal(failedAttempt.body.emailStatus, 'FAILED');
    assert.equal(failedAttempt.body.emailSentAt, '');

    // Retry succeeds because IN_FLIGHT lock was released on provider failure
    const retryAttempt = await processWebhookRequest({
      headers: { 'x-webhook-secret': config.webhookSecret },
      body: payload,
      config,
      db,
      emailService,
    });

    assert.equal(retryAttempt.statusCode, 200);
    assert.equal(retryAttempt.body.emailStatus, 'SENT');
    assert.ok(retryAttempt.body.emailSentAt.length > 0);
  } finally {
    db.close();
  }
});

test('Security & validation reject unauthorized or malformed calls without writing to sheets or sending email', async () => {
  const config = createTestConfig();
  const srv = await startServer(config);

  try {
    // 1. Missing header -> 401
    const unauth = await fetch(`${srv.baseUrl}/api/webhook/call-outcome`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(SAMPLE_CALL_OUTCOMES[0].payload),
    });
    assert.equal(unauth.status, 401);

    // 2. Wrong header -> 401
    const wrongAuth = await fetch(`${srv.baseUrl}/api/webhook/call-outcome`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': 'bad-secret',
      },
      body: JSON.stringify(SAMPLE_CALL_OUTCOMES[1].payload),
    });
    assert.equal(wrongAuth.status, 401);

    // 3. Malformed JSON -> 400 JSON
    const malformed = await fetch(`${srv.baseUrl}/api/webhook/call-outcome`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': config.webhookSecret,
      },
      body: '{"customer_number": "broken',
    });
    assert.equal(malformed.status, 400);
    const malformedJson = await malformed.json();
    assert.equal(malformedJson.ok, false);

    // 4. Unknown issue & missing offset -> 400
    const badPayload = await fetch(`${srv.baseUrl}/api/webhook/call-outcome`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-secret': config.webhookSecret,
      },
      body: JSON.stringify({
        customer_number: 'CUST-BAD',
        issue: 'UNKNOWN_ISSUE',
        timestamp: '2026-10-25T10:00:00',
        service: 'LAB_TESTS',
      }),
    });
    assert.equal(badPayload.status, 400);

    const state = srv.db.getState();
    assert.equal(state.fcrRequests.length, 0);
    assert.equal(state.nonFcrRequests.length, 0);
    assert.equal(state.emails.length, 0);
    assert.equal(state.rejections.length, 4);
  } finally {
    await srv.stop();
  }
});
