const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');
const { getPublicVapidKey, sendPushNotification } = require('../reminders/push');

const DEFAULT_WA_TEMPLATES = {
  first_contact_en:
    'Hi {name}, this is Diksha. You asked for a callback about training. Is now a good time to talk, or would you prefer a different time today?',
  first_contact_hi:
    'नमस्ते {name}, मैं दीक्षा बोल रही हूँ। आपने ट्रेनिंग के बारे में कॉलबैक के लिए रिक्वेस्ट की थी। क्या अभी बात करना ठीक रहेगा, या आज किसी और समय?',
  first_contact_mr:
    'नमस्कार {name}, मी दीक्षा बोलतेय. तुम्ही ट्रेनिंगबद्दल कॉलबॅकची विनंती केली होती. आत्ता बोलायला सोयीचे आहे का, की आज दुसऱ्या वेळी?',
  no_answer:
    'Hi {name}, Diksha here. I tried reaching you earlier about your training request. When is a good time for a quick call?',
  invite_join:
    'Hi {name}, it was great speaking with you. Here is the link to create your account and complete a quick 2-minute health check so we can plan your sessions: {site_url}/join',
};

function normalizeIndianPhone(raw) {
  const cleaned = String(raw || '').replace(/[\s\-()]/g, '');
  const m = cleaned.match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  if (!m) return null;
  const national = m[1];
  return {
    e164: `+91${national}`,
    digits: `91${national}`,
    national,
  };
}

function hashIp(ip) {
  const salt = process.env.DATA_ENCRYPTION_KEY || process.env.SESSION_SECRET || 'diksha-lead-ip-salt';
  return crypto.createHash('sha256').update(`${String(ip || 'unknown')}:${salt}`).digest('hex').slice(0, 32);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildLeadsCsv(leads) {
  const header = ['name', 'phone', 'status', 'notes', 'created', 'contacted_at'];
  const lines = [header.join(',')];
  for (const lead of leads || []) {
    lines.push(
      [
        escapeCsvCell(lead.name || ''),
        escapeCsvCell(lead.phone_normalized || lead.phone || ''),
        escapeCsvCell(lead.status || 'new'),
        escapeCsvCell(lead.notes || ''),
        escapeCsvCell(lead.created_at || ''),
        escapeCsvCell(lead.contacted_at || ''),
      ].join(',')
    );
  }
  return lines.join('\r\n');
}

function getSiteUrl() {
  return String(process.env.SITE_URL || process.env.APP_URL || 'https://diksha-fitness.vercel.app').replace(/\/+$/, '');
}

function formatLeadTimeIST(iso) {
  try {
    const dt = new Date(iso || Date.now());
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
  } catch {
    return String(iso || '');
  }
}

function renderTemplateText(tpl, { name = '', siteUrl = getSiteUrl() }) {
  return String(tpl || '')
    .replace(/\{name\}/g, String(name || ''))
    .replace(/\{site_url\}/g, String(siteUrl || ''));
}

async function getWaTemplates(db) {
  try {
    const row = await db.get('SELECT value FROM app_settings WHERE key = ?', ['wa_templates']);
    if (!row || !row.value) return { ...DEFAULT_WA_TEMPLATES };
    const parsed = JSON.parse(row.value);
    return {
      first_contact_en: parsed.first_contact_en || DEFAULT_WA_TEMPLATES.first_contact_en,
      first_contact_hi: parsed.first_contact_hi || DEFAULT_WA_TEMPLATES.first_contact_hi,
      first_contact_mr: parsed.first_contact_mr || DEFAULT_WA_TEMPLATES.first_contact_mr,
      no_answer: parsed.no_answer || DEFAULT_WA_TEMPLATES.no_answer,
      invite_join: parsed.invite_join || DEFAULT_WA_TEMPLATES.invite_join,
    };
  } catch {
    return { ...DEFAULT_WA_TEMPLATES };
  }
}

async function saveWaTemplates(db, patch) {
  const cur = await getWaTemplates(db);
  const next = {
    first_contact_en: String(patch.first_contact_en ?? cur.first_contact_en).trim() || DEFAULT_WA_TEMPLATES.first_contact_en,
    first_contact_hi: String(patch.first_contact_hi ?? cur.first_contact_hi).trim() || DEFAULT_WA_TEMPLATES.first_contact_hi,
    first_contact_mr: String(patch.first_contact_mr ?? cur.first_contact_mr).trim() || DEFAULT_WA_TEMPLATES.first_contact_mr,
    no_answer: String(patch.no_answer ?? cur.no_answer).trim() || DEFAULT_WA_TEMPLATES.no_answer,
    invite_join: String(patch.invite_join ?? cur.invite_join).trim() || DEFAULT_WA_TEMPLATES.invite_join,
  };
  const now = new Date().toISOString();
  const existing = await db.get('SELECT key FROM app_settings WHERE key = ?', ['wa_templates']);
  if (existing) {
    await db.run('UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?', [
      JSON.stringify(next),
      now,
      'wa_templates',
    ]);
  } else {
    await db.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)', [
      'wa_templates',
      JSON.stringify(next),
      now,
    ]);
  }
  return next;
}

