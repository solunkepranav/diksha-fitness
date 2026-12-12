const { getUserLocalParts } = require('../time');
const { BADGE_CATALOG, BADGE_GLYPHS } = require('./badgeCatalog');
const { computeStreak, getMondayOfWeek } = require('./streak');

async function ensureBadgeCatalog(db) {
  await db.transaction(async (tx) => {
    for (let idx = 0; idx < BADGE_CATALOG.length; idx += 1) {
      const b = BADGE_CATALOG[idx];
      await tx.run(
        `INSERT INTO badges (id, name, description, category, tier, icon_name, frame_shape, rule_json, sort_order, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           category = excluded.category,
           tier = excluded.tier,
           icon_name = excluded.icon_name,
           frame_shape = excluded.frame_shape,
           rule_json = excluded.rule_json,
           sort_order = excluded.sort_order`,
        [
          b.id,
          b.name,
          b.description,
          b.category,
          b.tier,
          b.icon_name,
          b.frame_shape,
          JSON.stringify(b.rule),
          idx + 1,
        ]
      );
    }
  });
}

async function gatherClientBadgeMetrics(db, clientId) {
  const user = await db.get('SELECT id, timezone FROM users WHERE id = ?', [clientId]);
  if (!user) return null;
  const tz = user.timezone || 'Asia/Kolkata';
  const profile = await db.get('SELECT * FROM client_profiles WHERE user_id = ?', [clientId]);
  if (!profile) return null;

  const checklistTotal = Number(
    (await db.get('SELECT COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ?', [clientId]))?.cnt || 0
  );

  const itemCountsRows = await db.all(
    'SELECT item_id, COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ? GROUP BY item_id',
    [clientId]
  );
  const itemCounts = new Map(itemCountsRows.map((r) => [r.item_id, Number(r.cnt)]));

  const fullChecklistDays = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM xp_events WHERE client_id = ? AND reason = 'checklist_full'", [clientId]))?.cnt || 0
  );
  const clipsWatched = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM xp_events WHERE client_id = ? AND reason = 'clip_watched'", [clientId]))?.cnt || 0
  );
  const comebackEvents = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM xp_events WHERE client_id = ? AND reason = 'comeback'", [clientId]))?.cnt || 0
  );

  const measurements = await db.all(
    'SELECT recorded_date, weight_kg FROM measurements WHERE client_id = ? ORDER BY recorded_date ASC, created_at ASC',
    [clientId]
  );
  const measurementsCount = measurements.length;
  const latestWeight = measurementsCount ? Number(measurements[measurementsCount - 1].weight_kg) : Number(profile.starting_weight_kg);
  const startW = Number(profile.starting_weight_kg);
  const targetW = Number(profile.target_weight_kg);
  const direction = startW >= targetW ? 1 : -1; // supports both fat loss and weight/muscle gain
  const deltaTowardTarget = Math.max(0, Number(((latestWeight - startW) * -direction).toFixed(2)));
  const totalSpan = Math.abs(startW - targetW);
  const goalPct = totalSpan > 0 ? Math.min(100, Math.max(0, Math.round((deltaTowardTarget / totalSpan) * 100))) : 0;

  // Maintainer: distinct measurement days within +-1 kg of target
  const maintainedDays = measurements.filter((m) => Math.abs(Number(m.weight_kg) - targetW) <= 1.0).length;

  const completedSessions = await db.all(
    "SELECT starts_at FROM sessions WHERE client_id = ? AND status = 'completed'",
    [clientId]
  );
  const sessionsCompleted = completedSessions.length;

  let before8Count = 0;
  let after19Count = 0;
  let weekendCount = 0;
  const weekDoneCounts = new Map();

  for (const s of completedSessions) {
    const parts = getUserLocalParts(tz, new Date(s.starts_at));
    const hr = Number(parts.hour);
    if (hr < 8) before8Count += 1;
    if (hr >= 19) after19Count += 1;
    const wkday = new Date(`${parts.localDate}T12:00:00Z`).getUTCDay();
    if (wkday === 0 || wkday === 6) weekendCount += 1;
    const mon = getMondayOfWeek(parts.localDate);
    weekDoneCounts.set(mon, (weekDoneCounts.get(mon) || 0) + 1);
  }

  const weeklyTarget = Number(profile.weekly_sessions_target || 4);
  let perfectWeeks = 0;
  for (const count of weekDoneCounts.values()) {
    if (count >= weeklyTarget) perfectWeeks += 1;
  }

  const activityRows = await db.all(
    'SELECT activity_date, had_checklist, had_session, had_clip, used_rest_token FROM daily_activity WHERE client_id = ? ORDER BY activity_date ASC',
    [clientId]
  );
  const todayLocal = getUserLocalParts(tz).localDate;
  const streak = computeStreak(activityRows, todayLocal, tz);

  const remPrefs = await db.get('SELECT * FROM reminder_preferences WHERE client_id = ?', [clientId]);
  const pushSubs = Number((await db.get('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE client_id = ?', [clientId]))?.cnt || 0);
  const reminderConfigured = pushSubs > 0 || Boolean(remPrefs && (remPrefs.email_enabled || remPrefs.push_enabled));

  const podiumWeeks = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM leaderboard_snapshots WHERE client_id = ? AND board_type = 'week' AND rank_num <= 3", [clientId]))?.cnt || 0
  );
  const top10Months = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM leaderboard_snapshots WHERE client_id = ? AND board_type = 'month' AND rank_num <= 10", [clientId]))?.cnt || 0
  );
  const risingStar = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM leaderboard_snapshots WHERE client_id = ? AND board_type = 'week' AND prev_rank IS NOT NULL AND (prev_rank - rank_num) >= 3", [clientId]))?.cnt || 0
  );

  return {
    profileComplete: 1,
    checklistTotal,
    itemCounts,
    fullChecklistDays,
    clipsWatched,
    comebackEvents,
    measurementsCount,
    sessionsCompleted,
    before8Count,
    after19Count,
    weekendCount,
    perfectWeeks,
    streakBest: Math.max(Number(profile.streak_best || 0), streak.streakBest),
    restTokenUsed: streak.restTokenUsedThisWeek || streak.restTokenUsedWeeks.length > 0 ? 1 : 0,
    reminderConfigured: reminderConfigured ? 1 : 0,
    deltaTowardTarget,
    goalPct,
    maintainedDays,
    backStronger: comebackEvents > 0 && perfectWeeks > 0 ? 1 : 0,
    podiumWeeks,
    top10Months,
    risingStar,
  };
}

