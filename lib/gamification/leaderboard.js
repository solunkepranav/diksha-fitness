const { randomToken } = require('../crypto');
const { getUserLocalDate, addDaysToDateStr } = require('../time');
const { consistencyScore } = require('./consistency');
const { getMondayOfWeek } = require('./streak');
const { evaluateBadges } = require('./badges');

function leagueForLevel(levelNum) {
  const lvl = Number(levelNum || 1);
  if (lvl >= 6) return 'Elite';
  if (lvl >= 3) return 'Regular';
  return 'Starter';
}

function getPeriodKeys(nowDate = new Date(), timezone = 'Asia/Kolkata') {
  const todayLocal = getUserLocalDate(timezone, nowDate);
  const weekStart = getMondayOfWeek(todayLocal);
  const weekEnd = addDaysToDateStr(weekStart, 6);
  const monthKey = todayLocal.slice(0, 7);
  const monthStart = `${monthKey}-01`;
  return { todayLocal, weekStart, weekEnd, monthKey, monthStart };
}

async function computeClientWindowStats(db, clientRow, startDate, endDate, daysInWindow) {
  const tz = clientRow.timezone || 'Asia/Kolkata';

  // Planned vs verified completed sessions in window
  const sessions = await db.all(
    "SELECT starts_at, status FROM sessions WHERE client_id = ? AND status NOT IN ('cancelled', 'rescheduled')",
    [clientRow.id]
  );

  let planned = 0;
  let completed = 0;
  for (const s of sessions) {
    const ld = getUserLocalDate(tz, new Date(s.starts_at));
    if (ld >= startDate && ld <= endDate) {
      planned += 1;
      if (s.status === 'completed') completed += 1;
    }
  }
  const effectivePlanned = planned > 0 ? planned : Math.max(1, Math.round((Number(clientRow.weekly_sessions_target || 4) * daysInWindow) / 7));

  const itemCount = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM checklist_items WHERE (client_id IS NULL OR client_id = ?) AND active = 1 AND deleted_at IS NULL", [clientRow.id]))?.cnt || 5
  );
  const chkDone = Number(
    (await db.get('SELECT COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ? AND log_date >= ? AND log_date <= ?', [clientRow.id, startDate, endDate]))?.cnt || 0
  );
  const clipsWatched = Number(
    (await db.get("SELECT COUNT(*) AS cnt FROM daily_activity WHERE client_id = ? AND activity_date >= ? AND activity_date <= ? AND had_clip = 1", [clientRow.id, startDate, endDate]))?.cnt || 0
  );

  return consistencyScore({
    sessionsCompleted: completed,
    sessionsPlanned: effectivePlanned,
    checklistDone: chkDone,
    checklistTotal: itemCount * daysInWindow,
    streakDays: Number(clientRow.streak_current || 0),
    clipsWatched,
    clipsTarget: Math.max(1, Math.round((Number(clientRow.weekly_sessions_target || 4) * daysInWindow) / 7)),
  });
}

