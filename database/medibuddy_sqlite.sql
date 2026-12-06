-- MediBuddy Voice AI Post-Call Routing & AI Doctor Consultation Database (SQLite)
-- Mirrors database/medibuddy_mysql.sql for local file database: data/medibuddy.db

PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS fcr_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_number TEXT NOT NULL,
  issue TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  service TEXT NOT NULL,
  day_ist TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fcr_customer_day ON fcr_requests (customer_number, day_ist);

CREATE TABLE IF NOT EXISTS dedup_locks (
  dedup_key TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK(status IN ('IN_FLIGHT', 'SENT')),
  email_sent_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sent_emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  customer_number TEXT NOT NULL,
  issue TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  service TEXT NOT NULL,
  day_ist TEXT NOT NULL,
  delivery_mode TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('SENT', 'FAILED')),
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS non_fcr_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_number TEXT NOT NULL,
  issue TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  service TEXT NOT NULL,
  day_ist TEXT NOT NULL,
  email_status TEXT NOT NULL CHECK(email_status IN ('SENT', 'DUPLICATE_SUPPRESSED', 'FAILED')),
  email_sent_at TEXT NOT NULL DEFAULT '',
  dedup_key TEXT NOT NULL,
  email_id INTEGER,
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_non_fcr_dedup ON non_fcr_requests (dedup_key);

CREATE TABLE IF NOT EXISTS audit_rejections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status_code INTEGER NOT NULL,
  reason TEXT NOT NULL,
  payload_preview TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS doctor_consultations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_number TEXT NOT NULL,
  model_used TEXT NOT NULL,
  patient_message TEXT NOT NULL,
  doctor_reply TEXT NOT NULL,
  spoken_text TEXT NOT NULL,
  urgency TEXT NOT NULL CHECK(urgency IN ('ROUTINE', 'EMERGENCY')) DEFAULT 'ROUTINE',
  red_flags TEXT,
  suggested_issue TEXT,
  suggested_service TEXT,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_consult_customer ON doctor_consultations (customer_number);

CREATE VIEW IF NOT EXISTS vw_daily_call_summary AS
SELECT day_ist, 'FCR' AS route, issue, service, COUNT(*) AS total_calls
FROM fcr_requests
GROUP BY day_ist, issue, service
UNION ALL
SELECT day_ist, 'Non-FCR' AS route, issue, service, COUNT(*) AS total_calls
FROM non_fcr_requests
GROUP BY day_ist, issue, service;
