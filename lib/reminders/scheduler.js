const { randomToken } = require('../crypto');
const { getUserLocalParts, formatLocalTime12, getUserLocalDate } = require('../time');
const { sendPushNotification } = require('./push');
const { sendReminderEmail, isEmailRemindersConfigured } = require('./email');
const {
  sendTemplate: sendWhatsAppTemplate,
  isWhatsAppConfigured,
  isWhatsAppRemindersEnabled,
  signTodayToken,
} = require('../channels/whatsapp');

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
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

function resolvePrimaryChannel(prefs = {}) {
  const ch = String(prefs.channel || '').trim();
  if (['whatsapp', 'push', 'email', 'none'].includes(ch)) return ch;
  if (prefs.push_enabled) return 'push';
  if (prefs.email_enabled) return 'email';
  return 'none';
}

function buildReminderCopy(kind, { session = null, quote = null, timezone = 'Asia/Kolkata', streakDays = 0, preMinutes = 60, clientName = 'there' }) {
  const baseUrl = String(process.env.SITE_URL || process.env.APP_URL || '').replace(/\/+$/, '');
  const firstName = String(clientName || 'there').trim().split(/\s+/)[0] || 'there';

  if (kind === 'session_morning' && session) {
    const timeStr = formatLocalTime12(session.starts_at, timezone);
    return {
      title: `Today ${timeStr} · ${session.title}`,
      body: `${session.duration_min || 45} min. Tap for your warm-up clip.`,
      url: `${baseUrl}/app`,
      clipTitle: session.title,
      actions: [
        { action: 'open_clip', title: 'Open clip' },
        { action: 'cant_make_it', title: "Can't make it" },
      ],
      sessionId: session.id,
      waTemplate: {
        template: 'session_reminder_v1',
        params: [firstName, session.title || 'Training', timeStr],
        withToken: true,
      },
    };
  }
  if (kind === 'session_pre' && session) {
    const preLabel = preMinutes === 120 ? '2 hours' : preMinutes === 30 ? '30 min' : '1 hour';
    return {
      title: `Session in ${preLabel}`,
      body: `${session.title} · ${session.location || 'Diksha Studio'}`,
      url: `${baseUrl}/app`,
      clipTitle: session.title,
      actions: [
        { action: 'open_clip', title: 'Open clip' },
        { action: 'cant_make_it', title: "Can't make it" },
      ],
      sessionId: session.id,
      waTemplate: {
        template: 'session_pre_v1',
        params: [firstName, session.title || 'Training', preLabel],
        withToken: false,
      },
    };
  }
  if (kind === 'missed_followup' && session) {
    return {
      title: 'We missed you today',
      body: 'Reschedule with one tap.',
      url: `${baseUrl}/app?reschedule=${encodeURIComponent(session.id)}`,
      clipTitle: session.title,
      actions: [{ action: 'cant_make_it', title: 'Reschedule' }],
      sessionId: session.id,
      waTemplate: {
        template: 'session_missed_v1',
        params: [firstName, session.title || 'Training'],
        withToken: false,
      },
    };
  }
  if (kind === 'streak_save') {
    return {
      title: `Your ${streakDays}-day streak is waiting`,
      body: '2-minute warm-up clip?',
      url: `${baseUrl}/app`,
      clipTitle: '2-Minute Mobility Reset',
      actions: [{ action: 'open_clip', title: 'Open clip' }],
      sessionId: null,
    };
  }
  const quoteText = quote?.text ? `${quote.text}` : 'Keep moving calmly today.';
  return {
    title: 'Rest-day move · 12 min',
    body: `${quoteText} Tap for today’s clip.`,
    url: `${baseUrl}/app`,
    clipTitle: 'Rest-Day Mobility Clip',
    actions: [{ action: 'open_clip', title: 'Open clip' }],
    sessionId: null,
  };
}

