const { randomToken } = require('../crypto');
const { getUserLocalDate, addDaysToDateStr } = require('../time');
const { levelFor } = require('./levels');
const { computeStreak, weeklyProgress } = require('./streak');
const { evaluateBadges } = require('./badges');

const DAILY_XP_CAP = 250;

async function getTodayXpTotal(db, clientId, eventDate) {
  const row = await db.get(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM xp_events WHERE client_id = ? AND event_date = ?',
    [clientId, eventDate]
  );
  return Number(row?.total || 0);
}

async function awardXp(db, clientId, { amount, reason, refId, eventDate, skipCap = false }) {
  if (!refId) throw new Error('xp_events.ref_id is required.');
  const user = await db.get('SELECT timezone FROM users WHERE id = ?', [clientId]);
  if (!user) return { awarded: 0, levelUp: null };

  const tz = user.timezone || 'Asia/Kolkata';
  const resolvedDate = eventDate || getUserLocalDate(tz);
  const beforeRow = await db.get('SELECT xp_total, level_num FROM client_profiles WHERE user_id = ?', [clientId]);
  const prevLevel = Number(beforeRow?.level_num || 1);

  let toAward = Number(amount || 0);
  if (toAward > 0 && !skipCap) {
    const todayTotal = await getTodayXpTotal(db, clientId, resolvedDate);
    toAward = Math.min(toAward, Math.max(0, DAILY_XP_CAP - todayTotal));
  }

  if (toAward === 0) {
    return { awarded: 0, levelUp: null };
  }

  const info = await db.run(
    `INSERT INTO xp_events (id, client_id, amount, reason, ref_id, event_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (client_id, reason, ref_id) DO NOTHING`,
    [`xpe-${randomToken(6)}`, clientId, toAward, reason, refId, resolvedDate, new Date().toISOString()]
  );

  if (info.changes === 0) {
    return { awarded: 0, deduped: true, levelUp: null };
  }

  // Check comeback bonus (+50 XP if returning after 7+ days away)
  if (toAward > 0 && reason !== 'comeback' && reason !== 'profile_complete') {
    const prevActivity = await db.get(
      'SELECT activity_date FROM daily_activity WHERE client_id = ? AND activity_date < ? AND (had_checklist = 1 OR had_session = 1) ORDER BY activity_date DESC LIMIT 1',
      [clientId, resolvedDate]
    );
    if (prevActivity) {
      const sevenDaysAgo = addDaysToDateStr(resolvedDate, -7);
      if (prevActivity.activity_date <= sevenDaysAgo) {
        const capLeft = Math.max(0, DAILY_XP_CAP - (await getTodayXpTotal(db, clientId, resolvedDate)));
        const comebackAmt = Math.min(50, capLeft);
        if (comebackAmt > 0) {
          await db.run(
            `INSERT INTO xp_events (id, client_id, amount, reason, ref_id, event_date, created_at)
             VALUES (?, ?, ?, 'comeback', ?, ?, ?)
             ON CONFLICT (client_id, reason, ref_id) DO NOTHING`,
            [`xpe-${randomToken(6)}`, clientId, comebackAmt, `comeback:${resolvedDate}`, resolvedDate, new Date().toISOString()]
          );
        }
      }
    }
  }

  const rebuilt = await rebuildGamification(db, clientId);
  const badgeRes = await evaluateBadges(db, clientId);
  const levelUp = rebuilt && rebuilt.levelNum > prevLevel
    ? { from: prevLevel, to: rebuilt.levelNum, levelName: rebuilt.levelName }
    : null;

  return { awarded: toAward, levelUp, gamification: rebuilt, newlyUnlocked: badgeRes.newlyUnlocked };
}

async function rebuildGamification(db, clientId, nowDate = new Date()) {
  const user = await db.get('SELECT timezone FROM users WHERE id = ?', [clientId]);
  if (!user) return null;

  const tz = user.timezone || 'Asia/Kolkata';
  const xpRow = await db.get('SELECT COALESCE(SUM(amount), 0) AS total FROM xp_events WHERE client_id = ?', [clientId]);
  const xpTotal = Math.max(0, Number(xpRow?.total || 0));
  const lvl = levelFor(xpTotal);

  const activityRows = await db.all(
    'SELECT activity_date, had_checklist, had_session, had_clip, used_rest_token FROM daily_activity WHERE client_id = ? ORDER BY activity_date ASC',
    [clientId]
  );

  const todayLocal = getUserLocalDate(tz, nowDate);
  const streak = computeStreak(activityRows, todayLocal, tz);

  await db.run(
    `UPDATE client_profiles
     SET xp_total = ?, level_num = ?, streak_current = ?, streak_best = ?, last_active_date = ?
     WHERE user_id = ?`,
    [xpTotal, lvl.level, streak.streakCurrent, streak.streakBest, streak.lastActiveDate, clientId]
  );

  return {
    xpTotal,
    levelNum: lvl.level,
    levelName: lvl.name,
    nextMinXp: lvl.nextMinXp,
    streakCurrent: streak.streakCurrent,
    streakBest: streak.streakBest,
    lastActiveDate: streak.lastActiveDate,
    restTokenAvailable: streak.restTokenAvailable,
    restTokenUsedThisWeek: streak.restTokenUsedThisWeek,
    heatmapDays: streak.heatmapDays,
  };
}

async function markClipWatched(db, clientId, percentWatched = 100) {
  if (Number(percentWatched) < 80) {
    return { awarded: 0, watched: false };
  }
  const user = await db.get('SELECT timezone FROM users WHERE id = ?', [clientId]);
  if (!user) return null;
  const eventDate = getUserLocalDate(user.timezone || 'Asia/Kolkata');

  await db.run(
    `INSERT INTO daily_activity (client_id, activity_date, had_clip)
     VALUES (?, ?, 1)
     ON CONFLICT(client_id, activity_date) DO UPDATE SET had_clip = 1`,
    [clientId, eventDate]
  );

  const res = await awardXp(db, clientId, {
    amount: 30,
    reason: 'clip_watched',
    refId: `clip:${eventDate}`,
    eventDate,
  });

  return { watched: true, ...res };
}

async function closeWeeklyGoals(db, nowDate = new Date()) {
  const clients = await db.all(
    `SELECT u.id, u.timezone, p.weekly_sessions_target
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     WHERE u.role = 'client'`
  );

  const awardedList = [];
  for (const c of clients) {
    const tz = c.timezone || 'Asia/Kolkata';
    const sessions = await db.all('SELECT * FROM sessions WHERE client_id = ?', [c.id]);
    const wp = weeklyProgress(sessions, tz, nowDate, c.weekly_sessions_target);
    if (wp.completed >= Number(c.weekly_sessions_target || 4)) {
      const res = await awardXp(db, c.id, {
        amount: 150,
        reason: 'weekly_goal',
        refId: `weekly:${wp.weekStart}`,
        eventDate: getUserLocalDate(tz, nowDate),
        skipCap: true,
      });
      if (res.awarded > 0) awardedList.push({ clientId: c.id, weekStart: wp.weekStart, awarded: res.awarded });
    }
  }
  return awardedList;
}

module.exports = {
  DAILY_XP_CAP,
  getTodayXpTotal,
  awardXp,
  rebuildGamification,
  markClipWatched,
  closeWeeklyGoals,
};
