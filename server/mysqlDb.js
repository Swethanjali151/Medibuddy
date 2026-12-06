import mysql from 'mysql2/promise';

/**
 * MySQL 8.x repository mirroring server/db.js so all MediBuddy data
 * (FCR, Non-FCR, atomic dedup locks, sent emails, rejected audit logs,
 * and Ollama AI Doctor consultations) persists natively in MySQL.
 */
export async function createMysqlDatabase(mysqlConfig, deps = {}) {
  const host = mysqlConfig.host || '127.0.0.1';
  const port = Number(mysqlConfig.port || 3306);
  const user = mysqlConfig.user || 'root';
  const password = mysqlConfig.password ?? '';
  const database = mysqlConfig.database || 'medibuddy_voice_ai';

  const createConnectionFn = deps.createConnection || mysql.createConnection;
  const createPoolFn = deps.createPool || mysql.createPool;
  const sslOption = mysqlConfig.ssl ? { rejectUnauthorized: false } : undefined;

  // Step 1: Ensure target database exists before opening connection pool.
  // Managed cloud MySQL instances often restrict global CREATE DATABASE when the DB is pre-provisioned;
  // tolerate permission denial there and let Step 2 verify direct pool access to the target DB.
  const bootstrapConn = await createConnectionFn({
    host,
    port,
    user,
    password,
    ...(sslOption ? { ssl: sslOption } : {}),
    connectTimeout: 4000,
  });
  try {
    const safeDbId = mysql.escapeId(database);
    await bootstrapConn.execute(
      `CREATE DATABASE IF NOT EXISTS ${safeDbId} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } catch (err) {
    const code = err?.code || '';
    if (code !== 'ER_DBACCESS_DENIED_ERROR' && code !== 'ER_ACCESS_DENIED_ERROR') {
      throw err;
    }
  } finally {
    await bootstrapConn.end();
  }

  // Step 2: Open pooled connections scoped to the target database
  const pool = createPoolFn({
    host,
    port,
    user,
    password,
    database,
    ...(sslOption ? { ssl: sslOption } : {}),
    waitForConnections: true,
    connectionLimit: 15,
    queueLimit: 0,
    connectTimeout: 4000,
  });

  // Step 3: Initialize schema tables & views idempotently
  await pool.execute(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS dedup_locks (
      dedup_key VARCHAR(255) NOT NULL,
      status ENUM('IN_FLIGHT', 'SENT') NOT NULL,
      email_sent_at VARCHAR(64) NOT NULL DEFAULT '',
      updated_at VARCHAR(40) NOT NULL,
      PRIMARY KEY (dedup_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE TABLE IF NOT EXISTS audit_rejections (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      status_code SMALLINT UNSIGNED NOT NULL,
      reason TEXT NOT NULL,
      payload_preview TEXT NULL,
      created_at VARCHAR(40) NOT NULL,
      PRIMARY KEY (id),
      INDEX idx_rejections_status (status_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.execute(`
    CREATE OR REPLACE VIEW vw_daily_call_summary AS
    SELECT day_ist, 'FCR' AS route, issue, service, COUNT(*) AS total_calls
    FROM fcr_requests
    GROUP BY day_ist, issue, service
    UNION ALL
    SELECT day_ist, 'Non-FCR' AS route, issue, service, COUNT(*) AS total_calls
    FROM non_fcr_requests
    GROUP BY day_ist, issue, service
  `);

  async function withTransaction(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const res = await fn(conn);
      await conn.commit();
      return res;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  return {
    getMeta() {
      return {
        driver: 'mysql',
        target: `${host}:${port}/${database}`,
      };
    },

    async close() {
      await pool.end();
    },

    async resetAll() {
      await withTransaction(async (conn) => {
        await conn.execute('DELETE FROM non_fcr_requests');
        await conn.execute('DELETE FROM sent_emails');
        await conn.execute('DELETE FROM fcr_requests');
        await conn.execute('DELETE FROM dedup_locks');
        await conn.execute('DELETE FROM audit_rejections');
        await conn.execute('DELETE FROM doctor_consultations');
      });
    },

    async insertFcrRequest(record) {
      const now = new Date().toISOString();
      const [result] = await pool.execute(
        `INSERT INTO fcr_requests (customer_number, issue, timestamp, service, day_ist, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [record.customer_number, record.issue, record.timestamp, record.service, record.day_ist, now],
      );
      return Number(result.insertId);
    },

    async tryAcquireEmailLock(dedupKey) {
      const now = new Date().toISOString();
      const [result] = await pool.execute(
        `INSERT IGNORE INTO dedup_locks (dedup_key, status, email_sent_at, updated_at)
         VALUES (?, 'IN_FLIGHT', '', ?)`,
        [dedupKey, now],
      );
      return Number(result.affectedRows) === 1;
    },

    async commitEmailSentAndLog(record, emailResult) {
      const now = new Date().toISOString();
      return withTransaction(async (conn) => {
        await conn.execute(
          `UPDATE dedup_locks SET status = 'SENT', email_sent_at = ?, updated_at = ? WHERE dedup_key = ?`,
          [emailResult.sentAt, now, record.dedup_key],
        );
        const [emailRes] = await conn.execute(
          `INSERT INTO sent_emails (
            recipient, subject, body, customer_number, issue, timestamp, service, day_ist,
            delivery_mode, provider_message_id, status, error_message, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SENT', NULL, ?)`,
          [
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
            now,
          ],
        );
        const emailId = Number(emailRes.insertId);
        const [rowRes] = await conn.execute(
          `INSERT INTO non_fcr_requests (
            customer_number, issue, timestamp, service, day_ist, email_status,
            email_sent_at, dedup_key, email_id, error_message, created_at
          ) VALUES (?, ?, ?, ?, ?, 'SENT', ?, ?, ?, NULL, ?)`,
          [
            record.customer_number,
            record.issue,
            record.timestamp,
            record.service,
            record.day_ist,
            emailResult.sentAt,
            record.dedup_key,
            emailId,
            now,
          ],
        );
        return { rowId: Number(rowRes.insertId), emailId };
      });
    },

    async recordEmailFailureAndLog(record, emailResult) {
      const now = new Date().toISOString();
      return withTransaction(async (conn) => {
        await conn.execute(
          `DELETE FROM dedup_locks WHERE dedup_key = ? AND status = 'IN_FLIGHT'`,
          [record.dedup_key],
        );
        const [emailRes] = await conn.execute(
          `INSERT INTO sent_emails (
            recipient, subject, body, customer_number, issue, timestamp, service, day_ist,
            delivery_mode, provider_message_id, status, error_message, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'FAILED', ?, ?)`,
          [
            emailResult.recipient,
            emailResult.subject,
            emailResult.body,
            record.customer_number,
            record.issue,
            record.timestamp,
            record.service,
            record.day_ist,
            emailResult.deliveryMode,
            emailResult.error,
            now,
          ],
        );
        const emailId = Number(emailRes.insertId);
        const [rowRes] = await conn.execute(
          `INSERT INTO non_fcr_requests (
            customer_number, issue, timestamp, service, day_ist, email_status,
            email_sent_at, dedup_key, email_id, error_message, created_at
          ) VALUES (?, ?, ?, ?, ?, 'FAILED', '', ?, ?, ?, ?)`,
          [
            record.customer_number,
            record.issue,
            record.timestamp,
            record.service,
            record.day_ist,
            record.dedup_key,
            emailId,
            emailResult.error,
            now,
          ],
        );
        return { rowId: Number(rowRes.insertId), emailId };
      });
    },

    async insertDuplicateSuppressed(record) {
      const now = new Date().toISOString();
      const [rowRes] = await pool.execute(
        `INSERT INTO non_fcr_requests (
          customer_number, issue, timestamp, service, day_ist, email_status,
          email_sent_at, dedup_key, email_id, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, 'DUPLICATE_SUPPRESSED', '', ?, NULL, NULL, ?)`,
        [
          record.customer_number,
          record.issue,
          record.timestamp,
          record.service,
          record.day_ist,
          record.dedup_key,
          now,
        ],
      );
      return Number(rowRes.insertId);
    },

    async recordRejection(statusCode, reason, payload) {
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
      const [res] = await pool.execute(
        `INSERT INTO audit_rejections (status_code, reason, payload_preview, created_at)
         VALUES (?, ?, ?, ?)`,
        [statusCode, reason, preview, now],
      );
      return Number(res.insertId);
    },

    async insertDoctorConsultation(entry) {
      const now = new Date().toISOString();
      const [res] = await pool.execute(
        `INSERT INTO doctor_consultations (
          customer_number, model_used, patient_message, doctor_reply, spoken_text,
          urgency, red_flags, suggested_issue, suggested_service, latency_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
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
        ],
      );
      return Number(res.insertId);
    },

    async getDoctorConsultations(limit = 50) {
      const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
      const [rows] = await pool.query(
        `SELECT id, customer_number, model_used, patient_message, doctor_reply, spoken_text,
                urgency, red_flags, suggested_issue, suggested_service, latency_ms, created_at
         FROM doctor_consultations ORDER BY id DESC LIMIT ?`,
        [safeLimit],
      );
      return rows;
    },

    async getState() {
      const [fcrRows] = await pool.query(
        'SELECT id, customer_number, issue, timestamp, service, day_ist, created_at FROM fcr_requests ORDER BY id ASC',
      );
      const [nonFcrRows] = await pool.query(
        'SELECT id, customer_number, issue, timestamp, service, day_ist, email_status, email_sent_at, email_id, error_message, created_at FROM non_fcr_requests ORDER BY id ASC',
      );
      const [emails] = await pool.query(
        'SELECT id, recipient, subject, body, customer_number, issue, timestamp, service, day_ist, delivery_mode, provider_message_id, status, error_message, created_at FROM sent_emails ORDER BY id DESC',
      );
      const [rejections] = await pool.query(
        'SELECT id, status_code, reason, payload_preview, created_at FROM audit_rejections ORDER BY id DESC LIMIT 100',
      );
      const [rejectedCountRows] = await pool.query('SELECT COUNT(*) AS cnt FROM audit_rejections');
      const [consultCountRows] = await pool.query('SELECT COUNT(*) AS cnt FROM doctor_consultations');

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
          rejectedCount: Number(rejectedCountRows[0]?.cnt || 0),
          doctorConsultationsCount: Number(consultCountRows[0]?.cnt || 0),
        },
        fcrRequests: fcrRows,
        nonFcrRequests: nonFcrRows,
        emails,
        rejections,
      };
    },
  };
}
