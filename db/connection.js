const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

function resolveDataDir(customDir) {
  return path.resolve(customDir || process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
}

function openDatabase(options = {}) {
  const dataDir = resolveDataDir(options.dataDir);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = options.memory ? ':memory:' : options.dbPath || path.join(dataDir, 'diksha.sqlite');
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  return { db, dataDir, dbPath };
}

function backupDatabase(db, dataDir) {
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
  db.exec(`VACUUM INTO '${escaped}'`);
  return target;
}

module.exports = {
  resolveDataDir,
  openDatabase,
  backupDatabase,
};
