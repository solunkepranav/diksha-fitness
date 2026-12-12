const fs = require('node:fs');
const path = require('node:path');
const { createSqliteAdapter, createPostgresAdapter } = require('./adapter');

function resolveDataDir(customDir) {
  return path.resolve(customDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
}

function openDatabase(options = {}) {
  const databaseUrl =
    options.databaseUrl ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.STORAGE_DATABASE_URL ||
    process.env.STORAGE_POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    '';
  if (databaseUrl) {
    let pool;
    if (databaseUrl.includes('.neon.tech')) {
      const { Pool } = require('@neondatabase/serverless');
      pool = new Pool({ connectionString: databaseUrl });
    } else {
      const { Pool } = require('pg');
      const isLocal = /localhost|127\.0\.0\.1/i.test(databaseUrl);
      pool = new Pool({
        connectionString: databaseUrl,
        max: 3,
        ssl: isLocal ? false : { rejectUnauthorized: false },
      });
    }
    const db = createPostgresAdapter(pool);
    return { db, dialect: 'postgres', dataDir: null, dbPath: null };
  }

  const Database = require('better-sqlite3');
  const dataDir = resolveDataDir(options.dataDir);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = options.memory ? ':memory:' : options.dbPath || path.join(dataDir, 'diksha.sqlite');
  const sqliteDb = new Database(dbPath);
  sqliteDb.pragma('foreign_keys = ON');
  sqliteDb.pragma('journal_mode = WAL');
  sqliteDb.pragma('busy_timeout = 5000');
  const db = createSqliteAdapter(sqliteDb);
  return { db, dialect: 'sqlite', dataDir, dbPath };
}

async function backupDatabase(db, dataDir) {
  if (!db || db.dialect !== 'sqlite' || !dataDir) {
    return null;
  }
  const backupDir = path.join(resolveDataDir(dataDir), 'backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const target = path.join(backupDir, `diksha-${stamp}.sqlite`);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
  const escaped = target.replace(/'/g, "''");
  await db.exec(`VACUUM INTO '${escaped}'`);
  return target;
}

module.exports = {
  resolveDataDir,
  openDatabase,
  backupDatabase,
};
