import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

let ephemeralProcessSecret = '';
let warnedMissingProdSecret = false;

function parseMysqlUrl(rawUrl) {
  if (!rawUrl || !/^mysql2?:\/\//i.test(rawUrl.trim())) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const dbName = parsed.pathname.replace(/^\/+/, '');
    const sslMode = parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('ssl');
    return {
      host: parsed.hostname || undefined,
      port: parsed.port ? Number(parsed.port) : undefined,
      user: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      database: dbName || undefined,
      ssl: sslMode ? !['disabled', 'false', '0'].includes(sslMode.toLowerCase()) : undefined,
    };
  } catch {
    return null;
  }
}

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
  let webhookSecret = configuredSecret;

  if (!webhookSecret) {
    if (nodeEnv === 'production') {
      if (env === process.env) {
        if (!ephemeralProcessSecret) {
          ephemeralProcessSecret = crypto.randomBytes(24).toString('hex');
        }
        webhookSecret = ephemeralProcessSecret;
        if (!warnedMissingProdSecret) {
          warnedMissingProdSecret = true;
          console.warn(
            '[MediBuddy] WEBHOOK_SECRET not set in production; using an ephemeral per-process secret for internal UI routes. Set WEBHOOK_SECRET for external n8n callers.',
          );
        }
      } else {
        webhookSecret = crypto.randomBytes(24).toString('hex');
      }
    } else {
      webhookSecret = 'medibuddy-local-dev-secret';
    }
  }

  const parsedPort = Number(env.PORT || 3001);
  const port = Number.isFinite(parsedPort) && parsedPort >= 0 ? parsedPort : 3001;
  const isPaaS = Boolean(
    env.RENDER ||
      env.RAILWAY_ENVIRONMENT ||
      env.FLY_APP_NAME ||
      env.DYNO ||
      env.K_SERVICE ||
      env.CLOUD_RUN ||
      env.CONTAINER,
  );
  const host =
    env.HOST?.trim() ||
    (nodeEnv === 'test'
      ? '127.0.0.1'
      : nodeEnv === 'production' || process.platform !== 'win32' || isPaaS
        ? '0.0.0.0'
        : '127.0.0.1');

  const mysqlFromUrl = parseMysqlUrl(env.MYSQL_URL || env.MYSQL_PRIVATE_URL || env.DATABASE_URL);
  const mysqlHost =
    mysqlFromUrl?.host || env.MYSQL_HOST?.trim() || env.MYSQLHOST?.trim() || '127.0.0.1';
  const mysqlPortRaw = mysqlFromUrl?.port || Number(env.MYSQL_PORT || env.MYSQLPORT || 3306);
  const mysqlPort = Number.isFinite(mysqlPortRaw) && mysqlPortRaw > 0 ? mysqlPortRaw : 3306;
  const mysqlUser =
    mysqlFromUrl?.user || env.MYSQL_USER?.trim() || env.MYSQLUSER?.trim() || 'root';
  const mysqlPassword =
    mysqlFromUrl?.password ?? env.MYSQL_PASSWORD ?? env.MYSQLPASSWORD ?? '';
  const mysqlDatabase =
    mysqlFromUrl?.database ||
    env.MYSQL_DATABASE?.trim() ||
    env.MYSQLDATABASE?.trim() ||
    'medibuddy_voice_ai';
  const mysqlSsl =
    mysqlFromUrl?.ssl ?? String(env.MYSQL_SSL || '').trim().toLowerCase() === 'true';

  return {
    host,
    port,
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
    dbDriver: (env.DB_DRIVER?.trim() || 'auto').toLowerCase(),
    dbPath: env.DB_PATH?.trim() || path.join(process.cwd(), 'data', 'medibuddy.db'),
    mysql: {
      host: mysqlHost,
      port: mysqlPort,
      user: mysqlUser,
      password: mysqlPassword,
      database: mysqlDatabase,
      ssl: mysqlSsl,
      explicitlyConfigured: Boolean(
        mysqlFromUrl ||
          env.MYSQL_HOST?.trim() ||
          env.MYSQLHOST?.trim() ||
          env.MYSQL_USER?.trim() ||
          env.MYSQLUSER?.trim() ||
          env.MYSQL_PASSWORD ||
          env.MYSQLPASSWORD ||
          env.MYSQL_DATABASE?.trim() ||
          env.MYSQLDATABASE?.trim(),
      ),
    },
    ollamaBaseUrl: (env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    ollamaModel: env.OLLAMA_MODEL?.trim() || 'gemma3:1b',
    aiProvider: {
      groqApiKey: env.GROQ_API_KEY?.trim() || '',
      geminiApiKey: env.GEMINI_API_KEY?.trim() || '',
      openaiApiKey: env.OPENAI_API_KEY?.trim() || env.AI_API_KEY?.trim() || '',
      openaiBaseUrl: (env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      cloudModel: env.CLOUD_AI_MODEL?.trim() || '',
    },
  };
}
