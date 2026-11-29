import crypto from 'node:crypto';
import { ALLOWED_ISSUES, ALLOWED_SERVICES, getRouteForIssue } from './config.js';

const ISSUE_SET = new Set(ALLOWED_ISSUES);
const SERVICE_SET = new Set(ALLOWED_SERVICES);

// ISO 8601 timestamp with mandatory explicit timezone offset (Z or +/-HH:MM or +/-HHMM)
const ISO_WITH_OFFSET_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)$/;

const IST_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const IST_TIMESTAMP_FORMATTER = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/**
 * Verify webhook secret header using constant-time SHA-256 digest comparison.
 * @param {string | undefined} providedSecret
 * @param {string} expectedSecret
 * @returns {boolean}
 */
export function verifyWebhookSecret(providedSecret, expectedSecret) {
  if (!expectedSecret || typeof providedSecret !== 'string' || !providedSecret.length) {
    return false;
  }
  const actualDigest = crypto.createHash('sha256').update(providedSecret).digest();
  const expectedDigest = crypto.createHash('sha256').update(expectedSecret).digest();
  return crypto.timingSafeEqual(actualDigest, expectedDigest);
}

/**
 * Validate calendar date bounds (e.g. rejects Feb 30 or month 13) before Date.parse.
 */
function isValidCalendarDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Parse and validate an ISO 8601 timestamp with timezone offset, returning IST date string (YYYY-MM-DD).
 * @param {unknown} value
 * @returns {{ ok: true, date: Date, dayIst: string } | { ok: false, error: string }}
 */
export function parseTimestampToIstDay(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return { ok: false, error: 'timestamp must be a non-empty ISO 8601 string with timezone offset' };
  }
  const trimmed = value.trim();
  const match = ISO_WITH_OFFSET_REGEX.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'timestamp must follow ISO 8601 with explicit timezone offset (e.g. 2026-10-24T23:58:00+05:30 or Z)',
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (!isValidCalendarDate(year, month, day)) {
    return { ok: false, error: 'timestamp contains an invalid calendar date' };
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return { ok: false, error: 'timestamp contains out-of-range time components' };
  }

  // Normalize +/-HHMM to +/-HH:MM if needed so Date.parse handles both cleanly
  const normalized = trimmed.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const parsedMs = Date.parse(normalized);
  if (Number.isNaN(parsedMs)) {
    return { ok: false, error: 'timestamp could not be parsed as a valid datetime' };
  }

  const date = new Date(parsedMs);
  const dayIst = IST_DATE_FORMATTER.format(date);
  return { ok: true, date, dayIst };
}

/**
 * Format a Date instance into ISO 8601 with +05:30 (Asia/Kolkata) offset.
 * @param {Date} [date]
 * @returns {string}
 */
export function formatIstIsoTimestamp(date = new Date()) {
  const base = IST_TIMESTAMP_FORMATTER.format(date).replace(' ', 'T');
  return `${base}+05:30`;
}

/**
 * Validate a single Voice AI post-call webhook payload.
 * @param {unknown} payload
 */
export function validateCallOutcome(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['Request body must be a single JSON object representing one call outcome'] };
  }

  const errors = [];
  const { customer_number, issue, timestamp, service } = payload;

  if (typeof customer_number !== 'string' || !customer_number.trim()) {
    errors.push('customer_number must be a non-empty string');
  } else if (customer_number.trim().length > 64) {
    errors.push('customer_number must be 64 characters or fewer');
  }

  if (typeof issue !== 'string' || !ISSUE_SET.has(issue)) {
    errors.push(`issue must be one of: ${ALLOWED_ISSUES.join(', ')}`);
  }

  if (typeof service !== 'string' || !SERVICE_SET.has(service)) {
    errors.push(`service must be one of: ${ALLOWED_SERVICES.join(', ')}`);
  }

  const tsResult = parseTimestampToIstDay(timestamp);
  if (!tsResult.ok) {
    errors.push(tsResult.error);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const normalizedCustomer = customer_number.trim();
  const route = getRouteForIssue(issue);

  return {
    ok: true,
    data: {
      customer_number: normalizedCustomer,
      issue,
      timestamp: timestamp.trim(),
      service,
      day_ist: tsResult.dayIst,
      route,
      dedup_key: JSON.stringify([normalizedCustomer, issue, service, tsResult.dayIst]),
    },
  };
}