async function upsertReminderLog(db, { clientId, refId, kind, channel, sentAt, title, body, status, error, providerMessageId }) {
  const existing = await db.get(
    'SELECT id FROM reminder_log WHERE client_id = ? AND session_id = ? AND kind = ? AND channel = ?',
    [clientId, refId, kind, channel]
  );
  if (existing) {
    await db.run(
      `UPDATE reminder_log
       SET sent_at = ?, title = ?, body = ?, status = ?, error = ?, provider_message_id = ?
       WHERE id = ?`,
      [sentAt, title || '', body || '', status, error || '', providerMessageId || '', existing.id]
    );
    return existing.id;
  }
  const id = `remlog-${randomToken(6)}`;
  await db.run(
    `INSERT INTO reminder_log (id, client_id, session_id, kind, channel, sent_at, title, body, status, error, provider_message_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, clientId, refId, kind, channel, sentAt, title || '', body || '', status, error || '', providerMessageId || '']
  );
  return id;
}

async function attemptChannelDelivery(db, channel, clientRow, prefs, kind, refId, payload, adapters = {}) {
  const pushSender = adapters.sendPush || sendPushNotification;
  const emailSender = adapters.sendEmail || sendReminderEmail;
  const waSender = adapters.sendWhatsApp || sendWhatsAppTemplate;

  if (channel === 'none') {
    return { ok: false, skipped: true, attempted: false, reason: 'channel_none', error: 'Reminders turned off' };
  }

  if (channel === 'whatsapp') {
    if (!adapters.sendWhatsApp && process.env.WHATSAPP_REMINDERS_ENABLED !== '1') {
      return { ok: false, skipped: true, attempted: false, reason: 'whatsapp_disabled', error: 'WhatsApp reminders are disabled' };
    }
    if (kind === 'rest_day' || kind === 'streak_save') {
      return { ok: false, skipped: true, attempted: false, reason: 'whatsapp_utility_only', error: 'Rest-day and streak nudges are never sent on WhatsApp' };
    }
    if (!prefs.whatsapp_opt_in_at || prefs.whatsapp_opt_out_at) {
      return { ok: false, skipped: true, attempted: false, reason: 'no_opt_in', error: 'WhatsApp opt-in required' };
    }
    const targetNumber = prefs.whatsapp_number || clientRow.phone || '';
    if (!targetNumber) {
      return { ok: false, skipped: true, attempted: false, reason: 'no_phone', error: 'No WhatsApp number on file' };
    }
    if (!adapters.sendWhatsApp && !isWhatsAppConfigured()) {
      return { ok: false, skipped: false, attempted: false, reason: 'not_configured', error: 'WhatsApp Cloud API env vars not configured' };
    }
    const tpl = payload.waTemplate;
    if (!tpl) {
      return { ok: false, skipped: true, attempted: false, reason: 'no_template', error: 'No WhatsApp template for reminder kind' };
    }
    const suffix = tpl.withToken ? signTodayToken(clientRow.id, refId) : '';
    const res = await waSender({
      to: targetNumber,
      template: tpl.template,
      language: 'en',
      params: tpl.params,
      buttonUrlSuffix: suffix,
    });
    if (res?.ok) {
      return { ok: true, messageId: res.messageId || '' };
    }
    return {
      ok: false,
      skipped: false,
      attempted: res?.reason !== 'not_configured',
      reason: res?.reason || 'whatsapp_failed',
      error: res?.error || 'WhatsApp delivery failed',
    };
  }

  if (channel === 'push') {
    const subs = await db.all('SELECT * FROM push_subscriptions WHERE client_id = ?', [clientRow.id]);
    if (subs.length === 0) {
      return { ok: false, skipped: true, attempted: false, reason: 'no_subscription', error: 'No push subscription' };
    }
    let delivered = false;
    let lastErr = '';
    for (const sub of subs) {
      const res = await pushSender(sub, payload);
      if (res?.ok) {
        delivered = true;
      } else {
        lastErr = res?.error || 'Push failed';
        if (res?.gone) {
          await db.run('DELETE FROM push_subscriptions WHERE id = ?', [sub.id]);
        }
      }
    }
    if (delivered) return { ok: true, messageId: '' };
    return { ok: false, skipped: false, attempted: true, reason: 'push_failed', error: lastErr || 'Push delivery failed' };
  }

  if (channel === 'email') {
    if (clientRow.email_verified !== undefined && !clientRow.email_verified) {
      return {
        ok: false,
        skipped: true,
        attempted: false,
        reason: 'email_unverified',
        error: 'Verify your email before receiving email reminders',
      };
    }
    if (!adapters.sendEmail) {
      const cfg = isEmailRemindersConfigured();
      if (!cfg.configured) {
        return { ok: false, skipped: false, attempted: false, reason: 'not_configured', error: cfg.reason };
      }
    }
    const emailRes = await emailSender({
      to: clientRow.email,
      title: payload.title,
      body: payload.body,
      clipUrl: payload.url,
      clipTitle: payload.clipTitle,
    });
    if (emailRes?.ok) {
      return { ok: true, messageId: emailRes.messageId || '' };
    }
    return {
      ok: false,
      skipped: false,
      attempted: emailRes?.reason !== 'not_configured',
      reason: emailRes?.reason || 'email_failed',
      error: emailRes?.error || 'Email delivery failed',
    };
  }

  return { ok: false, skipped: true, attempted: false, reason: 'unknown_channel', error: 'Unknown channel' };
}

async function dispatchReminder(db, clientRow, prefs, kind, refId, payload, adapters = {}) {
  const alreadyDelivered = await db.get(
    "SELECT id FROM reminder_log WHERE client_id = ? AND session_id = ? AND kind = ? AND status IN ('sent', 'delivered', 'read')",
    [clientRow.id, refId, kind]
  );
  if (alreadyDelivered) return { skipped: 'deduped' };

  const primaryChannel = resolvePrimaryChannel(prefs);
  if (primaryChannel === 'none') {
    return { skipped: 'none_selected' };
  }

  const nowIso = new Date().toISOString();
  const primaryRes = await attemptChannelDelivery(db, primaryChannel, clientRow, prefs, kind, refId, payload, adapters);
  if (primaryRes.ok) {
    await upsertReminderLog(db, {
      clientId: clientRow.id,
      refId,
      kind,
      channel: primaryChannel,
      sentAt: nowIso,
      title: payload.title,
      body: payload.body,
      status: 'sent',
      error: '',
      providerMessageId: primaryRes.messageId || '',
    });
    return { sent: true, channel: primaryChannel };
  }

  // Record failed or skipped attempt (allows future retry; never logged as 'sent')
  const logStatus = primaryRes.reason === 'not_configured' || primaryRes.attempted ? 'failed' : 'skipped';
  await upsertReminderLog(db, {
    clientId: clientRow.id,
    refId,
    kind,
    channel: primaryChannel,
    sentAt: nowIso,
    title: payload.title,
    body: payload.body,
    status: logStatus,
    error: primaryRes.error || primaryRes.reason || '',
    providerMessageId: '',
  });

  // Fallback ONLY for morning session reminder AND ONLY after a confirmed delivery failure
  if (kind === 'session_morning' && primaryRes.attempted) {
    const candidates = ['push', 'email'].filter((c) => c !== primaryChannel);
    for (const fbChannel of candidates) {
      if (fbChannel === 'email' && !prefs.email_enabled && !adapters.sendEmail) continue;
      if (fbChannel === 'push' && !prefs.push_enabled) continue;
      const fbRes = await attemptChannelDelivery(db, fbChannel, clientRow, prefs, kind, refId, payload, adapters);
      if (fbRes.ok) {
        await upsertReminderLog(db, {
          clientId: clientRow.id,
          refId,
          kind,
          channel: fbChannel,
          sentAt: nowIso,
          title: payload.title,
          body: payload.body,
          status: 'sent',
          error: '',
          providerMessageId: fbRes.messageId || '',
        });
        return { sent: true, channel: fbChannel, fallbackFrom: primaryChannel };
      }
    }
  }

  return {
    sent: false,
    skipped: primaryRes.reason,
    error: primaryRes.error,
    channel: primaryChannel,
  };
}

async function evaluateDueReminders(db, nowDate = new Date(), adapters = {}) {
  const clients = await db.all(
    `SELECT u.id, u.email, u.name, u.timezone, u.email_verified,
            p.streak_current,
            rp.channel, rp.push_enabled, rp.email_enabled, rp.morning_time,
            rp.pre_session_enabled, rp.pre_session_min,
            rp.rest_day_nudge, rp.streak_nudge, rp.quiet_start, rp.quiet_end,
            rp.whatsapp_opt_in_at, rp.whatsapp_opt_out_at, rp.whatsapp_number
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     JOIN reminder_preferences rp ON rp.client_id = u.id
     WHERE u.role = 'client'`
  );

  const quote = adapters.quote || { text: 'Consistency compounds quietly.' };
  const results = [];

  for (const client of clients) {
    const channel = resolvePrimaryChannel(client);
    if (channel === 'none') continue;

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

      // 1. Morning touch
      if (s.status === 'scheduled' && local.minutesOfDay >= morningMin && local.minutesOfDay < morningMin + windowMin) {
        const copy = buildReminderCopy('session_morning', { session: s, timezone: client.timezone, clientName: client.name });
        const r = await dispatchReminder(db, client, client, 'session_morning', s.id, copy, adapters);
        results.push({ clientId: client.id, kind: 'session_morning', ...r });
      }

      // 2. Optional pre-session touch (OFF by default unless pre_session_enabled = 1)
      const preTriggerMs = startMs - preMin * 60 * 1000;
      if (client.pre_session_enabled && s.status === 'scheduled' && nowMs >= preTriggerMs && nowMs < preTriggerMs + windowMin * 60 * 1000) {
        const copy = buildReminderCopy('session_pre', { session: s, timezone: client.timezone, preMinutes: preMin, clientName: client.name });
        const r = await dispatchReminder(db, client, client, 'session_pre', s.id, copy, adapters);
        results.push({ clientId: client.id, kind: 'session_pre', ...r });
      }
    } else {
      // Non-session day: rest-day nudge (OFF by default, NEVER on WhatsApp)
      if (client.rest_day_nudge && channel !== 'whatsapp' && local.minutesOfDay >= morningMin && local.minutesOfDay < morningMin + windowMin) {
        const copy = buildReminderCopy('rest_day', { quote, timezone: client.timezone, clientName: client.name });
        const r = await dispatchReminder(db, client, client, 'rest_day', `rest:${local.localDate}`, copy, adapters);
        results.push({ clientId: client.id, kind: 'rest_day', ...r });
      }
    }

    // 3. Missed follow-up (2h..8h after start ONLY if still 'scheduled' and not dismissed)
    for (const s of clientSessions) {
      if (s.status !== 'scheduled' || s.missed_dismissed_at) continue;
      const startMs = new Date(s.starts_at).getTime();
      const missedTriggerMs = startMs + 2 * 3600 * 1000;
      if (nowMs >= missedTriggerMs && nowMs < missedTriggerMs + 6 * 3600 * 1000) {
        const copy = buildReminderCopy('missed_followup', { session: s, timezone: client.timezone, clientName: client.name });
        const r = await dispatchReminder(db, client, client, 'missed_followup', s.id, copy, adapters);
        results.push({ clientId: client.id, kind: 'missed_followup', ...r });
      }
    }

    // Optional 8 pm streak-save nudge (OFF by default, NEVER on WhatsApp)
    if (client.streak_nudge && channel !== 'whatsapp' && Number(client.streak_current) >= 3 && local.minutesOfDay >= 20 * 60 && local.minutesOfDay < 20 * 60 + windowMin) {
      const act = await db.get(
        'SELECT had_checklist, had_session FROM daily_activity WHERE client_id = ? AND activity_date = ?',
        [client.id, local.localDate]
      );
      const anythingDone = act && (act.had_checklist || act.had_session);
      if (!anythingDone) {
        const copy = buildReminderCopy('streak_save', { streakDays: client.streak_current, clientName: client.name });
        const r = await dispatchReminder(db, client, client, 'streak_save', `streak:${local.localDate}`, copy, adapters);
        results.push({ clientId: client.id, kind: 'streak_save', ...r });
      }
    }
  }

  return results;
}

async function sendReminderToClient(db, clientId, kind, adapters = {}) {
  const client = await db.get(
    `SELECT u.id, u.email, u.name, u.timezone, u.email_verified, p.streak_current,
            rp.channel, rp.push_enabled, rp.email_enabled, rp.morning_time,
            rp.pre_session_enabled, rp.pre_session_min,
            rp.rest_day_nudge, rp.streak_nudge, rp.quiet_start, rp.quiet_end,
            rp.whatsapp_opt_in_at, rp.whatsapp_opt_out_at, rp.whatsapp_number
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
    clientName: client.name,
  });

  const refId =
    nextSession && ['session_morning', 'session_pre', 'missed_followup'].includes(kind)
      ? nextSession.id
      : `${kind}:${localDate}`;

  return dispatchReminder(db, client, client, kind, refId, copy, adapters);
}

module.exports = {
  hhmmToMinutes,
  isWithinQuietHours,
  resolvePrimaryChannel,
  buildReminderCopy,
  dispatchReminder,
  evaluateDueReminders,
  sendReminderToClient,
};
