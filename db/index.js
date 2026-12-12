const { openDatabase, backupDatabase } = require('./connection');
const { runMigrations } = require('./migrate');
const { ensureDefaultClips, markPastSessionsMissed } = require('./repositories/sessionsRepo');
const { ensureDefaultChecklistItems } = require('./repositories/trackingRepo');
const { ensureBadgeCatalog, ensureDefaultChallenges, recalculateLeaderboards } = require('../lib/gamification');
const { ensureAdminFromEnv } = require('./repositories/usersRepo');
const { importLegacyJsonIfPresent } = require('./import-legacy');
const { seedDemoDataIfEnabled } = require('./seedDemo');

function initDb(options = {}) {
  const { db, dataDir, dbPath } = openDatabase(options);
  try {
    runMigrations(db);
    ensureDefaultClips(db);
    ensureDefaultChecklistItems(db);
    ensureBadgeCatalog(db);
    ensureDefaultChallenges(db);

    if (!options.skipLegacyImport) {
      importLegacyJsonIfPresent(db, dataDir);
    }

    ensureAdminFromEnv(db);
    seedDemoDataIfEnabled(db);
    markPastSessionsMissed(db);
    recalculateLeaderboards(db);

    return { db, dataDir, dbPath, backupDatabase: () => backupDatabase(db, dataDir) };
  } catch (err) {
    db.close();
    throw err;
  }
}

module.exports = {
  initDb,
};