function buildLeadEmailContent(lead, siteUrl = getSiteUrl(), waTemplate = DEFAULT_WA_TEMPLATES.first_contact_en) {
  const name = String(lead.name || '').trim();
  const phoneE164 = String(lead.phone_normalized || lead.phone || '').trim();
  const phoneDigits = phoneE164.replace(/[^\d]/g, '');
  const receivedLocal = formatLeadTimeIST(lead.created_at);
  const waText = renderTemplateText(waTemplate, { name, siteUrl });
  const waTextEncoded = encodeURIComponent(waText);
  const nameEscaped = escapeHtml(name);
  const phoneEscaped = escapeHtml(phoneE164);
  const safeSiteUrl = escapeHtml(siteUrl);

  const subject = `New callback request: ${name} (${phoneE164})`;

  const text = [
    'New callback request',
    '',
    `Name:  ${name}`,
    `Phone: ${phoneE164}`,
    `Time:  ${receivedLocal}  (Asia/Kolkata)`,
    '',
    `Call now:        tel:${phoneE164}`,
    `WhatsApp:        https://wa.me/${phoneDigits}?text=${waTextEncoded}`,
    `Open in admin:   ${siteUrl}/admin#leads`,
    '',
    'They agreed to be contacted by call or WhatsApp on this number.',
    'Tip: people reply best within the first hour.',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>New callback request</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;">
<tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #000000;">
    <tr><td style="background:#000000;color:#ffffff;padding:18px 24px;font-family:Georgia,'Times New Roman',serif;font-size:20px;">
      New callback request</td></tr>
    <tr><td style="padding:24px;font-family:Arial,Helvetica,sans-serif;color:#000000;">
      <p style="margin:0 0 4px;font-size:13px;color:#525252;">Name</p>
      <p style="margin:0 0 16px;font-size:22px;font-weight:bold;">${nameEscaped}</p>
      <p style="margin:0 0 4px;font-size:13px;color:#525252;">Phone</p>
      <p style="margin:0 0 16px;font-size:20px;">${phoneEscaped}</p>
      <p style="margin:0 0 24px;font-size:13px;color:#525252;">Received ${escapeHtml(receivedLocal)} (IST)</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="padding-bottom:12px;">
          <a href="tel:${escapeHtml(phoneE164)}" style="display:block;background:#000000;color:#ffffff;text-decoration:none;text-align:center;padding:16px;font-size:16px;font-weight:bold;">Call now</a>
        </td></tr>
        <tr><td style="padding-bottom:12px;">
          <a href="https://wa.me/${escapeHtml(phoneDigits)}?text=${escapeHtml(waTextEncoded)}" style="display:block;background:#ffffff;color:#000000;border:2px solid #000000;text-decoration:none;text-align:center;padding:14px;font-size:16px;font-weight:bold;">Reply on WhatsApp</a>
        </td></tr>
        <tr><td>
          <a href="${safeSiteUrl}/admin#leads" style="display:block;text-align:center;color:#000000;font-size:14px;text-decoration:underline;padding:8px;">Open in admin</a>
        </td></tr>
      </table>
      <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#525252;border-top:1px solid #e5e5e5;padding-top:12px;">
        This person agreed to be contacted by call or WhatsApp on this number. Replying within the first hour works best.</p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;

  return { subject, text, html, phoneE164, phoneDigits, waTextEncoded };
}

async function sendSmtpRaw({ host, port, user, pass, from, to, subject, text, html }) {
  const useTls = Number(port) === 465;
  const boundary = `----diksha_${crypto.randomBytes(8).toString('hex')}`;
  const rawMessage = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    html,
    '',
    `--${boundary}--`,
    '.',
  ].join('\r\n');

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('SMTP timeout')), 4500);
    const socket = useTls
      ? tls.connect({ host, port: Number(port) || 465 })
      : net.connect({ host, port: Number(port) || 587 });

    let step = 0;
    let buf = '';
    const sendLine = (line) => socket.write(`${line}\r\n`);
    const cleanup = (err) => {
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve({ ok: true });
    };

    socket.on('error', cleanup);
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (!buf.includes('\n')) return;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line || /^\d{3}-/.test(line)) continue;
        const code = Number(line.slice(0, 3));
        if (code >= 400) return cleanup(new Error(`SMTP ${line}`));
        if (step === 0 && code === 220) {
          step = 1;
          sendLine('EHLO diksha-fitness');
        } else if (step === 1 && code === 250) {
          step = 2;
          sendLine('AUTH LOGIN');
        } else if (step === 2 && code === 334) {
          step = 3;
          sendLine(Buffer.from(user).toString('base64'));
        } else if (step === 3 && code === 334) {
          step = 4;
          sendLine(Buffer.from(pass).toString('base64'));
        } else if (step === 4 && code === 235) {
          step = 5;
          const fromAddr = (from.match(/<([^>]+)>/) || [null, from])[1];
          sendLine(`MAIL FROM:<${fromAddr}>`);
        } else if (step === 5 && code === 250) {
          step = 6;
          sendLine(`RCPT TO:<${to}>`);
        } else if (step === 6 && (code === 250 || code === 251)) {
          step = 7;
          sendLine('DATA');
        } else if (step === 7 && code === 354) {
          step = 8;
          socket.write(`${rawMessage}\r\n`);
        } else if (step === 8 && code === 250) {
          step = 9;
          sendLine('QUIT');
          cleanup(null);
        }
      }
    });
  });
}

