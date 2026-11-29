import assert from 'node:assert/strict';
import test from 'node:test';
import { getRouteForIssue } from '../server/config.js';
import { buildNonFcrEmailContent } from '../server/emailService.js';
import {
  formatIstIsoTimestamp,
  parseTimestampToIstDay,
  validateCallOutcome,
  verifyWebhookSecret,
} from '../server/validator.js';

test('verifyWebhookSecret enforces constant-time matching and rejects invalid/empty values', () => {
  assert.equal(verifyWebhookSecret('my-secret-123', 'my-secret-123'), true);
  assert.equal(verifyWebhookSecret('my-secret-124', 'my-secret-123'), false);
  assert.equal(verifyWebhookSecret('short', 'my-secret-123'), false);
  assert.equal(verifyWebhookSecret('', 'my-secret-123'), false);
  assert.equal(verifyWebhookSecret(undefined, 'my-secret-123'), false);
  assert.equal(verifyWebhookSecret('any', ''), false);
});

test('getRouteForIssue maps all 5 allowed issues accurately and rejects unknown issues', () => {
  assert.equal(getRouteForIssue('APPOINTMENT_RESCHEDULE'), 'FCR');
  assert.equal(getRouteForIssue('APPOINTMENT_STATUS'), 'FCR');
  assert.equal(getRouteForIssue('DIAGNOSTIC_CENTRE_CHANGE'), 'Non-FCR');
  assert.equal(getRouteForIssue('FACILITIES_COMPLAINT'), 'Non-FCR');
  assert.equal(getRouteForIssue('HUMAN_AGENT_REQUEST'), 'Non-FCR');
  assert.equal(getRouteForIssue('BILLING_REFUND'), null);
});

test('parseTimestampToIstDay converts offsets accurately across IST midnight boundaries', () => {
  const beforeMidnightIst = parseTimestampToIstDay('2026-10-24T23:59:30+05:30');
  assert.equal(beforeMidnightIst.ok, true);
  assert.equal(beforeMidnightIst.dayIst, '2026-10-24');

  const atMidnightIst = parseTimestampToIstDay('2026-10-25T00:00:00+05:30');
  assert.equal(atMidnightIst.ok, true);
  assert.equal(atMidnightIst.dayIst, '2026-10-25');

  // UTC 18:29:59 is 23:59:59 IST on Oct 24
  const utcBefore = parseTimestampToIstDay('2026-10-24T18:29:59Z');
  assert.equal(utcBefore.ok, true);
  assert.equal(utcBefore.dayIst, '2026-10-24');

  // UTC 18:30:00 is 00:00:00 IST on Oct 25
  const utcAtMidnight = parseTimestampToIstDay('2026-10-24T18:30:00Z');
  assert.equal(utcAtMidnight.ok, true);
  assert.equal(utcAtMidnight.dayIst, '2026-10-25');

  // Negative offset -08:00 (+13:30 to IST): 11:00-08:00 = next day 00:30 IST
  const negOffsetNextDay = parseTimestampToIstDay('2026-10-24T11:00:00-08:00');
  assert.equal(negOffsetNextDay.ok, true);
  assert.equal(negOffsetNextDay.dayIst, '2026-10-25');
});

test('parseTimestampToIstDay rejects missing offsets and impossible calendar dates', () => {
  assert.equal(parseTimestampToIstDay('2026-10-24T10:00:00').ok, false);
  assert.equal(parseTimestampToIstDay('2026-02-30T10:00:00+05:30').ok, false);
  assert.equal(parseTimestampToIstDay('2026-13-01T10:00:00+05:30').ok, false);
  assert.equal(parseTimestampToIstDay('not-a-timestamp').ok, false);
  assert.equal(parseTimestampToIstDay('').ok, false);
});

test('validateCallOutcome preserves customer_number text and rejects invalid schemas/enums', () => {
  const validLeadingZero = validateCallOutcome({
    customer_number: '009876543210',
    issue: 'HUMAN_AGENT_REQUEST',
    timestamp: '2026-10-25T10:00:00+05:30',
    service: 'ONLINE_CONSULTATION',
  });
  assert.equal(validLeadingZero.ok, true);
  assert.equal(validLeadingZero.data.customer_number, '009876543210');
  assert.equal(typeof validLeadingZero.data.customer_number, 'string');
  assert.equal(validLeadingZero.data.route, 'Non-FCR');

  assert.equal(validateCallOutcome(null).ok, false);
  assert.equal(validateCallOutcome([]).ok, false);
  assert.equal(
    validateCallOutcome({
      customer_number: 123456, // must be string
      issue: 'APPOINTMENT_STATUS',
      timestamp: '2026-10-24T09:00:00+05:30',
      service: 'LAB_TESTS',
    }).ok,
    false,
  );
  assert.equal(
    validateCallOutcome({
      customer_number: '   ',
      issue: 'APPOINTMENT_STATUS',
      timestamp: '2026-10-24T09:00:00+05:30',
      service: 'LAB_TESTS',
    }).ok,
    false,
  );
  assert.equal(
    validateCallOutcome({
      customer_number: 'TEST-1',
      issue: 'BAD_ISSUE',
      timestamp: '2026-10-24T09:00:00+05:30',
      service: 'LAB_TESTS',
    }).ok,
    false,
  );
  assert.equal(
    validateCallOutcome({
      customer_number: 'TEST-1',
      issue: 'APPOINTMENT_STATUS',
      timestamp: '2026-10-24T09:00:00+05:30',
      service: 'PHARMACY_DELIVERY',
    }).ok,
    false,
  );
});

test('buildNonFcrEmailContent includes service + issue in subject and all 5 fields in body', () => {
  const { subject, body } = buildNonFcrEmailContent({
    customer_number: 'TEST-CUST-2001',
    issue: 'DIAGNOSTIC_CENTRE_CHANGE',
    timestamp: '2026-10-24T23:58:00+05:30',
    service: 'LAB_TESTS',
    day_ist: '2026-10-24',
  });
  assert.ok(subject.includes('LAB_TESTS'));
  assert.ok(subject.includes('DIAGNOSTIC_CENTRE_CHANGE'));
  assert.ok(body.includes('TEST-CUST-2001'));
  assert.ok(body.includes('DIAGNOSTIC_CENTRE_CHANGE'));
  assert.ok(body.includes('2026-10-24T23:58:00+05:30'));
  assert.ok(body.includes('LAB_TESTS'));
  assert.ok(body.includes('2026-10-24'));
});

test('formatIstIsoTimestamp outputs valid +05:30 ISO string', () => {
  const ts = formatIstIsoTimestamp(new Date('2026-10-24T18:30:00Z'));
  assert.equal(ts, '2026-10-25T00:00:00+05:30');
});
