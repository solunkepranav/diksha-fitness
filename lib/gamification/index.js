const levels = require('./levels');
const streak = require('./streak');
const xp = require('./xp');
const consistency = require('./consistency');
const safety = require('./safety');
const badges = require('./badges');
const badgeCatalog = require('./badgeCatalog');
const leaderboard = require('./leaderboard');

module.exports = {
  ...levels,
  ...streak,
  ...xp,
  ...consistency,
  ...safety,
  ...badges,
  ...badgeCatalog,
  ...leaderboard,
};
