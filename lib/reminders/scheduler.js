const { randomToken } = require('../crypto');
const { getUserLocalParts, formatLocalTime12, getUserLocalDate } = require('../time');
const { sendPushNotification } = require('./push');
const { sendReminderEmail } = require('./email');

function hhmmToMinutes(hhmm = '07:00') {
  const m = String(hhmm || '07:00').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 420;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isWithinQuietHours(localHHMM, quietStart = '22:00', quietEnd = '06:00') {
  const cur = hhmmToMinutes(localHHMM);
  const start = hhmmToMinutes(quietStart);
  const end = hhmmToMinutes(quietEnd);
  if (start === end) return false;
  if (start < end) {
    return cur >= start && cur < end;
  }
  // Overnight wraparound (e.g., 22:00 -> 06:00)
  return cur >= start || cur < end;
}

function buildReminderCopy(kind, { session = null, quote = null, timezone = 'Asia/Kolkata', streakDays = 0, preMinutes = 60 }) {
  const baseUrl = process.env.APP_URL || '';
  if (kind === 'session_morning' && session) {
    const timeStr = formatLocalTime12(session.starts_at, timezone);
    return {
      title: `Today ${timeStr} · ${session.title}`,
      body: `${session.duration_min || 45} min. Tap for your warm-up clip.`,
      url: `${baseUrl}/?view=client&tab=today`,
      clipTitle: session.title,
      actions: [
        { action: 'open_clip', title: 'Open clip' },
        { action: 'cant_make_it', title: "Can't make it" },
      ],
      sessionId: session.id,
    };
  }
  if (kind === 'session_pre' && session) {
    const preLabel = preMinutes === 120 ? '2 hours' : preMinutes === 30 ? '30 min' : '1 hour';
    return {
      title: `Session in ${preLabel}`,
      body: `${session.title} · ${session.location || 'Diksha Studio'}`,
      url: `${baseUrl}/?view=client&tab=today`,
      clipTitle: session.title,
      actions: [
        { action: 'open_clip', title: 'Open clip' },
        { action: 'cant_make_it', title: "Can't make it" },
      ],
      sessionId: session.id,
    };
  }
  if (kind === 'missed_followup' && session) {
    return {
      title: 'We missed you today',
      body: 'Reschedule with one tap.',
      url: `${baseUrl}/?view=client&reschedule=${encodeURIComponent(session.id)}`,
      clipTitle: session.title,
      actions: [{ action: 'cant_make_it', title: 'Reschedule' }],
      sessionId: session.id,
    };
  }
  if (kind === 'streak_save') {
    return {
      title: `Your ${streakDays}-day streak is waiting`,
      body: '2-minute warm-up clip?',
      url: `${baseUrl}/?view=client&tab=today`,
      clipTitle: '2-Minute Mobility Reset',
      actions: [{ action: 'open_clip', title: 'Open clip' }],
      sessionId: null,
    };
  }
  // rest_day
  const quoteText = quote?.text ? `${quote.text}` : 'Keep moving calmly today.';
  return {
    title: 'Rest-day move · 12 min',
    body: `${quoteText} Tap for today’s clip.`,
    url: `${baseUrl}/?view=client&tab=today`,
    clipTitle: 'Rest-Day Mobility Clip',
    actions: [{ action: 'open_clip', title: 'Open clip' }],
    sessionId: null,
  };
}

async function dispatchReminder(db, clientRow, prefs, kind, refId, payload, adapters = {}) {
  const pushSender = adapters.sendPush || sendPushNotification;
  const emailSender = adapters.sendEmail || sendReminderEmail;

  const alreadySent = await db.get(
    'SELECT id FROM reminder_log WHERE client_id = ? AND session_id = ? AND kind = ?',
    [clientRow.id, refId, kind]
  );
  if (alreadySent) return { skipped: 'deduped' };

  const insertLogSql = `INSERT INTO reminder_log (id, client_id, session_id, kind, channel, sent_at, title, body)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (client_id, session_id, kind, channel) DO NOTHING`;

  const nowIso = new Date().toISOString();
  const subs = prefs.push_enabled
    ? await db.all('SELECT * FROM push_subscriptions WHERE client_id = ?', [clientRow.id])
    : [];

  if (prefs.push_enabled && subs.length > 0) {
    let delivered = false;
    for (const sub of subs) {
      const res = await pushSender(sub, payload);
      if (res.ok) {
        delivered = true;
      } else if (res.gone) {
        await db.run('DELETE FROM push_subscriptions WHERE id = ?', [sub.id]);
      }
    }
    if (delivered) {
      await db.run(insertLogSql, [`remlog-${randomToken(6)}`, clientRow.id, refId, kind, 'push', nowIso, payload.title, payload.body]);
      return { sent: true, channel: 'push' };
    }
  }

  if (prefs.email_enabled) {
    const emailRes = await emailSender({
      to: clientRow.email,
      title: payload.title,
      body: payload.body,
      clipUrl: payload.url,
      clipTitle: payload.clipTitle,
    });
    if (emailRes.ok) {
      await db.run(insertLogSql, [`remlog-${randomToken(6)}`, clientRow.id, refId, kind, 'email', nowIso, payload.title, payload.body]);
      return { sent: true, channel: 'email' };
    }
  }

  return { skipped: 'no_channel' };
}

async function evaluateDueReminders(db, nowDate = new Date(), adapters = {}) {
  const clients = await db.all(
    `SELECT u.id, u.email, u.name, u.timezone,
            p.streak_current,
            rp.push_enabled, rp.email_enabled, rp.morning_time, rp.pre_session_min,
            rp.rest_day_nudge, rp.streak_nudge, rp.quiet_start, rp.quiet_end
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     JOIN reminder_preferences rp ON rp.client_id = u.id
     WHERE u.role = 'client'`
  );

  const quote = adapters.quote || { text: 'Consistency compounds quietly.' };
  const results = [];

  for (const client of clients) {
    const local = getUserLocalParts(client.timezone || 'Asia/Kolkata', nowDate);
    if (isWithinQuietHours(local.localHHMM, client.quiet_start, client.quiet_end)) {
      continue;
    }

    const rawSessions = await db.all(
      "SELECT * FROM sessions WHERE client_id = ? AND status NOT IN ('cancelled', 'rescheduled') ORDER BY starts_at ASC",
      [client.id]
    );
    const clientSessions = rawSessions.map((s) => ({
      ...s,
      localDate: getUserLocalDate(client.timezone || 'Asia/Kolkata', new Date(s.starts_at)),
    }));

    const todaySessions = clientSessions.filter((s) => s.localDate === local.localDate);
    const morningMin = hhmmToMinutes(client.morning_time || '07:00');
    const windowMin = Math.max(5, Number(adapters.windowMinutes || 10));
    const nowMs = nowDate.getTime();

    if (todaySessions.length > 0) {
      const s = todaySessions[0];
      const startMs = new Date(s.starts_at).getTime();
      const preMin = Number(client.pre_session_min || 60);

      // 1. Morning touch (idempotent for 5-minute cron cadence with catch-up window)
      if (s.status === 'scheduled' && local.minutesOfDay >= morningMin && local.minutesOfDay < morningMin + windowMin) {
        const copy = buildReminderCopy('session_morning', { session: s, timezone: client.timezone });
        const r = await dispatchReminder(db, client, client, 'session_morning', s.id, copy, adapters);
        results.push({ clientId: client.id, kind: 'session_morning', ...r });
      }

      // 2. Pre-session touch (e.g. 60 min before)
      const preTriggerMs = startMs - preMin * 60 * 1000;
      if (s.status === 'scheduled' && nowMs >= preTriggerMs && nowMs < preTriggerMs + windowMin * 60 * 1000) {
        const copy = buildReminderCopy('session_pre', { session: s, timezone: client.timezone, preMinutes: preMin });
        const r = await dispatchReminder(db, client, client, 'session_pre', s.id, copy, adapters);
        results.push({ clientId: client.id, kind: 'session_pre', ...r });
      }
    } else {
      // Non-session day: at most 1 rest-day touch if enabled
      if (client.rest_day_nudge && local.minutesOfDay >= morningMin && local.minutesOfDay < morningMin + windowMin) {
        const copy = buildReminderCopy('rest_day', { quote, timezone: client.timezone });
        const r = await dispatchReminder(db, client, client, 'rest_day', `rest:${local.localDate}`, copy, adapters);
        results.push({ clientId: client.id, kind: 'rest_day', ...r });
      }
    }

    // 3. Missed follow-up (2h..8h after start ONLY if still 'scheduled', handles cross-midnight IST)
    for (const s of clientSessions) {
      if (s.status !== 'scheduled') continue;
      const startMs = new Date(s.starts_at).getTime();
      const missedTriggerMs = startMs + 2 * 3600 * 1000;
      if (nowMs >= missedTriggerMs && nowMs < missedTriggerMs + 6 * 3600 * 1000) {
        const copy = buildReminderCopy('missed_followup', { session: s, timezone: client.timezone });
        const r = await dispatchReminder(db, client, client, 'missed_followup', s.id, copy, adapters);
        results.push({ clientId: client.id, kind: 'missed_followup', ...r });
      }
    }

    // Optional 8 pm streak-save nudge (off by default)
    if (client.streak_nudge && Number(client.streak_current) >= 3 && local.minutesOfDay >= 20 * 60 && local.minutesOfDay < 20 * 60 + windowMin) {
      const act = await db.get(
        'SELECT had_checklist, had_session FROM daily_activity WHERE client_id = ? AND activity_date = ?',
        [client.id, local.localDate]
      );
      const anythingDone = act && (act.had_checklist || act.had_session);
      if (!anythingDone) {
        const copy = buildReminderCopy('streak_save', { streakDays: client.streak_current });
        const r = await dispatchReminder(db, client, client, 'streak_save', `streak:${local.localDate}`, copy, adapters);
        results.push({ clientId: client.id, kind: 'streak_save', ...r });
      }
    }
  }

  return results;
}

async function sendReminderToClient(db, clientId, kind, adapters = {}) {
  const client = await db.get(
    `SELECT u.id, u.email, u.name, u.timezone, p.streak_current,
            rp.push_enabled, rp.email_enabled, rp.morning_time, rp.pre_session_min,
            rp.rest_day_nudge, rp.streak_nudge, rp.quiet_start, rp.quiet_end
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     JOIN reminder_preferences rp ON rp.client_id = u.id
     WHERE u.id = ? AND u.role = 'client'`,
    [clientId]
  );
  if (!client) return null;

  const localDate = getUserLocalDate(client.timezone || 'Asia/Kolkata');
  const nextSession = await db.get(
    "SELECT * FROM sessions WHERE client_id = ? AND status = 'scheduled' ORDER BY starts_at ASC LIMIT 1",
    [clientId]
  );

  const copy = buildReminderCopy(kind, {
    session: nextSession,
    quote: adapters.quote || { text: 'Show up calmly today.' },
    timezone: client.timezone,
    streakDays: client.streak_current,
    preMinutes: client.pre_session_min,
  });

  const refId = nextSession && ['session_morning', 'session_pre', 'missed_followup'].includes(kind)
    ? nextSession.id
    : `${kind}:${localDate}`;

  return dispatchReminder(db, client, client, kind, refId, copy, adapters);
}

module.exports = {
  hhmmToMinutes,
  isWithinQuietHours,
  buildReminderCopy,
  evaluateDueReminders,
  sendReminderToClient,
};
