const { openDatabase, backupDatabase } = require('./connection');
const { runMigrations } = require('./migrate');
const { ensureDefaultClips, markPastSessionsMissed } = require('./repositories/sessionsRepo');
const { ensureDefaultChecklistItems } = require('./repositories/trackingRepo');
const { ensureBadgeCatalog, ensureDefaultChallenges, recalculateLeaderboards } = require('../lib/gamification');
const { ensureAdminFromEnv } = require('./repositories/usersRepo');
const { importLegacyJsonIfPresent } = require('./import-legacy');
const { seedDemoDataIfEnabled } = require('./seedDemo');

async function initDb(options = {}) {
  const { db, dialect, dataDir, dbPath } = openDatabase(options);
  try {
    await runMigrations(db);
    await ensureDefaultClips(db);
    await ensureDefaultChecklistItems(db);
    await ensureBadgeCatalog(db);
    await ensureDefaultChallenges(db);

    if (dialect === 'sqlite' && !options.skipLegacyImport && dataDir) {
      await importLegacyJsonIfPresent(db, dataDir);
    }

    await ensureAdminFromEnv(db);
    await seedDemoDataIfEnabled(db);
    await markPastSessionsMissed(db);
    await recalculateLeaderboards(db);

    return {
      db,
      dialect,
      dataDir,
      dbPath,
      backupDatabase: () => backupDatabase(db, dataDir),
    };
  } catch (err) {
    await db.close();
    throw err;
  }
}

module.exports = {
  initDb,
};
