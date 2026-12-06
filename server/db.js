import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Initialize SQLite database for FCR_Requests, Non_FCR_Requests, atomic dedup locks,
 * simulated/sent emails, and rejected request audit logs.
 * @param {string} dbPath
 */
export function createDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS fcr_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_number TEXT NOT NULL,
      issue TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      service TEXT NOT NULL,
      day_ist TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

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

    CREATE INDEX IF NOT EXISTS idx_fcr_customer_day ON fcr_requests (customer_number, day_ist);
    CREATE INDEX IF NOT EXISTS idx_non_fcr_dedup ON non_fcr_requests (dedup_key);
    CREATE INDEX IF NOT EXISTS idx_consult_customer ON doctor_consultations (customer_number);

    CREATE VIEW IF NOT EXISTS vw_daily_call_summary AS
    SELECT day_ist, 'FCR' AS route, issue, service, COUNT(*) AS total_calls
    FROM fcr_requests
    GROUP BY day_ist, issue, service
    UNION ALL
    SELECT day_ist, 'Non-FCR' AS route, issue, service, COUNT(*) AS total_calls
    FROM non_fcr_requests
    GROUP BY day_ist, issue, service;
  `);

  const insertFcrStmt = db.prepare(`
    INSERT INTO fcr_requests (customer_number, issue, timestamp, service, day_ist, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const tryClaimLockStmt = db.prepare(`
    INSERT OR IGNORE INTO dedup_locks (dedup_key, status, email_sent_at, updated_at)
    VALUES (?, 'IN_FLIGHT', '', ?)
  `);

  const markLockSentStmt = db.prepare(`
    UPDATE dedup_locks SET status = 'SENT', email_sent_at = ?, updated_at = ?
    WHERE dedup_key = ?
  `);

  const releaseInFlightLockStmt = db.prepare(`
    DELETE FROM dedup_locks
    WHERE dedup_key = ? AND status = 'IN_FLIGHT'
  `);

  const insertEmailStmt = db.prepare(`
    INSERT INTO sent_emails (
      recipient, subject, body, customer_number, issue, timestamp, service, day_ist,
      delivery_mode, provider_message_id, status, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertNonFcrStmt = db.prepare(`
    INSERT INTO non_fcr_requests (
      customer_number, issue, timestamp, service, day_ist, email_status,
      email_sent_at, dedup_key, email_id, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertRejectionStmt = db.prepare(`
    INSERT INTO audit_rejections (status_code, reason, payload_preview, created_at)
    VALUES (?, ?, ?, ?)
  `);

  const insertConsultationStmt = db.prepare(`
    INSERT INTO doctor_consultations (
      customer_number, model_used, patient_message, doctor_reply, spoken_text,
      urgency, red_flags, suggested_issue, suggested_service, latency_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  function runImmediateTransaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return {
    getMeta() {
      return {
        driver: 'sqlite',
        target: dbPath,
      };
    },

    close() {
      db.close();
    },

    resetAll() {
      runImmediateTransaction(() => {
        db.exec(`
          DELETE FROM fcr_requests;
          DELETE FROM non_fcr_requests;
          DELETE FROM dedup_locks;
          DELETE FROM sent_emails;
          DELETE FROM audit_rejections;
          DELETE FROM doctor_consultations;
        `);
      });
    },

    insertFcrRequest(record) {
      const now = new Date().toISOString();
      const res = insertFcrStmt.run(
        record.customer_number,
        record.issue,
        record.timestamp,
        record.service,
        record.day_ist,
        now,
      );
      return Number(res.lastInsertRowid);
    },

    /**
     * Atomically acquire an exclusive email lock for (customer_number, issue, service, day_ist).
     * Returns true ONLY for the winning request; concurrent duplicates immediately receive false.
     */
    tryAcquireEmailLock(dedupKey) {
      const now = new Date().toISOString();
      return runImmediateTransaction(() => {
        const res = tryClaimLockStmt.run(dedupKey, now);
        return res.changes === 1;
      });
    },

    commitEmailSentAndLog(record, emailResult) {
      const now = new Date().toISOString();
      return runImmediateTransaction(() => {
        markLockSentStmt.run(emailResult.sentAt, now, record.dedup_key);
        const emailRow = insertEmailStmt.run(
          emailResult.recipient,
          emailResult.subject,
          emailResult.body,
          record.customer_number,
          record.issue,
          record.timestamp,
          record.service,
          record.day_ist,
          emailResult.deliveryMode,
          emailResult.messageId,
          'SENT',
          null,
          now,
        );
        const emailId = Number(emailRow.lastInsertRowid);
        const row = insertNonFcrStmt.run(
          record.customer_number,
          record.issue,
          record.timestamp,
          record.service,
          record.day_ist,
          'SENT',
          emailResult.sentAt,
          record.dedup_key,
          emailId,
          null,
          now,
        );
        return { rowId: Number(row.lastInsertRowid), emailId };
      });
    },

    recordEmailFailureAndLog(record, emailResult) {
      const now = new Date().toISOString();
      return runImmediateTransaction(() => {
        // Release IN_FLIGHT lock so a failed send does not permanently suppress future retries
        releaseInFlightLockStmt.run(record.dedup_key);
        const emailRow = insertEmailStmt.run(
          emailResult.recipient,
          emailResult.subject,
          emailResult.body,
          record.customer_number,
          record.issue,
          record.timestamp,
          record.service,
          record.day_ist,
          emailResult.deliveryMode,
          null,
          'FAILED',
          emailResult.error,
          now,
        );
        const emailId = Number(emailRow.lastInsertRowid);
        const row = insertNonFcrStmt.run(
          record.customer_number,
          record.issue,
          record.timestamp,
          record.service,
          record.day_ist,
          'FAILED',
          '',
          record.dedup_key,
          emailId,
          emailResult.error,
          now,
        );
        return { rowId: Number(row.lastInsertRowid), emailId };
      });
    },

    insertDuplicateSuppressed(record) {
      const now = new Date().toISOString();
      const row = insertNonFcrStmt.run(
        record.customer_number,
        record.issue,
        record.timestamp,
        record.service,
        record.day_ist,
        'DUPLICATE_SUPPRESSED',
        '',
        record.dedup_key,
        null,
        null,
        now,
      );
      return Number(row.lastInsertRowid);
    },

    recordRejection(statusCode, reason, payload) {
      const now = new Date().toISOString();
      let preview = '';
      try {
        preview = typeof payload === 'string' ? payload : JSON.stringify(payload ?? null);
      } catch {
        preview = '[unserializable payload]';
      }
      if (preview.length > 500) {
        preview = `${preview.slice(0, 497)}...`;
      }
      const res = insertRejectionStmt.run(statusCode, reason, preview, now);
      return Number(res.lastInsertRowid);
    },

    insertDoctorConsultation(entry) {
      const now = new Date().toISOString();
      const res = insertConsultationStmt.run(
        entry.customer_number || 'VOICE-PT-1001',
        entry.model_used || 'gemma3:1b',
        entry.patient_message,
        entry.doctor_reply,
        entry.spoken_text,
        entry.urgency || 'ROUTINE',
        JSON.stringify(entry.red_flags || []),
        entry.suggested_issue || null,
        entry.suggested_service || null,
        Number(entry.latency_ms || 0),
        now,
      );
      return Number(res.lastInsertRowid);
    },

    getDoctorConsultations(limit = 50) {
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
      return db
        .prepare(
          `SELECT id, customer_number, model_used, patient_message, doctor_reply, spoken_text,
                  urgency, red_flags, suggested_issue, suggested_service, latency_ms, created_at
           FROM doctor_consultations ORDER BY id DESC LIMIT ?`,
        )
        .all(safeLimit);
    },

    getState() {
      const fcrRows = db
        .prepare('SELECT id, customer_number, issue, timestamp, service, day_ist, created_at FROM fcr_requests ORDER BY id ASC')
        .all();
      const nonFcrRows = db
        .prepare(
          'SELECT id, customer_number, issue, timestamp, service, day_ist, email_status, email_sent_at, email_id, error_message, created_at FROM non_fcr_requests ORDER BY id ASC',
        )
        .all();
      const emails = db
        .prepare(
          'SELECT id, recipient, subject, body, customer_number, issue, timestamp, service, day_ist, delivery_mode, provider_message_id, status, error_message, created_at FROM sent_emails ORDER BY id DESC',
        )
        .all();
      const rejections = db
        .prepare('SELECT id, status_code, reason, payload_preview, created_at FROM audit_rejections ORDER BY id DESC LIMIT 100')
        .all();
      const rejectedCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM audit_rejections')
        .get();
      const consultCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM doctor_consultations')
        .get();

      const emailsSent = nonFcrRows.filter((r) => r.email_status === 'SENT').length;
      const duplicatesSuppressed = nonFcrRows.filter((r) => r.email_status === 'DUPLICATE_SUPPRESSED').length;
      const emailsFailed = nonFcrRows.filter((r) => r.email_status === 'FAILED').length;

      return {
        stats: {
          totalProcessed: fcrRows.length + nonFcrRows.length,
          fcrCount: fcrRows.length,
          nonFcrCount: nonFcrRows.length,
          emailsSent,
          duplicatesSuppressed,
          emailsFailed,
          rejectedCount: Number(rejectedCountRow?.cnt || 0),
          doctorConsultationsCount: Number(consultCountRow?.cnt || 0),
        },
        fcrRequests: fcrRows,
        nonFcrRequests: nonFcrRows,
        emails,
        rejections,
      };
    },
  };
}
