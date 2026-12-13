function buildPlainEmailHtml({ title, body, clipUrl, clipTitle }) {
  const safeTitle = String(title || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeBody = String(body || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeClipTitle = String(clipTitle || 'Warm-up Clip').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeUrl = String(clipUrl || '/app');

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f5f5f5;color:#000000;font-family:Arial,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #000000;padding:24px;">
    <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#525252;">DIKSHA STUDIO</div>
    <h1 style="font-size:20px;margin:12px 0 8px;color:#000000;">${safeTitle}</h1>
    <p style="font-size:15px;line-height:1.5;margin:0 0 18px;color:#171717;">${safeBody}</p>
    <a href="${safeUrl}" style="display:block;border:1px solid #000000;background:#000000;color:#ffffff;text-decoration:none;padding:14px 16px;font-size:14px;font-weight:bold;text-align:center;">
      Watch ${safeClipTitle}
    </a>
  </div>
</body>
</html>`;
}

function isEmailRemindersConfigured() {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || process.env.MAIL_FROM || '').trim();
  if (!apiKey) return { configured: false, reason: 'RESEND_API_KEY not set' };
  if (!from) return { configured: false, reason: 'EMAIL_FROM not set' };
  return { configured: true, reason: '' };
}

async function sendReminderEmail({ to, title, body, clipUrl, clipTitle }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.EMAIL_FROM || process.env.MAIL_FROM || '').trim();
  const html = buildPlainEmailHtml({ title, body, clipUrl, clipTitle });

  if (!apiKey || !from) {
    return {
      ok: false,
      reason: 'not_configured',
      error: !apiKey ? 'RESEND_API_KEY not configured' : 'EMAIL_FROM not configured',
    };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: title,
        text: `${title}\n\n${body}\n\nOpen: ${clipUrl}`,
        html,
      }),
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, reason: 'provider_error', error: `Resend failed (${res.status}): ${errText}` };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, simulated: false, messageId: data.id || '' };
  } catch (err) {
    return { ok: false, reason: 'network_error', error: err.message };
  }
}

module.exports = {
  buildPlainEmailHtml,
  isEmailRemindersConfigured,
  sendReminderEmail,
};
