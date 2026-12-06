import { createDatabase } from './db.js';
import { createMysqlDatabase } from './mysqlDb.js';

/**
 * Initialize the configured database engine:
 * - 'mysql': strictly connects to MySQL (throws helpful error if offline/misconfigured)
 * - 'sqlite': strictly uses local SQLite database file (default data/medibuddy.db)
 * - 'auto': tries MySQL when MYSQL_HOST/MYSQL_PASSWORD/etc. are configured or local 3306 responds,
 *           and falls back smoothly to the local SQLite database file if MySQL is not running.
 */
export async function initializeDatabase(config, deps = {}) {
  const driver = (config.dbDriver || 'auto').toLowerCase();
  const createMysql = deps.createMysqlDatabase || createMysqlDatabase;
  const createSqlite = deps.createDatabase || createDatabase;

  if (driver === 'sqlite') {
    return createSqlite(config.dbPath);
  }

  if (driver === 'mysql') {
    return createMysql(config.mysql);
  }

  // 'auto' mode: try MySQL if user explicitly set MYSQL_* credentials or MySQL server is running,
  // otherwise seamlessly open local SQLite file (data/medibuddy.db) so the app runs without errors.
  const hasExplicitMysqlEnv = Boolean(config.mysql?.explicitlyConfigured);
  try {
    return await createMysql(config.mysql);
  } catch (err) {
    if (hasExplicitMysqlEnv) {
      console.warn(
        `[MediBuddy DB] MySQL connection failed (${err instanceof Error ? err.message : String(err)}). Falling back to SQLite file: ${config.dbPath}`,
      );
    }
    return createSqlite(config.dbPath);
  }
}
