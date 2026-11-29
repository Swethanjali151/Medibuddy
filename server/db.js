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
        },
        fcrRequests: fcrRows,
        nonFcrRequests: nonFcrRows,
        emails,
        rejections,
      };
    },
  };
}
