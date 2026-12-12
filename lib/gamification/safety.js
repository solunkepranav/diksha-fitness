const { getUserLocalDate, addDaysToDateStr } = require('../time');

// Admin-only private safety flags (never shown to clients as alerts/shaming)
function computeSafetyFlags({ measurements = [], lastActiveDate = null, joinedAt = null, timezone = 'Asia/Kolkata' }, nowDate = new Date()) {
  const flags = [];
  const todayLocal = getUserLocalDate(timezone, nowDate);

  // 1. "Review pace": weight loss exceeds ~1 kg/week over 4+ weeks
  if (measurements.length >= 2) {
    const first = measurements[0];
    const latest = measurements[measurements.length - 1];
    const startMs = new Date(`${first.date || first.recorded_date}T00:00:00Z`).getTime();
    const endMs = new Date(`${latest.date || latest.recorded_date}T00:00:00Z`).getTime();
    const spanDays = (endMs - startMs) / 86400000;
    const lostKg = Number(first.weight ?? first.weight_kg) - Number(latest.weight ?? latest.weight_kg);
    if (spanDays >= 28) {
      const ratePerWeek = lostKg / (spanDays / 7);
      if (ratePerWeek > 1.05) {
        flags.push('Review pace');
      }
    }
  }

  // 2. "Possible disengagement": 7+ days with no activity (for clients joined >= 7 days)
  const sevenDaysAgo = addDaysToDateStr(todayLocal, -7);
  if (joinedAt && joinedAt <= sevenDaysAgo) {
    if (!lastActiveDate || lastActiveDate <= sevenDaysAgo) {
      flags.push('Possible disengagement');
    }
  }

  return flags;
}

module.exports = {
  computeSafetyFlags,
};
