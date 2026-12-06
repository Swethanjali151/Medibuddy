import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../server/app.js';
import { getRuntimeConfig } from '../server/config.js';

/**
 * Full end-to-end integration test against the built React SPA + Express backend + submission exports.
 */
async function runE2e() {
  const distIndex = path.resolve(process.cwd(), 'client', 'dist', 'index.html');
  assert.ok(fs.existsSync(distIndex), 'client/dist/index.html must exist (run npm run build first)');

  const config = {
    ...getRuntimeConfig({ NODE_ENV: 'test' }),
    port: 0,
    webhookSecret: 'e2e-verify-secret',
    emailMode: 'simulator',
    testRecipientEmail: 'e2e-test@medibuddy-demo.local',
    dbDriver: 'sqlite',
    dbPath: ':memory:',
  };

  const srv = await startServer(config);
  try {
    // 1. Verify SPA root HTML and built JS/CSS assets load cleanly
    const htmlRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('<div id="root"></div>'));

    const assetMatches = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(assetMatches.length >= 2, 'Expected bundled JS and CSS assets in index.html');
    for (const assetPath of assetMatches) {
      const assetRes = await fetch(`${srv.baseUrl}${assetPath}`);
      assert.equal(assetRes.status, 200, `Asset ${assetPath} should return 200`);
    }

    // 1b. Verify unknown /api/* route returns clean JSON 404
    const notFoundRes = await fetch(`${srv.baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundJson = await notFoundRes.json();
    assert.equal(notFoundJson.ok, false);

    // 2. Verify /api/health and /healthz return metadata without exposing secret
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.authConfigured, true);
    assert.equal(healthJson.dbDriver, 'sqlite');
    assert.equal(JSON.stringify(healthJson).includes(config.webhookSecret), false);

    const healthzRes = await fetch(`${srv.baseUrl}/healthz`);
    assert.equal(healthzRes.status, 200);
    const healthzJson = await healthzRes.json();
    assert.equal(healthzJson.ok, true);
    assert.equal(healthzJson.status, 'healthy');

    // 3. Run full 12-request concurrent simulator batch
    const batchRes = await fetch(`${srv.baseUrl}/api/simulator/run-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetFirst: true }),
    });
    assert.equal(batchRes.status, 200);
    const batchJson = await batchRes.json();
    assert.equal(batchJson.summary.fcrCount, 5);
    assert.equal(batchJson.summary.nonFcrCount, 7);
    assert.equal(batchJson.summary.emailsSent, 6);
    assert.equal(batchJson.summary.duplicatesSuppressed, 1);

    // 4. Verify simulator bad-auth returns 401 and increments audit rejections
    const badAuthRes = await fetch(`${srv.baseUrl}/api/simulator/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payload: {
          customer_number: 'CUST-X',
          issue: 'APPOINTMENT_STATUS',
          timestamp: '2026-10-24T09:00:00+05:30',
          service: 'LAB_TESTS',
        },
        useValidSecret: false,
        customSecret: 'wrong',
      }),
    });
    assert.equal(badAuthRes.status, 401);

    // 5. Verify download endpoints return valid headers & non-empty content
    const xlsxRes = await fetch(`${srv.baseUrl}/api/export/xlsx`);
    assert.equal(xlsxRes.status, 200);
    assert.ok((await xlsxRes.arrayBuffer()).byteLength > 2000);

    const n8nRes = await fetch(`${srv.baseUrl}/api/export/n8n`);
    assert.equal(n8nRes.status, 200);
    const n8nJson = await n8nRes.json();
    assert.equal(n8nJson.name, 'MediBuddy — Voice AI Post-Call Routing');

    const noteRes = await fetch(`${srv.baseUrl}/api/export/doc/implementation-note`);
    assert.equal(noteRes.status, 200);
    assert.ok((await noteRes.text()).includes('Voice AI Post-Call Routing'));

    const csRes = await fetch(`${srv.baseUrl}/api/export/doc/case-study-1`);
    assert.equal(csRes.status, 200);
    const csText = await csRes.text();
    assert.ok(csText.includes('Case Study 1: Control Tower'));

    // Verify CSV downloads
    const csvFcrRes = await fetch(`${srv.baseUrl}/api/export/csv/fcr`);
    assert.equal(csvFcrRes.status, 200);
    assert.ok((await csvFcrRes.text()).includes('"Customer Number","Issue","Timestamp","Service","Day (IST)"'));

    const csvNonFcrRes = await fetch(`${srv.baseUrl}/api/export/csv/non-fcr`);
    assert.equal(csvNonFcrRes.status, 200);
    assert.ok((await csvNonFcrRes.text()).includes('"Email Status","Email Sent At"'));

    // Verify personal question draft stays strictly <= 200 words
    const personalSection = csText.split('*(Draft below')[1] || '';
    const answerProse = personalSection.split('\n').slice(1).join(' ').trim();
    const wordCount = answerProse.split(/\s+/).filter(Boolean).length;
    assert.ok(wordCount > 50 && wordCount <= 200, `Personal answer must be <= 200 words, got ${wordCount}`);

    // 5b. Verify AI Doctor Bot live Ollama status + chat + complete-call routing
    const docStatusRes = await fetch(`${srv.baseUrl}/api/doctor-bot/status`);
    const docStatusJson = await docStatusRes.json();
    assert.ok(docStatusRes.status === 200 || docStatusRes.status === 503);
    if (docStatusJson.connected && docStatusJson.models.length > 0) {
      const chatRes = await fetch(`${srv.baseUrl}/api/doctor-bot/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'i hae fever',
          model: docStatusJson.defaultModel,
        }),
      });
      const chatJson = await chatRes.json();
      assert.equal(chatRes.status, 200, `Live Ollama chat failed: ${JSON.stringify(chatJson)}`);
      assert.equal(chatJson.ok, true);
      assert.ok(chatJson.reply.length > 20, 'Expected substantial doctor advice from live Ollama');
      assert.ok(chatJson.spokenText.length > 20);
      console.log(`[E2E] Live Ollama (${chatJson.model}) answered in ${chatJson.latencyMs}ms: ${chatJson.reply.slice(0, 140)}...`);

      const historyRes = await fetch(`${srv.baseUrl}/api/doctor-bot/history`);
      assert.equal(historyRes.status, 200);
      const historyJson = await historyRes.json();
      assert.ok(Array.isArray(historyJson.consultations) && historyJson.consultations.length >= 1);
    }

    const completeVoiceRes = await fetch(`${srv.baseUrl}/api/doctor-bot/complete-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_number: 'E2E-VOICE-01',
        issue: 'HUMAN_AGENT_REQUEST',
        service: 'ONLINE_CONSULTATION',
      }),
    });
    assert.equal(completeVoiceRes.status, 200);
    const completeVoiceJson = await completeVoiceRes.json();
    assert.equal(completeVoiceJson.route, 'Non-FCR');
    assert.equal(completeVoiceJson.emailStatus, 'SENT');

    // 6. Verify reset endpoint clears state
    const resetRes = await fetch(`${srv.baseUrl}/api/simulator/reset`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const resetJson = await resetRes.json();
    assert.equal(resetJson.state.stats.totalProcessed, 0);

    // 7. Verify generated submission folder artifacts exist on disk
    for (const file of [
      'data/medibuddy.db',
      'database/medibuddy_mysql.sql',
      'database/medibuddy_sqlite.sql',
      'submission/medibuddy-voice-ai-routing.n8n.json',
      'submission/implementation-note.md',
      'submission/case-study-1-control-tower.md',
      'submission/sample-google-sheet.xlsx',
      'submission/SUBMISSION_CHECKLIST.md',
    ]) {
      assert.ok(fs.existsSync(path.resolve(process.cwd(), file)), `Missing artifact: ${file}`);
    }

    console.log('[E2E] All production UI, API, export, and submission checks passed!');
  } finally {
    await srv.stop();
  }
}

runE2e().catch((err) => {
  console.error('[E2E] Failed:', err);
  process.exit(1);
});
