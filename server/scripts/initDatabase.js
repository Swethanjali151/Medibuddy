import { getRuntimeConfig } from '../config.js';
import { initializeDatabase } from '../dbFactory.js';

/**
 * Creates and initializes the configured database (data/medibuddy.db SQLite file or MySQL schema)
 * so database IDE extensions can open and inspect all tables immediately.
 */
async function main() {
  const config = getRuntimeConfig();
  const db = await initializeDatabase(config);
  const meta = db.getMeta?.() || { driver: 'sqlite', target: config.dbPath };
  const state = await db.getState();
  await db.close();

  console.log(`[MediBuddy DB Init] Initialized ${meta.driver} database at ${meta.target}`);
  console.log(`[MediBuddy DB Init] Tables ready: fcr_requests (${state.stats.fcrCount}), non_fcr_requests (${state.stats.nonFcrCount}), sent_emails (${state.emails.length}), audit_rejections (${state.stats.rejectedCount}), doctor_consultations (${state.stats.doctorConsultationsCount || 0}), dedup_locks`);
}

main().catch((err) => {
  console.error('[MediBuddy DB Init] Failed:', err);
  process.exit(1);
});
