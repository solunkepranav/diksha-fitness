const nodemailer = require('nodemailer');

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getMailConfig() {
  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  const mailFrom = String(process.env.MAIL_FROM || process.env.EMAIL_FROM || '').trim();
  const smtpHost = String(process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(String(process.env.SMTP_PORT || '587').trim()) || 587;
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const effectiveFrom = mailFrom || (smtpHost && smtpUser ? `Diksha Studio <${smtpUser}>` : '');
  return {
    resendKey,
    mailFrom: effectiveFrom,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    hasResend: Boolean(resendKey && effectiveFrom),
    hasSmtp: Boolean(smtpHost && smtpUser && smtpPass && effectiveFrom),
  };
}

function isMailConfigured() {
  const cfg = getMailConfig();
  return cfg.hasResend || cfg.hasSmtp;
}

function createSmtpTransport(cfg) {
  return nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpPort === 465, // true for 465 SSL; false for 587 STARTTLS
    auth: {
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

async function sendTransactionalEmail({ to, subject, text, html, devUrl }, options = {}) {
  if (typeof options.sendEmail === 'function') {
    return options.sendEmail({ to, subject, text, html, devUrl });
  }

  const cfg = getMailConfig();
  if (!cfg.hasResend && !cfg.hasSmtp) {
    if (process.env.NODE_ENV !== 'production' && devUrl) {
      console.log(`[DEV MAIL] to=${to} subject="${subject}" url=${devUrl}`);
    }
    return { ok: false, reason: 'not_configured', error: 'Mail service is not configured' };
  }

  try {
    if (cfg.hasResend) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.mailFrom,
          to: [to],
          subject,
          text,
          html,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { ok: false, reason: 'provider_error', error: `Resend (${res.status}): ${errText}` };
      }
      const data = await res.json().catch(() => ({}));
      return { ok: true, messageId: data.id || '' };
    }

    const transporter = options.createTransport ? options.createTransport(cfg) : createSmtpTransport(cfg);
    const info = await transporter.sendMail({
      from: cfg.mailFrom,
      to,
      subject,
      text,
      html,
    });
    return { ok: true, messageId: info?.messageId || '' };
  } catch (err) {
    return { ok: false, reason: 'network_error', error: err.message };
  }
}

function buildActionEmailHtml({ heading, name, body, ctaLabel, ctaUrl, footer }) {
  const safeName = escapeHtml(name || 'there');
  const safeHeading = escapeHtml(heading);
  const safeBody = escapeHtml(body);
  const safeCta = escapeHtml(ctaLabel);
  const safeUrl = escapeHtml(ctaUrl);
  const safeFooter = escapeHtml(footer);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeHeading}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;">
<tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #000000;">
    <tr><td style="background:#000000;color:#ffffff;padding:18px 24px;font-family:Georgia,'Times New Roman',serif;font-size:20px;">
      Diksha Studio</td></tr>
    <tr><td style="padding:24px;font-family:Arial,Helvetica,sans-serif;color:#000000;">
      <h1 style="margin:0 0 12px;font-size:20px;">${safeHeading}</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#171717;">Hi ${safeName},</p>
      <p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:#171717;">${safeBody}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td>
          <a href="${safeUrl}" style="display:block;background:#000000;color:#ffffff;text-decoration:none;text-align:center;padding:15px;font-size:16px;font-weight:bold;">${safeCta}</a>
        </td></tr>
      </table>
      <p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:#525252;word-break:break-all;">Or open: ${safeUrl}</p>
      <p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#525252;">${safeFooter}</p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

async function sendVerificationEmail({ to, name, verifyUrl }, options = {}) {
  const subject = 'Verify your email for Diksha Studio';
  const text = [
    `Hi ${name || 'there'},`,
    '',
    'Please verify your email address for Diksha Studio by opening this link (valid for 72 hours):',
    verifyUrl,
    '',
    'If you did not create an account, you can ignore this email.',
  ].join('\n');
  const html = buildActionEmailHtml({
    heading: 'Verify your email',
    name,
    body: 'Please verify your email address to enable email session reminders, leaderboard participation, and password reset.',
    ctaLabel: 'Verify email',
    ctaUrl: verifyUrl,
    footer: 'This link expires in 72 hours and can only be used once.',
  });
  return sendTransactionalEmail({ to, subject, text, html, devUrl: verifyUrl }, options);
}

async function sendPasswordResetEmail({ to, name, resetUrl }, options = {}) {
  const subject = 'Reset your password for Diksha Studio';
  const text = [
    `Hi ${name || 'there'},`,
    '',
    'We received a request to reset your Diksha Studio password. Open this link within 1 hour:',
    resetUrl,
    '',
    'If you did not request a password reset, you can ignore this email.',
  ].join('\n');
  const html = buildActionEmailHtml({
    heading: 'Reset your password',
    name,
    body: 'Tap the button below to choose a new password for your Diksha Studio account.',
    ctaLabel: 'Reset password',
    ctaUrl: resetUrl,
    footer: 'This link expires in 1 hour and can only be used once.',
  });
  return sendTransactionalEmail({ to, subject, text, html, devUrl: resetUrl }, options);
}

async function sendSignupCodeEmail({ to, name, code }, options = {}) {
  const subject = `Your Diksha Studio verification code: ${code}`;
  const text = [
    `Hi ${name || 'there'},`,
    '',
    `Your verification code to create your Diksha Studio account is: ${code}`,
    '',
    'This code expires in 15 minutes. If you did not request this, you can ignore this email.',
  ].join('\n');
  const html = buildActionEmailHtml({
    heading: 'Confirm your email',
    name,
    body: `Enter this 6-digit code in the app to finish creating your Diksha Studio account: ${code}`,
    ctaLabel: code,
    ctaUrl: String(process.env.SITE_URL || 'https://diksha-fitness.vercel.app').replace(/\/+$/, '') + '/join',
    footer: 'This code expires in 15 minutes and can only be used once.',
  });
  return sendTransactionalEmail({ to, subject, text, html, devUrl: `code:${code}` }, options);
}

module.exports = {
  getMailConfig,
  isMailConfigured,
  createSmtpTransport,
  sendTransactionalEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendSignupCodeEmail,
};
