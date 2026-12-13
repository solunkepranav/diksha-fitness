const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');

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
  const smtpPort = String(process.env.SMTP_PORT || '587').trim();
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  return {
    resendKey,
    mailFrom,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    hasResend: Boolean(resendKey && mailFrom),
    hasSmtp: Boolean(smtpHost && smtpUser && smtpPass && mailFrom),
  };
}

function isMailConfigured() {
  const cfg = getMailConfig();
  return cfg.hasResend || cfg.hasSmtp;
}

async function sendSmtp({ host, port, user, pass, from, to, subject, text, html }) {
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
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { ok: false, reason: 'provider_error', error: `Resend (${res.status}): ${errText}` };
      }
      const data = await res.json().catch(() => ({}));
      return { ok: true, messageId: data.id || '' };
    }

    await sendSmtp({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
      from: cfg.mailFrom,
      to,
      subject,
      text,
      html,
    });
    return { ok: true };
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

module.exports = {
  isMailConfigured,
  sendTransactionalEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
};