async function getNotificationConfigStatus(db) {
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim();
  const resendConfigured = Boolean(process.env.RESEND_API_KEY && adminEmail);
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && adminEmail);
  const emailConfigured = resendConfigured || smtpConfigured;

  let adminPushCount = 0;
  try {
    const row = await db.get(
      `SELECT COUNT(*) AS c
       FROM push_subscriptions ps
       JOIN users u ON u.id = ps.client_id
       WHERE u.role = 'admin'`
    );
    adminPushCount = Number(row?.c || 0);
  } catch {
    adminPushCount = 0;
  }

  const vapidConfigured = Boolean(getPublicVapidKey());
  const pushConfigured = vapidConfigured && adminPushCount > 0;
  return {
    emailConfigured,
    pushConfigured,
    anyConfigured: emailConfigured || pushConfigured,
    adminEmailSet: Boolean(adminEmail),
    adminPushCount,
  };
}

async function notifyTrainerOfLead(db, lead, options = {}) {
  const siteUrl = getSiteUrl();
  const templates = await getWaTemplates(db);
  const emailContent = buildLeadEmailContent(lead, siteUrl, templates.first_contact_en);
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim();
  const mailFrom = String(process.env.MAIL_FROM || process.env.EMAIL_FROM || 'Diksha Studio <onboarding@resend.dev>').trim();

  let emailSent = false;
  let pushSent = false;
  const errors = [];

  // 1. Email via injected handler, Resend, or SMTP
  try {
    if (typeof options.sendEmail === 'function') {
      const r = await options.sendEmail({
        to: adminEmail,
        from: mailFrom,
        subject: emailContent.subject,
        text: emailContent.text,
        html: emailContent.html,
        lead,
      });
      if (r?.ok) emailSent = true;
      else if (r?.error) errors.push(r.error);
    } else if (process.env.RESEND_API_KEY && adminEmail) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: mailFrom,
          to: [adminEmail],
          subject: emailContent.subject,
          text: emailContent.text,
          html: emailContent.html,
        }),
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        emailSent = true;
      } else {
        const errText = await res.text().catch(() => '');
        errors.push(`Resend (${res.status}): ${errText}`);
      }
    } else if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && adminEmail) {
      await sendSmtpRaw({
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT || '587',
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
        from: mailFrom,
        to: adminEmail,
        subject: emailContent.subject,
        text: emailContent.text,
        html: emailContent.html,
      });
      emailSent = true;
    }
  } catch (err) {
    errors.push(`Email error: ${err.message}`);
  }

  // 2. Web Push to admin's subscribed devices
  try {
    const subs = await db.all(
      `SELECT ps.*
       FROM push_subscriptions ps
       JOIN users u ON u.id = ps.client_id
       WHERE u.role = 'admin'`
    );
    const pushSender = options.sendPush || sendPushNotification;
    const payload = {
      title: 'New callback request',
      body: `${lead.name} · ${emailContent.phoneE164}`,
      url: '/admin#leads',
      callUrl: `tel:${emailContent.phoneE164}`,
      whatsappUrl: `https://wa.me/${emailContent.phoneDigits}?text=${emailContent.waTextEncoded}`,
      actions: [
        { action: 'call', title: 'Call' },
        { action: 'whatsapp', title: 'WhatsApp' },
      ],
      leadId: lead.id,
    };

    for (const sub of subs) {
      const res = await pushSender(sub, payload);
      if (res?.ok) {
        pushSent = true;
      } else {
        if (res?.gone) {
          await db.run('DELETE FROM push_subscriptions WHERE id = ?', [sub.id]).catch(() => {});
        }
        if (res?.error) errors.push(`Push error: ${res.error}`);
      }
    }
  } catch (err) {
    errors.push(`Push lookup error: ${err.message}`);
  }

  if (emailSent || pushSent) {
    const notifiedAt = new Date().toISOString();
    await db.run('UPDATE leads SET notified_at = ? WHERE id = ?', [notifiedAt, lead.id]);
    return { notified: true, emailSent, pushSent, errors };
  }

  if (errors.length) {
    console.error('[Lead Notification Failed]', lead.id, errors.join(' | '));
  }
  return { notified: false, emailSent: false, pushSent: false, errors };
}

