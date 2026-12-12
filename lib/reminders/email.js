function buildPlainEmailHtml({ title, body, clipUrl, clipTitle }) {
  const safeTitle = String(title || '').replace(/</g, '&lt;');
  const safeBody = String(body || '').replace(/</g, '&lt;');
  const safeClipTitle = String(clipTitle || 'Warm-up Clip').replace(/</g, '&lt;');
  const safeUrl = String(clipUrl || '/today');

  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f5f5f5;color:#000000;font-family:Arial,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #000000;padding:24px;">
    <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#525252;">DIKSHA STUDIO</div>
    <h1 style="font-size:20px;margin:12px 0 8px;color:#000000;">${safeTitle}</h1>
    <p style="font-size:15px;line-height:1.5;margin:0 0 18px;color:#171717;">${safeBody}</p>
    <a href="${safeUrl}" style="display:block;border:1px solid #000000;background:#000000;color:#ffffff;text-decoration:none;padding:14px 16px;font-size:14px;font-weight:bold;text-align:center;">
      ▶ Watch ${safeClipTitle}
    </a>
  </div>
</body>
</html>`;
}

async function sendReminderEmail({ to, title, body, clipUrl, clipTitle }) {
  const apiKey = process.env.RESEND_API_KEY || '';
  const from = process.env.EMAIL_FROM || 'Diksha Studio <reminders@dikshafit.com>';
  const html = buildPlainEmailHtml({ title, body, clipUrl, clipTitle });

  if (!apiKey) {
    // Dev/test mode without Resend API key
    return { ok: true, simulated: true, html };
  }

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
      text: `${title}\n\n${body}\n\nOpen clip: ${clipUrl}`,
      html,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, error: `Resend failed (${res.status}): ${errText}` };
  }
  return { ok: true, simulated: false };
}

module.exports = {
  buildPlainEmailHtml,
  sendReminderEmail,
};
