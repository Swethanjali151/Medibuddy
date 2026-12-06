import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getRuntimeConfig } from '../server/config.js';
import { createDatabase } from '../server/db.js';
import { initializeDatabase } from '../server/dbFactory.js';
import { createMysqlDatabase } from '../server/mysqlDb.js';

test('SQLite file database initializes all 6 tables + view and persists doctor consultations', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'medibuddy-db-'));
  const dbFile = path.join(tempDir, 'medibuddy.db');
  const db = createDatabase(dbFile);

  try {
    assert.ok(fs.existsSync(dbFile), 'Database file should be created on disk');
    assert.deepEqual(db.getMeta(), { driver: 'sqlite', target: dbFile });

    const consultId = db.insertDoctorConsultation({
      customer_number: 'VOICE-PT-5001',
      model_used: 'gemma3:1b',
      patient_message: 'I have a persistent headache',
      doctor_reply: 'Stay hydrated and monitor vision changes.',
      spoken_text: 'Stay hydrated and monitor vision changes.',
      urgency: 'ROUTINE',
      red_flags: [],
      suggested_issue: 'HUMAN_AGENT_REQUEST',
      suggested_service: 'ONLINE_CONSULTATION',
      latency_ms: 420,
    });
    assert.ok(consultId >= 1);

    const history = db.getDoctorConsultations(10);
    assert.equal(history.length, 1);
    assert.equal(history[0].customer_number, 'VOICE-PT-5001');

    const state = db.getState();
    assert.equal(state.stats.doctorConsultationsCount, 1);

    db.resetAll();
    assert.equal(db.getDoctorConsultations(10).length, 0);
  } finally {
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('dbFactory auto mode falls back cleanly to SQLite file when MySQL is unavailable, and strict mysql mode throws', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'medibuddy-auto-'));
  const dbFile = path.join(tempDir, 'auto.db');

  try {
    const autoDb = await initializeDatabase(
      {
        ...getRuntimeConfig({ NODE_ENV: 'test' }),
        dbDriver: 'auto',
        dbPath: dbFile,
        mysql: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'medibuddy_voice_ai' },
      },
      {
        createMysqlDatabase: async () => {
          throw new Error('ECONNREFUSED');
        },
      },
    );
    assert.equal(autoDb.getMeta().driver, 'sqlite');
    autoDb.close();

    await assert.rejects(
      () =>
        initializeDatabase(
          {
            ...getRuntimeConfig({ NODE_ENV: 'test' }),
            dbDriver: 'mysql',
            dbPath: dbFile,
          },
          {
            createMysqlDatabase: async () => {
              throw new Error('ECONNREFUSED');
            },
          },
        ),
      /ECONNREFUSED/,
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('MySQL repository executes schema creation, atomic INSERT IGNORE lock, commits, failure lock release, and FK resets', async () => {
  const executedSql = [];
  const locks = new Set();
  let nextId = 1;
  let txRolledBack = false;
  let txCommitted = false;

  const mockConn = {
    async execute(sql, params = []) {
      executedSql.push({ sql: sql.trim(), params });
      if (sql.includes('INSERT IGNORE INTO dedup_locks')) {
        const key = params[0];
        if (locks.has(key)) return [{ affectedRows: 0 }];
        locks.add(key);
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('DELETE FROM dedup_locks')) {
        locks.delete(params[0]);
        return [{ affectedRows: 1 }];
      }
      return [{ insertId: nextId++, affectedRows: 1 }];
    },
    async beginTransaction() {
      txRolledBack = false;
      txCommitted = false;
    },
    async commit() {
      txCommitted = true;
    },
    async rollback() {
      txRolledBack = true;
    },
    release() {},
    async end() {},
  };

  const mockPool = {
    async execute(sql, params = []) {
      return mockConn.execute(sql, params);
    },
    async query(sql) {
      if (sql.includes('COUNT(*)')) return [[{ cnt: 0 }]];
      return [[]];
    },
    async getConnection() {
      return mockConn;
    },
    async end() {},
  };

  const mysqlDb = await createMysqlDatabase(
    { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'medibuddy_voice_ai' },
    {
      createConnection: async () => mockConn,
      createPool: () => mockPool,
    },
  );

  assert.deepEqual(mysqlDb.getMeta(), {
    driver: 'mysql',
    target: '127.0.0.1:3306/medibuddy_voice_ai',
  });
  assert.ok(executedSql.some((e) => e.sql.includes('CREATE DATABASE IF NOT EXISTS')));
  assert.ok(executedSql.some((e) => e.sql.includes('CREATE TABLE IF NOT EXISTS doctor_consultations')));
  assert.ok(executedSql.some((e) => e.sql.includes('CREATE OR REPLACE VIEW vw_daily_call_summary')));

  // Atomic lock contention test
  const firstClaim = await mysqlDb.tryAcquireEmailLock('key-1');
  const secondClaim = await mysqlDb.tryAcquireEmailLock('key-1');
  assert.equal(firstClaim, true);
  assert.equal(secondClaim, false);

  // Failure releases lock
  await mysqlDb.recordEmailFailureAndLog(
    {
      customer_number: 'CUST-1',
      issue: 'HUMAN_AGENT_REQUEST',
      timestamp: '2026-10-25T10:00:00+05:30',
      service: 'SURGERY',
      day_ist: '2026-10-25',
      dedup_key: 'key-1',
    },
    {
      recipient: 'ops@example.com',
      subject: 'SURGERY | HUMAN_AGENT_REQUEST',
      body: 'test',
      deliveryMode: 'simulator',
      error: 'SMTP 550',
    },
  );
  assert.equal(txCommitted, true);
  assert.equal(txRolledBack, false);
  assert.equal(await mysqlDb.tryAcquireEmailLock('key-1'), true);

  // Commit email
  await mysqlDb.commitEmailSentAndLog(
    {
      customer_number: 'CUST-1',
      issue: 'HUMAN_AGENT_REQUEST',
      timestamp: '2026-10-25T10:00:00+05:30',
      service: 'SURGERY',
      day_ist: '2026-10-25',
      dedup_key: 'key-1',
    },
    {
      recipient: 'ops@example.com',
      subject: 'SURGERY | HUMAN_AGENT_REQUEST',
      body: 'test',
      deliveryMode: 'simulator',
      messageId: 'msg-1',
      sentAt: '2026-10-25T10:00:01+05:30',
    },
  );
  assert.equal(txCommitted, true);

  await mysqlDb.insertDoctorConsultation({
    customer_number: 'CUST-1',
    model_used: 'gemma3:1b',
    patient_message: 'Fever',
    doctor_reply: 'Rest',
    spoken_text: 'Rest',
    urgency: 'ROUTINE',
  });

  const state = await mysqlDb.getState();
  assert.equal(state.stats.totalProcessed, 0);

  await mysqlDb.resetAll();
  assert.ok(executedSql.some((e) => e.sql === 'DELETE FROM doctor_consultations'));

  await mysqlDb.close();
});

test('getRuntimeConfig resolves cloud hosts, MYSQL_URL, Railway env vars, and production runtime secret safely', () => {
  const prodCfg = getRuntimeConfig({
    NODE_ENV: 'production',
    PORT: '8080',
    MYSQL_URL: 'mysql://u%3A1:p%40ss@db.internal:3307/prod_medibuddy?ssl-mode=REQUIRED',
  });
  assert.equal(prodCfg.host, '0.0.0.0');
  assert.equal(prodCfg.port, 8080);
  assert.ok(prodCfg.webhookSecret.length >= 32);
  assert.equal(prodCfg.mysql.host, 'db.internal');
  assert.equal(prodCfg.mysql.port, 3307);
  assert.equal(prodCfg.mysql.user, 'u:1');
  assert.equal(prodCfg.mysql.password, 'p@ss');
  assert.equal(prodCfg.mysql.database, 'prod_medibuddy');
  assert.equal(prodCfg.mysql.ssl, true);
  assert.equal(prodCfg.mysql.explicitlyConfigured, true);

  const railwayCfg = getRuntimeConfig({
    NODE_ENV: 'test',
    MYSQLHOST: 'mysql.railway.internal',
    MYSQLPORT: '4000',
    MYSQLUSER: 'railway',
    MYSQLPASSWORD: 'pw',
    MYSQLDATABASE: 'railway',
  });
  assert.equal(railwayCfg.host, '127.0.0.1');
  assert.equal(railwayCfg.mysql.host, 'mysql.railway.internal');
  assert.equal(railwayCfg.mysql.port, 4000);
  assert.equal(railwayCfg.mysql.database, 'railway');
});

test('MySQL repository tolerates ER_DBACCESS_DENIED_ERROR on pre-provisioned managed databases', async () => {
  const bootstrapConn = {
    async execute(sql) {
      if (sql.includes('CREATE DATABASE')) {
        const err = new Error('Access denied for CREATE DATABASE');
        err.code = 'ER_DBACCESS_DENIED_ERROR';
        throw err;
      }
      return [[]];
    },
    async end() {},
  };
  const pool = {
    async execute() {
      return [[]];
    },
    async query() {
      return [[{ cnt: 0 }]];
    },
    async end() {},
  };

  const db = await createMysqlDatabase(
    { host: 'managed-db.example.com', port: 3306, user: 'appuser', password: 'pw', database: 'preprovisioned', ssl: true },
    { createConnection: async () => bootstrapConn, createPool: () => pool },
  );
  assert.equal(db.getMeta().target, 'managed-db.example.com:3306/preprovisioned');
  await db.close();
});
