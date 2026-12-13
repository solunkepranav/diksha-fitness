const crypto = require('node:crypto');

function buildWaMeLink(phoneNumber, message = '') {
  const digits = String(phoneNumber || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  const query = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${query}`;
}

function getWhatsAppConfig() {
  return {
    token: String(process.env.WHATSAPP_TOKEN || '').trim(),
    phoneNumberId: String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
    businessAccountId: String(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim(),
    verifyToken: String(process.env.WHATSAPP_VERIFY_TOKEN || '').trim(),
    appSecret: String(process.env.WHATSAPP_APP_SECRET || '').trim(),
    apiVersion: String(process.env.WHATSAPP_API_VERSION || 'v21.0').trim(),
  };
}

function isWhatsAppConfigured() {
  const cfg = getWhatsAppConfig();
  return Boolean(cfg.token && cfg.phoneNumberId);
}

function isWhatsAppRemindersEnabled() {
  return process.env.WHATSAPP_REMINDERS_ENABLED === '1' && isWhatsAppConfigured();
}

function normalizeToWhatsAppDigits(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `91${digits.slice(1)}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return '';
}

function buildTemplatePayload({ to, template, language = 'en', params = [], buttonUrlSuffix = '' }) {
  const components = [];
  if (Array.isArray(params) && params.length > 0) {
    components.push({
      type: 'body',
      parameters: params.map((p) => ({ type: 'text', text: String(p ?? '') })),
    });
  }
  if (buttonUrlSuffix) {
    components.push({
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [{ type: 'text', text: String(buttonUrlSuffix) }],
    });
  }
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: String(to),
    type: 'template',
    template: {
      name: String(template),
      language: { code: String(language || 'en') },
      ...(components.length ? { components } : {}),
    },
  };
}

function classifyMetaError(status, errObj = {}) {
  const code = Number(errObj.code || errObj.error_subcode || 0);
  if (code === 131026 || code === 131000) return { reason: 'invalid_number', retryable: false, code };
  if (code === 131021) return { reason: 'user_blocked', retryable: false, code };
  if (code === 132015 || code === 132000 || code === 132001) return { reason: 'template_paused', retryable: false, code };
  if (status === 429 || code === 130429 || code === 80007 || code === 4) {
    return { reason: 'rate_limited', retryable: true, code };
  }
  return { reason: 'provider_error', retryable: status >= 500, code };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function sendTemplate({ to, template, language = 'en', params = [], buttonUrlSuffix = '' }, options = {}) {
  const cfg = getWhatsAppConfig();
  if (!cfg.token || !cfg.phoneNumberId) {
    return { ok: false, reason: 'not_configured', error: 'WhatsApp Cloud API env vars not configured' };
  }

  const normalizedDigits = normalizeToWhatsAppDigits(to);
  if (!normalizedDigits) {
    return { ok: false, reason: 'invalid_number', code: 131026, error: 'Invalid recipient phone number' };
  }

  const fetchFn = options.fetch || fetch;
  const baseRetryMs = Number(options.retryDelayMs ?? 250);
  const url = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;
  const payload = buildTemplatePayload({
    to: normalizedDigits,
    template,
    language,
    params,
    buttonUrlSuffix,
  });

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        return {
          ok: true,
          messageId: data.messages?.[0]?.id || '',
          to: normalizedDigits,
          payload,
        };
      }
      const errObj = data?.error || {};
      const classified = classifyMetaError(res.status, errObj);
      console.error(
        `[WhatsApp Cloud API Error] template=${template} code=${classified.code} reason=${classified.reason} msg=${errObj.message || res.status}`
      );
      if (classified.retryable && attempt < maxAttempts) {
        await sleep(baseRetryMs * Math.pow(2, attempt - 1));
        continue;
      }
      return {
        ok: false,
        reason: classified.reason,
        code: classified.code,
        error: errObj.message || `Meta Graph API error (${res.status})`,
      };
    } catch (err) {
      if (attempt < maxAttempts) {
        await sleep(baseRetryMs * Math.pow(2, attempt - 1));
        continue;
      }
      return { ok: false, reason: 'network_error', error: err.message };
    }
  }
  return { ok: false, reason: 'provider_error', error: 'Max retry attempts reached' };
}

async function sendStopConfirmation({ to }, options = {}) {
  const cfg = getWhatsAppConfig();
  if (!cfg.token || !cfg.phoneNumberId) {
    return { ok: false, reason: 'not_configured' };
  }
  const normalizedDigits = normalizeToWhatsAppDigits(to);
  if (!normalizedDigits) return { ok: false, reason: 'invalid_number' };

  const fetchFn = options.fetch || fetch;
  const url = `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: normalizedDigits,
        type: 'text',
        text: {
          body: 'You have been unsubscribed from WhatsApp session reminders from Diksha Studio. You can re-enable them anytime in your app Settings.',
        },
      }),
      signal: AbortSignal.timeout(4000),
    });
    return { ok: res.ok };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function verifyWhatsAppSignature(rawBody, signatureHeader, secretOverride) {
  const secret = secretOverride !== undefined ? secretOverride : getWhatsAppConfig().appSecret;
  if (!secret) return true;
  if (!signatureHeader || typeof signatureHeader !== 'string' || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice(7).trim();
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8'))
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function getTokenSecret() {
  return String(process.env.DATA_ENCRYPTION_KEY || process.env.SESSION_SECRET || 'diksha-wa-today-token-secret');
}

function signTodayToken(clientId, sessionId) {
  const exp = Math.floor(Date.now() / 1000) + 48 * 3600;
  const payload = Buffer.from(JSON.stringify({ c: clientId, s: sessionId, e: exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getTokenSecret()).update(payload).digest('base64url').slice(0, 16);
  return `${payload}.${sig}`;
}

function verifyTodayToken(token) {
  const [payload, sig] = String(token || '').split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', getTokenSecret()).update(payload).digest('base64url').slice(0, 16);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (parsed.e && parsed.e < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

module.exports = {
  buildWaMeLink,
  getWhatsAppConfig,
  isWhatsAppConfigured,
  isWhatsAppRemindersEnabled,
  normalizeToWhatsAppDigits,
  buildTemplatePayload,
  sendTemplate,
  sendStopConfirmation,
  verifyWhatsAppSignature,
  signTodayToken,
  verifyTodayToken,
};
