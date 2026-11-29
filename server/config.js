import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

export const FCR_ISSUES = Object.freeze([
  'APPOINTMENT_RESCHEDULE',
  'APPOINTMENT_STATUS',
]);

export const NON_FCR_ISSUES = Object.freeze([
  'DIAGNOSTIC_CENTRE_CHANGE',
  'FACILITIES_COMPLAINT',
  'HUMAN_AGENT_REQUEST',
]);

export const ALLOWED_ISSUES = Object.freeze([...FCR_ISSUES, ...NON_FCR_ISSUES]);

export const ALLOWED_SERVICES = Object.freeze([
  'LAB_TESTS',
  'IN_CLINIC_CONSULTATION',
  'SURGERY',
  'ONLINE_CONSULTATION',
]);

export const EMAIL_STATUSES = Object.freeze([
  'SENT',
  'DUPLICATE_SUPPRESSED',
  'FAILED',
]);

const FCR_SET = new Set(FCR_ISSUES);
const NON_FCR_SET = new Set(NON_FCR_ISSUES);

/**
 * Resolve routing category for a validated issue string.
 * @param {string} issue
 * @returns {'FCR' | 'Non-FCR' | null}
 */
export function getRouteForIssue(issue) {
  if (FCR_SET.has(issue)) return 'FCR';
  if (NON_FCR_SET.has(issue)) return 'Non-FCR';
  return null;
}

/**
 * Load runtime configuration from environment variables with safe local defaults.
 * @param {Record<string, string | undefined>} [env]
 */
export function getRuntimeConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const configuredSecret = env.WEBHOOK_SECRET?.trim();
  const webhookSecret = configuredSecret || (nodeEnv === 'production' ? '' : 'medibuddy-local-dev-secret');

  return {
    port: Number(env.PORT || 3001),
    nodeEnv,
    webhookSecret,
    emailMode: env.EMAIL_MODE === 'smtp' ? 'smtp' : 'simulator',
    testRecipientEmail: env.TEST_RECIPIENT_EMAIL?.trim() || 'test-alerts@medibuddy-demo.local',
    smtp: {
      host: env.SMTP_HOST?.trim() || '',
      port: Number(env.SMTP_PORT || 465),
      secure: String(env.SMTP_SECURE ?? 'true') !== 'false',
      user: env.SMTP_USER?.trim() || '',
      pass: env.SMTP_PASS || '',
      from: env.SMTP_FROM?.trim() || env.SMTP_USER?.trim() || 'medibuddy-alerts@example.com',
    },
    dbPath: env.DB_PATH?.trim() || path.join(process.cwd(), 'data', 'medibuddy.db'),
  };
}
