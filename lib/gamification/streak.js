const { addDaysToDateStr, getIsoWeekKey, getUserLocalDate } = require('../time');

function computeStreak(activityRows, todayLocalDate, timezone = 'Asia/Kolkata') {
  const dayMap = new Map();
  for (const row of activityRows || []) {
    const active = Boolean(row.had_checklist || row.had_session);
    const restUsed = Boolean(row.used_rest_token);
    if (active || restUsed) {
      dayMap.set(row.activity_date, { active, restUsed });
    }
  }

  // Evaluate backwards from today (or yesterday if today isn't logged yet), auto-bridging at most 1 missed day per ISO week
  const activeDates = Array.from(dayMap.keys()).sort();
  if (activeDates.length === 0) {
    return {
      streakCurrent: 0,
      streakBest: 0,
      lastActiveDate: null,
      restTokenUsedWeeks: [],
      restTokenAvailable: true,
      restTokenUsedThisWeek: false,
      heatmapDays: buildHeatmapDays(dayMap, todayLocalDate, 42),
    };
  }

  const lastActiveDate = activeDates[activeDates.length - 1];
  const currentIsoWeek = getIsoWeekKey(timezone, new Date(`${todayLocalDate}T12:00:00Z`));
  const usedWeeks = new Set();

  // Compute current streak walking backwards from today/yesterday with 1 rest token per ISO week
  let anchor = null;
  if (dayMap.has(todayLocalDate)) {
    anchor = todayLocalDate;
  } else {
    const yesterday = addDaysToDateStr(todayLocalDate, -1);
    if (dayMap.has(yesterday)) {
      anchor = yesterday;
    } else {
      // Check if 2 days ago was active and yesterday can use this week's rest token
      const twoDaysAgo = addDaysToDateStr(todayLocalDate, -2);
      const yWeek = getIsoWeekKey(timezone, new Date(`${yesterday}T12:00:00Z`));
      if (dayMap.has(twoDaysAgo) && !usedWeeks.has(yWeek)) {
        usedWeeks.add(yWeek);
        dayMap.set(yesterday, { active: false, restUsed: true });
        anchor = yesterday;
      }
    }
  }

  let streakCurrent = 0;
  let cursor = anchor;
  while (cursor) {
    if (dayMap.has(cursor)) {
      streakCurrent += 1;
      cursor = addDaysToDateStr(cursor, -1);
      continue;
    }
    // Check if a 1-day gap can be bridged by that ISO week's rest token
    const prevDay = addDaysToDateStr(cursor, -1);
    const gapWeek = getIsoWeekKey(timezone, new Date(`${cursor}T12:00:00Z`));
    if (dayMap.has(prevDay) && !usedWeeks.has(gapWeek)) {
      usedWeeks.add(gapWeek);
      dayMap.set(cursor, { active: false, restUsed: true });
      streakCurrent += 1;
      cursor = prevDay;
    } else {
      break;
    }
  }

  // Compute best streak across all sorted dates (including bridged rest tokens)
  const allDates = Array.from(dayMap.keys()).sort();
  let streakBest = 0;
  let run = 0;
  let prev = null;
  for (const d of allDates) {
    if (prev && addDaysToDateStr(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > streakBest) streakBest = run;
    prev = d;
  }

  const restTokenUsedThisWeek = usedWeeks.has(currentIsoWeek) ||
    Array.from(dayMap.entries()).some(([d, v]) => v.restUsed && getIsoWeekKey(timezone, new Date(`${d}T12:00:00Z`)) === currentIsoWeek);

  return {
    streakCurrent,
    streakBest: Math.max(streakBest, streakCurrent),
    lastActiveDate,
    restTokenUsedWeeks: Array.from(usedWeeks),
    restTokenAvailable: !restTokenUsedThisWeek,
    restTokenUsedThisWeek,
    heatmapDays: buildHeatmapDays(dayMap, todayLocalDate, 42),
  };
}

function buildHeatmapDays(dayMap, todayLocalDate, daysCount = 42) {
  const days = [];
  for (let i = daysCount - 1; i >= 0; i--) {
    const date = addDaysToDateStr(todayLocalDate, -i);
    const info = dayMap.get(date);
    const state = info ? (info.active ? 'active' : 'rest_token') : 'none';
    days.push({ date, state });
  }
  return days;
}

function getMondayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() - (day - 1));
  return dt.toISOString().slice(0, 10);
}

function weeklyProgress(sessions, timezone = 'Asia/Kolkata', nowDate = new Date(), plannedFallback = 4) {
  const todayLocal = getUserLocalDate(timezone, nowDate);
  const weekMonday = getMondayOfWeek(todayLocal);
  const weekSunday = addDaysToDateStr(weekMonday, 6);

  const inWeek = (sessions || []).filter((s) => {
    const ld = s.localDate || getUserLocalDate(timezone, new Date(s.startsAt || s.starts_at));
    return ld >= weekMonday && ld <= weekSunday && s.status !== 'cancelled' && s.status !== 'rescheduled';
  });

  const completed = inWeek.filter((s) => s.status === 'completed').length;
  const planned = inWeek.length > 0 ? inWeek.length : Number(plannedFallback || 4);
  return {
    weekStart: weekMonday,
    weekEnd: weekSunday,
    completed,
    planned,
    pct: planned > 0 ? Math.min(100, Math.round((completed / planned) * 100)) : 0,
  };
}

module.exports = {
  computeStreak,
  weeklyProgress,
  getMondayOfWeek,
};
