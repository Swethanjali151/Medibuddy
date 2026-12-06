-- MediBuddy Voice AI Post-Call Routing & AI Doctor Consultation Database (MySQL 8.x)
-- Run this file directly in your MySQL IDE extension (or let the Node backend auto-initialize it when DB_DRIVER=mysql).

CREATE DATABASE IF NOT EXISTS medibuddy_voice_ai
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE medibuddy_voice_ai;

-- 1. First Call Resolution (FCR) call log: stores every valid FCR request including repeats
CREATE TABLE IF NOT EXISTS fcr_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_number VARCHAR(64) NOT NULL,
  issue ENUM('APPOINTMENT_RESCHEDULE', 'APPOINTMENT_STATUS') NOT NULL,
  timestamp VARCHAR(64) NOT NULL,
  service ENUM('LAB_TESTS', 'IN_CLINIC_CONSULTATION', 'SURGERY', 'ONLINE_CONSULTATION') NOT NULL,
  day_ist CHAR(10) NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_fcr_customer_day (customer_number, day_ist),
  INDEX idx_fcr_service (service)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Atomic deduplication lock table for concurrent Non-FCR requests (100+ req/min safe)
CREATE TABLE IF NOT EXISTS dedup_locks (
  dedup_key VARCHAR(255) NOT NULL,
  status ENUM('IN_FLIGHT', 'SENT') NOT NULL,
  email_sent_at VARCHAR(64) NOT NULL DEFAULT '',
  updated_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (dedup_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Dispatched / failed Non-FCR escalation emails
CREATE TABLE IF NOT EXISTS sent_emails (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  recipient VARCHAR(255) NOT NULL,
  subject VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  customer_number VARCHAR(64) NOT NULL,
  issue VARCHAR(64) NOT NULL,
  timestamp VARCHAR(64) NOT NULL,
  service VARCHAR(64) NOT NULL,
  day_ist CHAR(10) NOT NULL,
  delivery_mode VARCHAR(32) NOT NULL,
  provider_message_id VARCHAR(255) NULL,
  status ENUM('SENT', 'FAILED') NOT NULL,
  error_message TEXT NULL,
  created_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_emails_customer_day (customer_number, day_ist),
  INDEX idx_emails_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Non-FCR call log with delivery & duplicate-suppression status
CREATE TABLE IF NOT EXISTS non_fcr_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_number VARCHAR(64) NOT NULL,
  issue ENUM('DIAGNOSTIC_CENTRE_CHANGE', 'FACILITIES_COMPLAINT', 'HUMAN_AGENT_REQUEST') NOT NULL,
  timestamp VARCHAR(64) NOT NULL,
  service ENUM('LAB_TESTS', 'IN_CLINIC_CONSULTATION', 'SURGERY', 'ONLINE_CONSULTATION') NOT NULL,
  day_ist CHAR(10) NOT NULL,
  email_status ENUM('SENT', 'DUPLICATE_SUPPRESSED', 'FAILED') NOT NULL,
  email_sent_at VARCHAR(64) NOT NULL DEFAULT '',
  dedup_key VARCHAR(255) NOT NULL,
  email_id BIGINT UNSIGNED NULL,
  error_message TEXT NULL,
  created_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_non_fcr_dedup (dedup_key),
  INDEX idx_non_fcr_customer_day (customer_number, day_ist),
  CONSTRAINT fk_non_fcr_email FOREIGN KEY (email_id) REFERENCES sent_emails(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Rejected / unauthorized webhook audit trail (zero writes to operational sheets)
CREATE TABLE IF NOT EXISTS audit_rejections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  status_code SMALLINT UNSIGNED NOT NULL,
  reason TEXT NOT NULL,
  payload_preview TEXT NULL,
  created_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_rejections_status (status_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. AI Doctor Voice Bot (Ollama) consultation transcripts & triage decisions
CREATE TABLE IF NOT EXISTS doctor_consultations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_number VARCHAR(64) NOT NULL,
  model_used VARCHAR(128) NOT NULL,
  patient_message TEXT NOT NULL,
  doctor_reply TEXT NOT NULL,
  spoken_text TEXT NOT NULL,
  urgency ENUM('ROUTINE', 'EMERGENCY') NOT NULL DEFAULT 'ROUTINE',
  red_flags TEXT NULL,
  suggested_issue VARCHAR(64) NULL,
  suggested_service VARCHAR(64) NULL,
  latency_ms INT UNSIGNED NOT NULL DEFAULT 0,
  created_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (id),
  INDEX idx_consult_customer (customer_number),
  INDEX idx_consult_urgency (urgency)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Helpful reporting view for Control Tower / Operations
CREATE OR REPLACE VIEW vw_daily_call_summary AS
SELECT day_ist, 'FCR' AS route, issue, service, COUNT(*) AS total_calls
FROM fcr_requests
GROUP BY day_ist, issue, service
UNION ALL
SELECT day_ist, 'Non-FCR' AS route, issue, service, COUNT(*) AS total_calls
FROM non_fcr_requests
GROUP BY day_ist, issue, service;