async function recalculateLeaderboards(db, nowDate = new Date()) {
  const { todayLocal, weekStart, weekEnd, monthKey, monthStart } = getPeriodKeys(nowDate, 'Asia/Kolkata');
  const fourteenDaysAgo = addDaysToDateStr(todayLocal, -14);

  const optedInClients = await db.all(
    `SELECT u.id, u.name, u.timezone, u.created_at,
            p.display_alias, p.avatar_monogram, p.weekly_sessions_target,
            p.xp_total, p.level_num, p.streak_current, p.last_active_date, p.league, p.prev_league
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     WHERE u.role = 'client' AND p.leaderboard_opt_in = 1`
  );

  // Update leagues (Starter / Regular / Elite) cleanly
  for (const c of optedInClients) {
    const newLeague = leagueForLevel(c.level_num);
    if (newLeague !== c.league) {
      await db.run('UPDATE client_profiles SET prev_league = league, league = ? WHERE user_id = ?', [newLeague, c.id]);
      c.prev_league = c.league;
      c.league = newLeague;
    }
  }

  // Active filter: inactive 14+ days drop to 'paused' (only if joined >= 14 days ago or had older activity)
  const activeClients = optedInClients.filter((c) => {
    const joinedDate = c.created_at.slice(0, 10);
    if (!c.last_active_date) return joinedDate > fourteenDaysAgo;
    return c.last_active_date > fourteenDaysAgo;
  });

  const boards = [
    { type: 'week', periodKey: weekStart },
    { type: 'month', periodKey: monthKey },
    { type: 'all_xp', periodKey: 'all' },
    { type: 'streak', periodKey: 'current' },
  ];

  await db.transaction(async (tx) => {
    for (const board of boards) {
      const prevRows = await tx.all(
        'SELECT client_id, rank_num FROM leaderboard_snapshots WHERE board_type = ? AND period_key = ?',
        [board.type, board.periodKey]
      );
      const prevRanks = new Map(prevRows.map((r) => [r.client_id, Number(r.rank_num)]));

      await tx.run('DELETE FROM leaderboard_snapshots WHERE board_type = ? AND period_key = ?', [
        board.type,
        board.periodKey,
      ]);

      const scored = [];
      for (const c of activeClients) {
        let components;
        let sortPrimary = 0;

        if (board.type === 'week') {
          components = await computeClientWindowStats(tx, c, weekStart, weekEnd, 7);
          sortPrimary = components.total;
        } else if (board.type === 'month') {
          components = await computeClientWindowStats(tx, c, monthStart, todayLocal, Math.max(1, Number(todayLocal.slice(8, 10))));
          sortPrimary = components.total;
        } else if (board.type === 'all_xp') {
          components = { sessionsScore: 0, checklistScore: 0, streakScore: 0, clipScore: 0, total: Number(c.xp_total || 0) };
          sortPrimary = Number(c.xp_total || 0);
        } else {
          components = { sessionsScore: 0, checklistScore: 0, streakScore: 0, clipScore: 0, total: Number(c.streak_current || 0) };
          sortPrimary = Number(c.streak_current || 0);
        }

        scored.push({
          clientId: c.id,
          sortPrimary,
          streak: Number(c.streak_current || 0),
          createdAt: c.created_at,
          components,
        });
      }

      // Fair tie-breakers: primary metric desc -> streak desc -> earlier join asc
      scored.sort((a, b) => {
        if (b.sortPrimary !== a.sortPrimary) return b.sortPrimary - a.sortPrimary;
        if (b.streak !== a.streak) return b.streak - a.streak;
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });

      const nowIso = new Date().toISOString();
      for (let idx = 0; idx < scored.length; idx += 1) {
        const item = scored[idx];
        const rank = idx + 1;
        await tx.run(
          `INSERT INTO leaderboard_snapshots (
             id, board_type, period_key, client_id,
             sessions_score, checklist_score, streak_score, clip_score, consistency_score,
             rank_num, prev_rank, computed_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `lbs-${randomToken(6)}`,
            board.type,
            board.periodKey,
            item.clientId,
            item.components.sessionsScore,
            item.components.checklistScore,
            item.components.streakScore,
            item.components.clipScore,
            item.components.total,
            rank,
            prevRanks.get(item.clientId) ?? null,
            nowIso,
          ]
        );
      }
    }
  });

  // Re-evaluate community badges (Podium / Top 10 Month / Rising Star)
  for (const c of activeClients) {
    await evaluateBadges(db, c.id);
  }
}

function getClientDisplayIdentity(row) {
  const fallbackName = String(row.name || 'Member').trim().split(/\s+/)[0];
  const alias = row.display_alias || `${fallbackName}_${row.id.slice(-3).toUpperCase()}`;
  const monogram = row.avatar_monogram || alias.slice(0, 2).toUpperCase();
  return { alias, monogram };
}

async function getLeaderboardView(db, { boardType = 'week', viewerClientId = null, leagueFilter = 'all' }) {
  const { weekStart, monthKey } = getPeriodKeys(new Date(), 'Asia/Kolkata');
  const periodKey =
    boardType === 'week' ? weekStart : boardType === 'month' ? monthKey : boardType === 'all_xp' ? 'all' : 'current';

  const rows = await db.all(
    `SELECT ls.*, u.name, p.display_alias, p.avatar_monogram, p.league, p.prev_league, p.streak_current
     FROM leaderboard_snapshots ls
     JOIN users u ON u.id = ls.client_id
     JOIN client_profiles p ON p.user_id = ls.client_id
     WHERE ls.board_type = ? AND ls.period_key = ? AND p.leaderboard_opt_in = 1
     ORDER BY ls.rank_num ASC`,
    [boardType, periodKey]
  );

  const filtered = leagueFilter === 'all' ? rows : rows.filter((r) => r.league === leagueFilter);

  // Never expose real names, weights, or health data
  const entries = filtered.map((r, idx) => {
    const { alias, monogram } = getClientDisplayIdentity(r);
    const rank = leagueFilter === 'all' ? Number(r.rank_num) : idx + 1;
    const rankDelta = r.prev_rank != null ? Number(r.prev_rank) - Number(r.rank_num) : 0;
    return {
      clientId: viewerClientId && r.client_id === viewerClientId ? r.client_id : undefined,
      isMe: viewerClientId ? r.client_id === viewerClientId : false,
      alias,
      monogram,
      league: r.league,
      rank,
      rankDelta,
      score: Number(r.consistency_score),
      components: {
        sessions: Number(r.sessions_score),
        checklist: Number(r.checklist_score),
        streak: Number(r.streak_score),
        clips: Number(r.clip_score),
      },
    };
  });

  const top10 = entries.slice(0, 10);
  const myIndex = entries.findIndex((e) => e.isMe);
  const me = myIndex >= 0 ? entries[myIndex] : null;
  const above = myIndex > 0 ? entries[myIndex - 1] : null;
  const gapToAbove = me && above ? Number((above.score - me.score).toFixed(1)) : 0;

  let viewerStatus = null;
  if (viewerClientId) {
    const prof = await db.get(
      'SELECT leaderboard_opt_in, last_active_date, league, prev_league FROM client_profiles WHERE user_id = ?',
      [viewerClientId]
    );
    const uRow = await db.get('SELECT created_at, timezone FROM users WHERE id = ?', [viewerClientId]);
    const todayLocal = getUserLocalDate(uRow?.timezone || 'Asia/Kolkata');
    const fourteenAgo = addDaysToDateStr(todayLocal, -14);
    const isPaused = prof && prof.last_active_date && prof.last_active_date <= fourteenAgo;
    viewerStatus = {
      optedIn: Boolean(prof?.leaderboard_opt_in),
      paused: Boolean(isPaused),
      league: prof?.league || 'Starter',
      leagueMoved: prof?.prev_league && prof.prev_league !== prof.league ? `Moved from ${prof.prev_league} to ${prof.league} league` : null,
      me,
      summaryLine: me
        ? above
          ? `You are #${me.rank} · ${gapToAbove} points behind #${above.rank}`
          : `You are #${me.rank} · Leading the board`
        : isPaused
          ? 'Paused (inactive 14+ days) — log any activity to rejoin'
          : 'Opt in to see your live consistency rank',
    };
  }

  return { boardType, periodKey, top10, viewerStatus };
}

async function getAdminLeaderboard(db) {
  const clients = await db.all(
    `SELECT u.id, u.name, u.email, u.timezone, u.created_at,
            p.weekly_sessions_target, p.xp_total, p.level_num, p.streak_current, p.last_active_date,
            p.leaderboard_opt_in, p.display_alias, p.consent_public, p.featured_week_at
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     WHERE u.role = 'client'`
  );

  const { todayLocal, weekStart, weekEnd } = getPeriodKeys(new Date(), 'Asia/Kolkata');
  const sevenAgo = addDaysToDateStr(todayLocal, -7);

  const ranked = [];
  for (const c of clients) {
    const score = await computeClientWindowStats(db, c, weekStart, weekEnd, 7);
    const atRisk = !c.last_active_date || c.last_active_date <= sevenAgo;
    ranked.push({
      id: c.id,
      name: c.name,
      email: c.email,
      alias: c.display_alias,
      optedIn: Boolean(c.leaderboard_opt_in),
      consentPublic: Boolean(c.consent_public),
      featuredThisWeek: Boolean(c.featured_week_at && c.featured_week_at >= weekStart),
      consistencyScore: score.total,
      components: score,
      streak: Number(c.streak_current || 0),
      xp: Number(c.xp_total || 0),
      atRisk,
    });
  }

  ranked.sort((a, b) => b.consistencyScore - a.consistencyScore || b.streak - a.streak);
  return ranked;
}

async function ensureDefaultChallenges(db) {
  const { weekStart, weekEnd } = getPeriodKeys(new Date(), 'Asia/Kolkata');
  const count = Number((await db.get('SELECT COUNT(*) AS cnt FROM challenges WHERE deleted_at IS NULL'))?.cnt || 0);
  if (count > 0) return;

  const insertSql = `INSERT INTO challenges (id, title, description, metric, target_value, starts_on, ends_on, is_team, badge_id, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT (id) DO NOTHING`;
  await db.run(insertSql, ['chg-week-sessions', 'Hit 4/4 Sessions This Week', 'Complete every planned session on your schedule.', 'sessions', 4, weekStart, weekEnd, 0, 'perfect-week']);
  await db.run(insertSql, ['chg-water-7', '7 Days of Hydration', 'Check off your daily 3L water goal all 7 days.', 'water', 7, weekStart, weekEnd, 0, 'water-7']);
  await db.run(insertSql, ['chg-squad-clips', 'Squad: 20 Clips Together', 'Join a 3–5 person squad and log warm-up clips together.', 'clips', 20, weekStart, weekEnd, 1, 'clips-20']);
}

async function listChallengesForClient(db, clientId) {
  await ensureDefaultChallenges(db);
  const { weekStart, weekEnd } = getPeriodKeys(new Date(), 'Asia/Kolkata');
  const rows = await db.all('SELECT * FROM challenges WHERE deleted_at IS NULL ORDER BY starts_on DESC');

  const out = [];
  for (const ch of rows) {
    const member = clientId
      ? await db.get('SELECT * FROM challenge_members WHERE challenge_id = ? AND client_id = ?', [ch.id, clientId])
      : null;

    let progress = 0;
    if (clientId && member) {
      if (ch.metric === 'sessions') {
        const tz = (await db.get('SELECT timezone FROM users WHERE id = ?', [clientId]))?.timezone || 'Asia/Kolkata';
        const sess = await db.all("SELECT starts_at FROM sessions WHERE client_id = ? AND status = 'completed'", [clientId]);
        progress = sess.filter((s) => {
          const d = getUserLocalDate(tz, new Date(s.starts_at));
          return d >= ch.starts_on && d <= ch.ends_on;
        }).length;
      } else if (ch.metric === 'water') {
        progress = Number(
          (await db.get("SELECT COUNT(*) AS cnt FROM checklist_logs WHERE client_id = ? AND item_id = 'chk-water' AND log_date >= ? AND log_date <= ?", [clientId, ch.starts_on, ch.ends_on]))?.cnt || 0
        );
      } else if (ch.metric === 'clips') {
        if (ch.is_team && member.team_name) {
          const teamRows = await db.all(
            'SELECT client_id FROM challenge_members WHERE challenge_id = ? AND team_name = ?',
            [ch.id, member.team_name]
          );
          const teamMembers = teamRows.map((m) => m.client_id);
          if (teamMembers.length) {
            const ph = teamMembers.map(() => '?').join(',');
            progress = Number(
              (await db.get(
                `SELECT COUNT(*) AS cnt FROM daily_activity WHERE client_id IN (${ph}) AND had_clip = 1 AND activity_date >= ? AND activity_date <= ?`,
                [...teamMembers, ch.starts_on, ch.ends_on]
              ))?.cnt || 0
            );
          }
        } else {
          progress = Number(
            (await db.get('SELECT COUNT(*) AS cnt FROM daily_activity WHERE client_id = ? AND had_clip = 1 AND activity_date >= ? AND activity_date <= ?', [clientId, ch.starts_on, ch.ends_on]))?.cnt || 0
          );
        }
      }
      await db.run('UPDATE challenge_members SET progress_value = ? WHERE challenge_id = ? AND client_id = ?', [
        progress,
        ch.id,
        clientId,
      ]);
    }

    const totalParticipants = Number(
      (await db.get('SELECT COUNT(*) AS cnt FROM challenge_members WHERE challenge_id = ?', [ch.id]))?.cnt || 0
    );

    out.push({
      id: ch.id,
      title: ch.title,
      description: ch.description,
      metric: ch.metric,
      targetValue: Number(ch.target_value),
      startsOn: ch.starts_on || weekStart,
      endsOn: ch.ends_on || weekEnd,
      isTeam: Boolean(ch.is_team),
      badgeId: ch.badge_id,
      joined: Boolean(member),
      teamName: member?.team_name || null,
      progress,
      pct: Math.min(100, Math.round((progress / Math.max(1, ch.target_value)) * 100)),
      totalParticipants,
    });
  }
  return out;
}

async function joinChallenge(db, clientId, challengeId, teamName = null) {
  const ch = await db.get('SELECT * FROM challenges WHERE id = ? AND deleted_at IS NULL', [challengeId]);
  if (!ch) {
    const err = new Error('Challenge not found.');
    err.status = 404;
    throw err;
  }
  const cleanTeam = ch.is_team ? String(teamName || 'Squad Alpha').trim().slice(0, 32) : null;
  if (cleanTeam) {
    const teamCount = Number(
      (await db.get('SELECT COUNT(*) AS cnt FROM challenge_members WHERE challenge_id = ? AND team_name = ?', [challengeId, cleanTeam]))?.cnt || 0
    );
    if (teamCount >= 5) {
      const err = new Error('That squad is full (max 5 members).');
      err.status = 400;
      throw err;
    }
  }
  await db.run(
    `INSERT INTO challenge_members (challenge_id, client_id, team_name, progress_value)
     VALUES (?, ?, ?, 0)
     ON CONFLICT (challenge_id, client_id) DO NOTHING`,
    [challengeId, clientId, cleanTeam]
  );
  return listChallengesForClient(db, clientId);
}

async function leaveLeaderboard(db, clientId) {
  await db.transaction(async (tx) => {
    await tx.run('UPDATE client_profiles SET leaderboard_opt_in = 0 WHERE user_id = ?', [clientId]);
    await tx.run('DELETE FROM leaderboard_snapshots WHERE client_id = ?', [clientId]);
  });
}

module.exports = {
  leagueForLevel,
  recalculateLeaderboards,
  getLeaderboardView,
  getAdminLeaderboard,
  ensureDefaultChallenges,
  listChallengesForClient,
  joinChallenge,
  leaveLeaderboard,
};