function measureRuleProgress(rule, m) {
  const target = Number(rule.target || 1);
  let current = 0;

  switch (rule.type) {
    case 'profile_complete': current = m.profileComplete; break;
    case 'checklist_total': current = m.checklistTotal; break;
    case 'sessions_completed': current = m.sessionsCompleted; break;
    case 'measurements_count': current = m.measurementsCount; break;
    case 'reminder_configured': current = m.reminderConfigured; break;
    case 'streak_best': current = m.streakBest; break;
    case 'perfect_weeks': current = m.perfectWeeks; break;
    case 'rest_token_used': current = m.restTokenUsed; break;
    case 'item_days': current = m.itemCounts.get(rule.itemId) || 0; break;
    case 'full_checklist_days': current = m.fullChecklistDays; break;
    case 'clips_watched': current = m.clipsWatched; break;
    case 'sessions_before_hour': current = m.before8Count; break;
    case 'sessions_after_hour': current = m.after19Count; break;
    case 'weekend_sessions': current = m.weekendCount; break;
    case 'goal_kg_delta': current = m.deltaTowardTarget; break;
    case 'goal_pct': current = m.goalPct; break;
    case 'maintained_days': current = m.maintainedDays; break;
    case 'comeback_events': current = m.comebackEvents; break;
    case 'back_stronger': current = m.backStronger; break;
    case 'podium_week': current = m.podiumWeeks; break;
    case 'top_10_month': current = m.top10Months; break;
    case 'rising_star': current = m.risingStar; break;
    default: current = 0;
  }

  const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
  return {
    current: Number(Number(current).toFixed(1)),
    target,
    pct,
    satisfied: current >= target,
  };
}

async function evaluateBadges(db, clientId) {
  await ensureBadgeCatalog(db);
  const metrics = await gatherClientBadgeMetrics(db, clientId);
  if (!metrics) return { badges: [], newlyUnlocked: [] };

  const catalogRows = await db.all('SELECT * FROM badges WHERE deleted_at IS NULL ORDER BY sort_order ASC');

  const earnedRows = await db.all('SELECT badge_id, earned_at FROM user_badges WHERE client_id = ?', [clientId]);
  const existingEarned = new Map(earnedRows.map((r) => [r.badge_id, r.earned_at]));

  const nowIso = new Date().toISOString();
  const newlyUnlocked = [];
  const badges = [];

  for (const row of catalogRows) {
    const rule = JSON.parse(row.rule_json || '{}');
    const prog = measureRuleProgress(rule, metrics);
    let earnedAt = existingEarned.get(row.id) || null;

    if (!earnedAt && prog.satisfied) {
      const info = await db.run(
        'INSERT INTO user_badges (client_id, badge_id, earned_at) VALUES (?, ?, ?) ON CONFLICT (client_id, badge_id) DO NOTHING',
        [clientId, row.id, nowIso]
      );
      earnedAt = nowIso;
      if (info.changes > 0) {
        newlyUnlocked.push({
          id: row.id,
          name: row.name,
          description: row.description,
          category: row.category,
          tier: row.tier,
          iconName: row.icon_name,
          frameShape: row.frame_shape,
          earnedAt,
        });
      }
    }

    const earned = Boolean(earnedAt);
    badges.push({
      id: row.id,
      name: row.name,
      description: row.description,
      category: row.category,
      tier: Number(row.tier),
      iconName: row.icon_name,
      iconPath: `/icons/badges/${row.icon_name}.svg`,
      glyphInner: BADGE_GLYPHS[row.icon_name] || BADGE_GLYPHS.star,
      frameShape: row.frame_shape,
      earned,
      earnedAt,
      progressCurrent: earned ? prog.target : prog.current,
      progressTarget: prog.target,
      progressPct: earned ? 100 : prog.pct,
    });
  }

  return { badges, newlyUnlocked };
}

module.exports = {
  ensureBadgeCatalog,
  evaluateBadges,
};