async function retryPendingLeadNotifications(db, options = {}) {
  const pending = await db.all(
    `SELECT * FROM leads
     WHERE notified_at IS NULL AND status = 'new'
     ORDER BY created_at ASC
     LIMIT 10`
  );
  const results = [];
  for (const lead of pending) {
    const out = await notifyTrainerOfLead(db, lead, options);
    results.push({ leadId: lead.id, ...out });
  }
  return results;
}

async function verifyTurnstile(token, ip) {
  const secret = String(process.env.TURNSTILE_SECRET || '').trim();
  if (!secret) return { ok: true, skipped: true };
  if (!token) return { ok: false, error: 'Please complete the verification check.' };
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(4000),
    });
    const data = await res.json();
    return data?.success ? { ok: true } : { ok: false, error: 'Verification failed. Please try again.' };
  } catch {
    return { ok: false, error: 'Verification service unreachable. Please try again.' };
  }
}

module.exports = {
  DEFAULT_WA_TEMPLATES,
  normalizeIndianPhone,
  hashIp,
  escapeHtml,
  escapeCsvCell,
  buildLeadsCsv,
  getSiteUrl,
  formatLeadTimeIST,
  getWaTemplates,
  saveWaTemplates,
  buildLeadEmailContent,
  getNotificationConfigStatus,
  notifyTrainerOfLead,
  retryPendingLeadNotifications,
  verifyTurnstile,
};
