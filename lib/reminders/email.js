const { sendTransactionalEmail, isMailConfigured } = require('../mail');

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
  if (!isMailConfigured()) {
    return { configured: false, reason: 'RESEND_API_KEY or SMTP_* not set' };
  }
  return { configured: true, reason: '' };
}

async function sendReminderEmail({ to, title, body, clipUrl, clipTitle }, options = {}) {
  if (!isMailConfigured() && typeof options.sendEmail !== 'function') {
    return {
      ok: false,
      reason: 'not_configured',
      error: 'Mail service (RESEND_API_KEY or SMTP_*) not configured',
    };
  }
  const html = buildPlainEmailHtml({ title, body, clipUrl, clipTitle });
  return sendTransactionalEmail(
    {
      to,
      subject: title,
      text: `${title}\n\n${body}\n\nOpen: ${clipUrl}`,
      html,
    },
    options
  );
}

module.exports = {
  buildPlainEmailHtml,
  isEmailRemindersConfigured,
  sendReminderEmail,
};
