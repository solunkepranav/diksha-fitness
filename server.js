const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const { initDb } = require('./db');
const { verifyPassword, hashPassword, sha256, randomToken } = require('./lib/crypto');
const {
  signupSchema,
  quickSignupSchema,
  onboardingUpdateSchema,
  loginSchema,
  clientSelfUpdateSchema,
  measurementSchema,
  checklistToggleSchema,
  deleteAccountSchema,
  adminUpdateClientSchema,
  adminSessionPatchSchema,
  adminOneOffSessionSchema,
  adminClipSchema,
  leadSchema,
  adminLeadPatchSchema,
  adminLeadTemplatesSchema,
  reminderPrefsSchema,
  pushSubscribeSchema,
  rescheduleRequestSchema,
  clipWatchedSchema,
  checklistXpSchema,
  challengeCreateSchema,
} = require('./lib/validation');
const pushLib = require('./lib/reminders/push');
const getPublicVapidKey =
  pushLib.getPublicVapidKey || pushLib.default?.getPublicVapidKey || (() => process.env.VAPID_PUBLIC_KEY || '');
const { isEmailRemindersConfigured } = require('./lib/reminders/email');
const { buildSessionsIcs } = require('./lib/reminders/ics');
const { evaluateDueReminders, sendReminderToClient, dispatchReminder } = require('./lib/reminders/scheduler');
const {
  getWhatsAppConfig,
  isWhatsAppConfigured,
  isWhatsAppRemindersEnabled,
  normalizeToWhatsAppDigits,
  sendStopConfirmation,
  verifyWhatsAppSignature,
} = require('./lib/channels/whatsapp');
const {
  markClipWatched,
  closeWeeklyGoals,
  recalculateLeaderboards,
  getLeaderboardView,
  getAdminLeaderboard,
  listChallengesForClient,
  joinChallenge,
  leaveLeaderboard,
} = require('./lib/gamification');
const { buildClientWorkbookBuffer, buildClientsZipBuffer } = require('./lib/excel/exporter');
const {
  normalizeIndianPhone,
  hashIp,
  buildLeadsCsv,
  getSiteUrl,
  getWaTemplates,
  saveWaTemplates,
  getNotificationConfigStatus,
  notifyTrainerOfLead,
  retryPendingLeadNotifications,
  verifyTurnstile,
} = require('./lib/leads');
const {
  isMailConfigured,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendSignupCodeEmail,
} = require('./lib/mail');
const {
  writeAuditLog,
  createAuthSession,
  getAuthSession,
  deleteAuthSession,
  authenticateCredentials,
  createPasswordReset,
  consumePasswordReset,
  createEmailVerification,
  verifyEmailToken,
} = require('./db/repositories/usersRepo');
const {
  createClient,
  getClientFull,
  listAllClients,
  updateClientSelf,
  updateClientOnboarding,
  updateClientAdmin,
  deleteClientAccount,
  getPublicShowcase,
} = require('./db/repositories/clientsRepo');
const {
  markPastSessionsMissed,
  regenerateCheckinCode,
  clientCompleteSession,
  adminPatchSession,
  getPendingSessionsForAdmin,
  topUpUpcomingSessions,
  adminCreateOneOffSession,
  ensureDefaultClips,
} = require('./db/repositories/sessionsRepo');
const {
  toggleChecklistItem,
  addMeasurement,
  adminUpdateChecklistItemXp,
  createLead,
} = require('./db/repositories/trackingRepo');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const QUOTES_FILE = path.join(__dirname, 'data', 'quotes.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function loadQuotes() {
  try {
    const arr = JSON.parse(fs.readFileSync(QUOTES_FILE, 'utf8'));
    if (Array.isArray(arr) && arr.length > 0) return arr;
  } catch {
    // fallback
  }
  return [{ text: 'Discipline is choosing between what you want now and what you want most.', author: 'Daily Training Note' }];
}

function getDailyQuote() {
  const quotes = loadQuotes();
  const now = new Date();
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now - startOfYear) / 86400000);
  const quote = quotes[dayOfYear % quotes.length];
  return {
    date: now.toISOString().slice(0, 10),
    dayOfYear,
    totalQuotes: quotes.length,
    ...quote,
  };
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

function isSecureRequest(req) {
  return process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
}

function buildAuthCookies(req, rawToken, csrfToken, clear = false) {
  const secureAttr = isSecureRequest(req) ? '; Secure' : '';
  const maxAge = clear ? 0 : 30 * 86400;
  return [
    `diksha_session=${clear ? '' : encodeURIComponent(rawToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureAttr}`,
    `diksha_csrf=${clear ? '' : encodeURIComponent(csrfToken)}; Path=/; SameSite=Lax; Max-Age=${maxAge}${secureAttr}`,
  ];
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://cdn.jsdelivr.net",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self'",
      "img-src 'self' data: blob:",
      "frame-src https://www.youtube.com https://player.vimeo.com",
      "connect-src 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  };
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...securityHeaders(),
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function readRawBody(req) {
  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
    if (typeof req.body === 'string') return Promise.resolve(Buffer.from(req.body, 'utf8'));
    if (typeof req.body === 'object' && req.body !== null) return Promise.resolve(Buffer.from(JSON.stringify(req.body), 'utf8'));
    return Promise.resolve(Buffer.alloc(0));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 1024 * 1024) {
        const err = new Error('Payload too large');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  try {
    if (req.body !== undefined) {
      if (typeof req.body === 'string') {
        if (!req.body) return Promise.resolve({});
        return Promise.resolve(JSON.parse(req.body));
      }
      if (Buffer.isBuffer(req.body)) {
        const str = req.body.toString('utf8');
        return Promise.resolve(str ? JSON.parse(str) : {});
      }
      if (typeof req.body === 'object' && req.body !== null) {
        return Promise.resolve(req.body);
      }
      return Promise.resolve({});
    }
  } catch {
    const err = new Error('Invalid JSON payload');
    err.status = 400;
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON payload');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function parseWithSchema(schema, data) {
  const res = schema.safeParse(data);
  if (!res.success) {
    const first = res.error.issues[0];
    const msg = first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Validation failed';
    const err = new Error(msg);
    err.status = 400;
    throw err;
  }
  return res.data;
}

function stripAdminOnlyFields(client) {
  if (!client) return client;
  const { safetyFlags, ...safe } = client;
  return safe;
}

async function createApp(dbOptions = {}) {
  const { db, dialect, dataDir, dbPath, backupDatabase } = await initDb(dbOptions);

  async function checkScopedRateLimit(scope, bucketKey, maxPerHour) {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const row = await db.get(
      'SELECT COUNT(*) AS c FROM rate_limits WHERE scope = ? AND bucket_key = ? AND created_at >= ?',
      [scope, bucketKey, oneHourAgo]
    );
    if (Number(row?.c || 0) >= maxPerHour) return false;
    await db.run(
      'INSERT INTO rate_limits (id, scope, bucket_key, created_at) VALUES (?, ?, ?, ?)',
      [`rl-${randomToken(6)}`, scope, bucketKey, new Date().toISOString()]
    );
    return true;
  }

  async function runCronMaintenance(opts = {}) {
    const reminders = await evaluateDueReminders(db, new Date(), { quote: getDailyQuote(), windowMinutes: 10 });
    await retryPendingLeadNotifications(db, dbOptions.leadNotifyAdapters || {}).catch(() => []);
    await markPastSessionsMissed(db);
    await topUpUpcomingSessions(db, 8).catch(() => 0);
    let weeklyAwards = [];
    const utcNow = new Date();
    const isNightlyWindow = utcNow.getUTCHours() === 1 && utcNow.getUTCMinutes() < 15;
    if (opts.full || dialect === 'sqlite' || isNightlyWindow) {
      weeklyAwards = await closeWeeklyGoals(db);
      await recalculateLeaderboards(db);
      await backupDatabase();
    }
    return { ok: true, dialect, remindersCount: reminders.length, weeklyAwardsCount: weeklyAwards.length };
  }

  const rumStats = { samples: 0, lcpSum: 0, inpSum: 0, clsSum: 0 };

  async function handler(req, res) {
    const startNs = process.hrtime.bigint();
    const rawWriteHead = res.writeHead.bind(res);
    res.writeHead = (status, headers = {}) => {
      const durMs = (Number(process.hrtime.bigint() - startNs) / 1e6).toFixed(1);
      return rawWriteHead(status, {
        'Server-Timing': `app;dur=${durMs}`,
        ...headers,
      });
    };

    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    const ip = getClientIp(req);

    if (pathname.startsWith('/api/')) {
      try {
        const cookies = parseCookies(req);
        const rawSessionToken = cookies.diksha_session || '';
        const session = rawSessionToken ? await getAuthSession(db, rawSessionToken) : null;

        const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
        const csrfExempt = [
          '/api/auth/login',
          '/api/auth/signup',
          '/api/auth/signup-start',
          '/api/auth/signup-verify',
          '/api/auth/request-password-reset',
          '/api/auth/reset-password',
          '/api/auth/verify-email',
          '/api/leads',
          '/api/rum',
          '/api/webhooks/whatsapp',
        ].includes(pathname);

        if (session && isMutating && !csrfExempt) {
          const sentCsrf = req.headers['x-csrf-token'];
          if (!sentCsrf || sentCsrf !== session.csrfToken) {
            return sendJson(res, 403, { error: 'Invalid or missing CSRF token.' });
          }
        }

        if (req.method === 'GET' && pathname === '/api/health') {
          return sendJson(res, 200, { ok: true, dialect, today: new Date().toISOString().slice(0, 10) });
        }

        if (req.method === 'GET' && pathname === '/api/cron/reminders') {
          const expectedSecret = dbOptions.cronSecret !== undefined ? dbOptions.cronSecret : process.env.CRON_SECRET;
          if (expectedSecret) {
            if (req.headers.authorization !== `Bearer ${expectedSecret}`) {
              return sendJson(res, 401, { error: 'Unauthorized' });
            }
          } else if (process.env.NODE_ENV === 'production') {
            return sendJson(res, 401, { error: 'CRON_SECRET not configured' });
          }
          const summary = await runCronMaintenance({ full: urlObj.searchParams.get('full') === '1' });
          return sendJson(res, 200, summary);
        }

        if (req.method === 'GET' && pathname === '/api/quote') {
          return sendJson(res, 200, getDailyQuote());
        }

        if (req.method === 'GET' && pathname === '/api/public/showcase') {
          return sendJson(res, 200, {
            transformations: await getPublicShowcase(db),
            quote: getDailyQuote(),
            trainerWhatsapp: process.env.TRAINER_WHATSAPP || '',
            turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '',
            whatsappRemindersAvailable: isWhatsAppRemindersEnabled(),
          });
        }

        if (pathname === '/api/webhooks/whatsapp') {
          const waCfg = getWhatsAppConfig();
          if (req.method === 'GET') {
            const mode = urlObj.searchParams.get('hub.mode');
            const token = urlObj.searchParams.get('hub.verify_token');
            const challenge = urlObj.searchParams.get('hub.challenge') || '';
            if (mode === 'subscribe' && waCfg.verifyToken && token === waCfg.verifyToken) {
              res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeaders() });
              res.end(challenge);
              return;
            }
            return sendJson(res, 403, { error: 'Forbidden' });
          }

          if (req.method === 'POST') {
            const rawBuf = await readRawBody(req);
            const sigHeader = req.headers['x-hub-signature-256'];
            if (!verifyWhatsAppSignature(rawBuf, sigHeader, waCfg.appSecret)) {
              return sendJson(res, 403, { error: 'Invalid webhook signature' });
            }
            let payload = {};
            try {
              payload = rawBuf.length ? JSON.parse(rawBuf.toString('utf8')) : {};
            } catch {
              return sendJson(res, 400, { error: 'Invalid JSON' });
            }

            const entries = Array.isArray(payload.entry) ? payload.entry : [];
            for (const entry of entries) {
              const changes = Array.isArray(entry.changes) ? entry.changes : [];
              for (const change of changes) {
                const val = change.value || {};
                // 1. Delivery statuses
                for (const st of Array.isArray(val.statuses) ? val.statuses : []) {
                  const msgId = String(st.id || '').trim();
                  const statusVal = String(st.status || '').toLowerCase();
                  if (!msgId || !['sent', 'delivered', 'read', 'failed'].includes(statusVal)) continue;
                  const errText =
                    statusVal === 'failed'
                      ? (st.errors || []).map((e) => `${e.code || ''} ${e.title || e.message || ''}`.trim()).join('; ')
                      : '';
                  await db.run(
                    'UPDATE reminder_log SET status = ?, error = COALESCE(NULLIF(?, \'\'), error) WHERE provider_message_id = ?',
                    [statusVal, errText, msgId]
                  );
                }

                // 2. Incoming messages / Quick reply button taps / STOP
                for (const msg of Array.isArray(val.messages) ? val.messages : []) {
                  const fromDigits = normalizeToWhatsAppDigits(msg.from || '');
                  if (!fromDigits) continue;
                  const pref = await db.get(
                    `SELECT rp.client_id, rp.whatsapp_opt_out_at, rp.channel, u.name
                     FROM reminder_preferences rp
                     JOIN users u ON u.id = rp.client_id
                     WHERE rp.whatsapp_number = ? OR rp.whatsapp_number = ?`,
                    [`+${fromDigits}`, fromDigits]
                  );
                  if (!pref) continue;

                  const btnText = String(msg.button?.text || msg.interactive?.button_reply?.title || '').trim();
                  const bodyText = String(msg.text?.body || '').trim();
                  const replyNorm = (btnText || bodyText).toLowerCase();
                  const nowIso = new Date().toISOString();

                  if (replyNorm === 'stop' || replyNorm === 'unsubscribe') {
                    if (!pref.whatsapp_opt_out_at) {
                      await db.run(
                        `UPDATE reminder_preferences
                         SET whatsapp_opt_out_at = ?, channel = CASE WHEN channel = 'whatsapp' THEN 'none' ELSE channel END
                         WHERE client_id = ?`,
                        [nowIso, pref.client_id]
                      );
                      const stopSender = dbOptions.waStopSender || sendStopConfirmation;
                      await stopSender({ to: fromDigits }).catch(() => {});
                    }
                    continue;
                  }

                  const nextSess = await db.get(
                    "SELECT * FROM sessions WHERE client_id = ? AND status = 'scheduled' ORDER BY starts_at ASC LIMIT 1",
                    [pref.client_id]
                  );
                  if (!nextSess) continue;

                  if (replyNorm.includes("i'll be there") || replyNorm.includes('be there')) {
                    await db.run('UPDATE sessions SET confirmed_at = ? WHERE id = ?', [nowIso, nextSess.id]);
                  } else if (replyNorm.includes('reschedule')) {
                    if (!nextSess.reschedule_requested_at) {
                      await db.run(
                        'UPDATE sessions SET reschedule_requested_at = ?, reschedule_note = ? WHERE id = ?',
                        [nowIso, 'Requested via WhatsApp quick reply', nextSess.id]
                      );
                      await writeAuditLog(db, {
                        actorId: pref.client_id,
                        actorRole: 'client',
                        action: 'WHATSAPP_RESCHEDULE_REQUEST',
                        targetClientId: pref.client_id,
                        meta: { sessionId: nextSess.id, from: fromDigits },
                        ip,
                      });
                    }
                  } else if (replyNorm === 'not now') {
                    await db.run('UPDATE sessions SET missed_dismissed_at = ? WHERE id = ?', [nowIso, nextSess.id]);
                  }
                }
              }
            }

            return sendJson(res, 200, { ok: true });
          }
        }

        if (req.method === 'POST' && pathname === '/api/leads') {
          const rawBody = await readBody(req);
          const data = parseWithSchema(leadSchema, rawBody);

          // Honeypot: silently accept-and-discard bots without saving or notifying
          if (String(data.website || '').trim() || String(data.company || '').trim()) {
            return sendJson(res, 200, { ok: true, message: 'Thanks, Diksha will contact you soon.' });
          }

          const norm = normalizeIndianPhone(data.phone);
          if (!norm) {
            return sendJson(res, 400, {
              error: 'Please enter a valid 10-digit Indian mobile number (e.g. +91 98765 43210).',
            });
          }

          const ts = await verifyTurnstile(data.turnstileToken, ip);
          if (!ts.ok) {
            return sendJson(res, 400, { error: ts.error });
          }

          const ipHash = hashIp(ip);
          const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
          const ipCountRow = await db.get(
            'SELECT COUNT(*) AS c FROM leads WHERE ip_hash = ? AND created_at >= ?',
            [ipHash, oneHourAgo]
          );
          if (Number(ipCountRow?.c || 0) >= 5) {
            return sendJson(res, 429, {
              error: 'Too many callback requests from this connection. Please try again in an hour.',
            });
          }

          const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
          const dup = await db.get(
            'SELECT id FROM leads WHERE phone_normalized = ? AND created_at >= ? LIMIT 1',
            [norm.e164, oneDayAgo]
          );
          if (dup) {
            return sendJson(res, 200, {
              ok: true,
              deduplicated: true,
              message: 'Thanks, Diksha will contact you soon.',
            });
          }

          const lead = await createLead(db, {
            name: data.name,
            phone: norm.e164,
            phoneNormalized: norm.e164,
            goal: data.goal,
            source: 'callback_form',
            consentAt: new Date().toISOString(),
            ipHash,
          });

          await notifyTrainerOfLead(db, lead, dbOptions.leadNotifyAdapters || {}).catch((err) => {
            console.error('[Lead Notification Error]', err.message);
          });

          return sendJson(res, 201, {
            ok: true,
            id: lead.id,
            message: 'Thanks, Diksha will contact you soon.',
          });
        }

        if (req.method === 'POST' && pathname === '/api/rum') {
          const body = await readBody(req).catch(() => ({}));
          if (body && typeof body === 'object') {
            rumStats.samples += 1;
            if (Number.isFinite(Number(body.lcp))) rumStats.lcpSum += Number(body.lcp);
            if (Number.isFinite(Number(body.inp))) rumStats.inpSum += Number(body.inp);
            if (Number.isFinite(Number(body.cls))) rumStats.clsSum += Number(body.cls);
          }
          res.writeHead(204, { 'Cache-Control': 'no-store', ...securityHeaders() });
          res.end();
          return;
        }

        if (req.method === 'POST' && pathname === '/api/auth/login') {
          const body = parseWithSchema(loginSchema, await readBody(req));
          const authRes = await authenticateCredentials(db, body.email, body.password, ip);
          if (!authRes.ok) {
            return sendJson(res, authRes.status, { error: authRes.error });
          }
          const { rawToken, csrfToken } = await createAuthSession(db, authRes.user.id);
          const userPayload =
            authRes.user.role === 'admin'
              ? { id: authRes.user.id, role: 'admin', name: authRes.user.name, email: authRes.user.email }
              : stripAdminOnlyFields(await getClientFull(db, authRes.user.id));

          if (authRes.user.role === 'admin') {
            await retryPendingLeadNotifications(db, dbOptions.leadNotifyAdapters || {}).catch(() => {});
          }

          return sendJson(
            res,
            200,
            { role: authRes.user.role, user: userPayload, csrfToken },
            { 'Set-Cookie': buildAuthCookies(req, rawToken, csrfToken) }
          );
        }

        if (req.method === 'POST' && pathname === '/api/auth/signup-start') {
          const rawBody = await readBody(req);
          const body = parseWithSchema(quickSignupSchema, { ...rawBody, quickSignup: true });
          const normEmail = String(body.email || '').trim().toLowerCase();

          const existingUser = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [normEmail]);
          if (existingUser) {
            return sendJson(res, 409, { error: 'An account with this email already exists. Please sign in.' });
          }

          const ipAllowed = await checkScopedRateLimit('signup_otp_ip', hashIp(ip), 5);
          const emailAllowed = await checkScopedRateLimit('signup_otp_email', normEmail, 5);
          if (!ipAllowed || !emailAllowed) {
            return sendJson(res, 429, { error: 'Too many verification code requests. Please try again in an hour.' });
          }

          const code = String(Math.floor(100000 + Math.random() * 900000));
          const pendingId = `pend-${randomToken(8)}`;
          const now = new Date();
          const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();

          await db.run('DELETE FROM pending_signups WHERE LOWER(email) = LOWER(?)', [normEmail]);
          await db.run(
            `INSERT INTO pending_signups (id, email, name, password_hash, timezone, code_hash, attempts, expires_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
            [
              pendingId,
              normEmail,
              String(body.name || '').trim(),
              hashPassword(body.password),
              body.timezone || 'Asia/Kolkata',
              sha256(code),
              expiresAt,
              now.toISOString(),
            ]
          );

          const mailRes = await sendSignupCodeEmail(
            { to: normEmail, name: body.name, code },
            dbOptions.mailAdapters || {}
          );
          if (isMailConfigured() && !mailRes?.ok && !dbOptions.mailAdapters?.sendEmail) {
            console.error('[Signup OTP Mail Error]', mailRes?.error);
            return sendJson(res, 502, { error: 'Could not send verification email. Please check your email address and try again.' });
          }

          return sendJson(res, 200, {
            ok: true,
            pendingId,
            email: normEmail,
            expiresInMin: 15,
            message: `We sent a 6-digit verification code to ${normEmail}.`,
          });
        }

        if (req.method === 'POST' && pathname === '/api/auth/signup-verify') {
          const { pendingId, email, code } = await readBody(req);
          const normEmail = String(email || '').trim().toLowerCase();
          const cleanCode = String(code || '').replace(/\s+/g, '');
          if (!pendingId || !normEmail || !/^\d{6}$/.test(cleanCode)) {
            return sendJson(res, 400, { error: 'Please enter the 6-digit verification code.' });
          }

          const pending = await db.get(
            'SELECT * FROM pending_signups WHERE id = ? AND LOWER(email) = LOWER(?)',
            [String(pendingId), normEmail]
          );
          if (!pending) {
            return sendJson(res, 400, { error: 'Verification session not found. Please start sign-up again.' });
          }
          if (new Date(pending.expires_at).getTime() <= Date.now()) {
            await db.run('DELETE FROM pending_signups WHERE id = ?', [pending.id]);
            return sendJson(res, 400, { error: 'Verification code expired. Please request a new code.' });
          }
          if (Number(pending.attempts || 0) >= 5) {
            return sendJson(res, 429, { error: 'Too many incorrect attempts. Please request a new verification code.' });
          }
          if (sha256(cleanCode) !== pending.code_hash) {
            await db.run('UPDATE pending_signups SET attempts = attempts + 1 WHERE id = ?', [pending.id]);
            return sendJson(res, 400, { error: 'Incorrect verification code.' });
          }

          const conflict = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [normEmail]);
          if (conflict) {
            await db.run('DELETE FROM pending_signups WHERE id = ?', [pending.id]);
            return sendJson(res, 409, { error: 'An account with this email already exists. Please sign in.' });
          }

          const client = stripAdminOnlyFields(
            await createClient(
              db,
              {
                quickSignup: true,
                name: pending.name,
                email: pending.email,
                password: 'placeholder-ignored',
                timezone: pending.timezone,
              },
              {
                preHashedPassword: pending.password_hash,
                emailVerified: true,
              }
            )
          );
          await db.run('DELETE FROM pending_signups WHERE id = ?', [pending.id]);
          const { rawToken, csrfToken } = await createAuthSession(db, client.id);
          return sendJson(
            res,
            201,
            { role: 'client', user: client, csrfToken },
            { 'Set-Cookie': buildAuthCookies(req, rawToken, csrfToken) }
          );
        }

        if (req.method === 'POST' && pathname === '/api/auth/signup') {
          const rawBody = await readBody(req);
          const schema = rawBody && rawBody.quickSignup ? quickSignupSchema : signupSchema;
          const body = parseWithSchema(schema, rawBody);
          const client = stripAdminOnlyFields(await createClient(db, body));
          const { rawToken, csrfToken } = await createAuthSession(db, client.id);
          const rawVerifyToken = await createEmailVerification(db, client.id);
          const verifyUrl = `${getSiteUrl()}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
          await sendVerificationEmail(
            { to: client.email, name: client.medical?.name || '', verifyUrl },
            dbOptions.mailAdapters || {}
          ).catch(() => {});
          return sendJson(
            res,
            201,
            { role: 'client', user: client, csrfToken },
            { 'Set-Cookie': buildAuthCookies(req, rawToken, csrfToken) }
          );
        }

        if (req.method === 'POST' && pathname === '/api/auth/resend-verification') {
          if (!session) return sendJson(res, 401, { error: 'Unauthorized' });
          const userRow = await db.get('SELECT id, email, name, email_verified FROM users WHERE id = ?', [session.userId]);
          if (!userRow) return sendJson(res, 404, { error: 'User not found' });
          if (userRow.email_verified) return sendJson(res, 200, { ok: true, alreadyVerified: true });
          const allowed = await checkScopedRateLimit('resend_verify', userRow.id, 3);
          if (!allowed) {
            return sendJson(res, 429, { error: 'Too many verification emails requested. Please try again in an hour.' });
          }
          const rawVerifyToken = await createEmailVerification(db, userRow.id);
          const verifyUrl = `${getSiteUrl()}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
          const mailRes = await sendVerificationEmail(
            { to: userRow.email, name: userRow.name, verifyUrl },
            dbOptions.mailAdapters || {}
          );
          return sendJson(res, 200, { ok: true, sent: Boolean(mailRes?.ok) });
        }

        if (req.method === 'POST' && pathname === '/api/auth/logout') {
          if (rawSessionToken) await deleteAuthSession(db, rawSessionToken);
          return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildAuthCookies(req, '', '', true) });
        }

        if (req.method === 'POST' && pathname === '/api/auth/request-password-reset') {
          const { email } = await readBody(req);
          const normEmail = String(email || '').trim().toLowerCase();
          const ipAllowed = await checkScopedRateLimit('pw_reset_ip', hashIp(ip), 5);
          const emailAllowed = normEmail ? await checkScopedRateLimit('pw_reset_email', normEmail, 5) : true;
          if (!ipAllowed || !emailAllowed) {
            return sendJson(res, 429, { error: 'Too many password reset requests. Please try again in an hour.' });
          }
          const user = normEmail
            ? await db.get('SELECT id, name, email, email_verified FROM users WHERE LOWER(email) = LOWER(?)', [normEmail])
            : null;
          if (user && user.email_verified) {
            const rawResetToken = await createPasswordReset(db, user.id, 1);
            const resetUrl = `${getSiteUrl()}/reset-password?token=${encodeURIComponent(rawResetToken)}`;
            await sendPasswordResetEmail(
              { to: user.email, name: user.name, resetUrl },
              dbOptions.mailAdapters || {}
            ).catch(() => {});
          }
          // Always return 200 to prevent account enumeration
          return sendJson(res, 200, { ok: true, message: 'If that email exists, we sent a link.' });
        }

        if (req.method === 'POST' && pathname === '/api/auth/reset-password') {
          const { token, newPassword } = await readBody(req);
          if (!token || String(newPassword || '').length < 10 || String(newPassword || '').length > 128) {
            return sendJson(res, 400, { error: 'Valid reset token and password (10–128 chars) required.' });
          }
          const result = await consumePasswordReset(db, token, String(newPassword));
          if (!result.ok) return sendJson(res, 400, { error: result.error });
          return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildAuthCookies(req, '', '', true) });
        }

        if (req.method === 'POST' && pathname === '/api/auth/verify-email') {
          const { token } = await readBody(req);
          const result = await verifyEmailToken(db, String(token || ''));
          if (!result.ok) return sendJson(res, 400, { error: result.error });
          return sendJson(res, 200, { ok: true });
        }

        if (req.method === 'GET' && pathname === '/api/me') {
          if (!session) return sendJson(res, 401, { error: 'Unauthorized' });
          if (session.role === 'admin') {
            return sendJson(res, 200, {
              role: 'admin',
              csrfToken: session.csrfToken,
              user: { id: session.userId, role: 'admin', name: session.name, email: session.email },
            });
          }
          const client = stripAdminOnlyFields(await getClientFull(db, session.userId));
          if (!client) return sendJson(res, 404, { error: 'Client not found' });
          return sendJson(res, 200, { role: 'client', csrfToken: session.csrfToken, user: client, quote: getDailyQuote() });
        }

        // Dev-only reminder trigger (disabled in production)
        if (pathname === '/api/dev/trigger-reminder') {
          if (process.env.NODE_ENV === 'production') {
            return sendJson(res, 404, { error: 'Not found' });
          }
          const qUser = urlObj.searchParams.get('user');
          const qKind = urlObj.searchParams.get('kind') || 'session_morning';
          const body = req.method === 'POST' ? await readBody(req) : {};
          const targetId = body.userId || qUser;
          const kind = body.kind || qKind;
          if (!targetId) return sendJson(res, 400, { error: 'user / userId is required' });
          const out = await sendReminderToClient(db, targetId, kind, { quote: getDailyQuote() });
          if (!out) return sendJson(res, 404, { error: 'Client not found' });
          return sendJson(res, 200, out);
        }

        // Web Push subscription endpoints
        if (req.method === 'GET' && pathname === '/api/push/vapid-public-key') {
          if (!session) return sendJson(res, 401, { error: 'Unauthorized' });
          return sendJson(res, 200, { publicKey: getPublicVapidKey() });
        }

        if (req.method === 'POST' && pathname === '/api/push/subscribe') {
          if (!session) return sendJson(res, 401, { error: 'Unauthorized' });
          const sub = parseWithSchema(pushSubscribeSchema, await readBody(req));
          await db.run(
            `INSERT INTO push_subscriptions (id, client_id, endpoint, p256dh, auth, created_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(endpoint) DO UPDATE SET client_id = excluded.client_id, p256dh = excluded.p256dh, auth = excluded.auth`,
            [`psub-${randomToken(6)}`, session.userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, new Date().toISOString()]
          );
          if (session.role === 'client') {
            await db.run('UPDATE reminder_preferences SET push_enabled = 1 WHERE client_id = ?', [session.userId]);
          }
          return sendJson(res, 201, { subscribed: true });
        }

        if (req.method === 'POST' && pathname === '/api/push/unsubscribe') {
          if (!session) return sendJson(res, 401, { error: 'Unauthorized' });
          const { endpoint } = await readBody(req);
          if (endpoint) {
            await db.run('DELETE FROM push_subscriptions WHERE client_id = ? AND endpoint = ?', [session.userId, endpoint]);
          } else {
            await db.run('DELETE FROM push_subscriptions WHERE client_id = ?', [session.userId]);
          }
          return sendJson(res, 200, { subscribed: false });
        }

        // Admin-only routes
        if (pathname.startsWith('/api/admin/')) {
          if (!session || session.role !== 'admin') {
            return sendJson(res, 403, { error: 'Admin access required' });
          }

          if (req.method === 'GET' && pathname === '/api/admin/clients') {
            const clients = await listAllClients(db);
            await writeAuditLog(db, { actorId: session.userId, actorRole: 'admin', action: 'ADMIN_LIST_CLIENTS', ip });
            return sendJson(res, 200, { clients });
          }

          if (req.method === 'GET' && pathname === '/api/admin/leads') {
            const leads = await db.all('SELECT * FROM leads ORDER BY created_at DESC LIMIT 500');
            const newCount = leads.filter((l) => (l.status || 'new') === 'new').length;
            const templates = await getWaTemplates(db);
            const notificationStatus = await getNotificationConfigStatus(db);
            await writeAuditLog(db, { actorId: session.userId, actorRole: 'admin', action: 'ADMIN_VIEW_LEADS', ip });
            return sendJson(res, 200, {
              leads,
              newCount,
              templates,
              notificationStatus,
              siteUrl: getSiteUrl(),
            });
          }

          if (req.method === 'GET' && pathname === '/api/admin/leads.csv') {
            const leads = await db.all('SELECT * FROM leads ORDER BY created_at DESC LIMIT 5000');
            const csv = buildLeadsCsv(leads);
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_EXPORT_LEADS_CSV',
              meta: { count: leads.length },
              ip,
            });
            const todayStr = new Date().toISOString().slice(0, 10);
            res.writeHead(200, {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': `attachment; filename="diksha-leads-${todayStr}.csv"`,
              'Cache-Control': 'no-store',
              ...securityHeaders(),
            });
            res.end(csv);
            return;
          }

          if (req.method === 'PUT' && pathname === '/api/admin/lead-templates') {
            const patch = parseWithSchema(adminLeadTemplatesSchema, await readBody(req));
            const templates = await saveWaTemplates(db, patch);
            return sendJson(res, 200, { templates });
          }

          const adminLeadMatch = pathname.match(/^\/api\/admin\/leads\/([^/]+)$/);
          if (adminLeadMatch && req.method === 'PATCH') {
            const leadId = decodeURIComponent(adminLeadMatch[1]);
            const existing = await db.get('SELECT * FROM leads WHERE id = ?', [leadId]);
            if (!existing) return sendJson(res, 404, { error: 'Lead not found' });
            const patch = parseWithSchema(adminLeadPatchSchema, await readBody(req));
            const now = new Date().toISOString();
            let nextStatus = patch.status || existing.status || 'new';
            let nextContactedAt = existing.contacted_at || null;
            if (patch.autoContacted) {
              if ((existing.status || 'new') === 'new') {
                nextStatus = 'contacted';
              }
              if (!nextContactedAt) {
                nextContactedAt = now;
              }
            } else if (patch.contacted === true && !nextContactedAt) {
              nextContactedAt = now;
            }
            const nextNotes = patch.notes !== undefined ? patch.notes : (existing.notes || '');
            await db.run(
              'UPDATE leads SET status = ?, notes = ?, contacted_at = ? WHERE id = ?',
              [nextStatus, nextNotes, nextContactedAt, leadId]
            );
            const updated = await db.get('SELECT * FROM leads WHERE id = ?', [leadId]);
            return sendJson(res, 200, { lead: updated });
          }

          if (adminLeadMatch && req.method === 'DELETE') {
            const leadId = decodeURIComponent(adminLeadMatch[1]);
            const existing = await db.get('SELECT id, name FROM leads WHERE id = ?', [leadId]);
            if (!existing) return sendJson(res, 404, { error: 'Lead not found' });
            await db.run('DELETE FROM leads WHERE id = ?', [leadId]);
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_DELETE_LEAD',
              meta: { leadId, name: existing.name },
              ip,
            });
            return sendJson(res, 200, { deleted: true });
          }

          if (req.method === 'GET' && pathname === '/api/admin/audit') {
            const logs = await db.all('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 200');
            return sendJson(res, 200, { logs });
          }

          if (req.method === 'GET' && pathname === '/api/admin/sessions/verification-queue') {
            const sessions = await getPendingSessionsForAdmin(db);
            return sendJson(res, 200, { sessions });
          }

          const chkXpMatch = pathname.match(/^\/api\/admin\/checklist-items\/([^/]+)$/);
          if (chkXpMatch && req.method === 'PUT') {
            const itemId = decodeURIComponent(chkXpMatch[1]);
            const { xpAmount } = parseWithSchema(checklistXpSchema, await readBody(req));
            const ok = await adminUpdateChecklistItemXp(db, itemId, xpAmount);
            if (!ok) return sendJson(res, 404, { error: 'Checklist item not found' });
            return sendJson(res, 200, { ok: true });
          }

          if (req.method === 'GET' && pathname === '/api/admin/leaderboard') {
            await recalculateLeaderboards(db);
            return sendJson(res, 200, { ranked: await getAdminLeaderboard(db) });
          }

          if (req.method === 'POST' && pathname === '/api/admin/client-of-the-week') {
            const { clientId } = await readBody(req);
            const target = await db.get(
              'SELECT user_id, consent_public FROM client_profiles WHERE user_id = ?',
              [String(clientId || '')]
            );
            if (!target) return sendJson(res, 404, { error: 'Client not found' });
            if (!target.consent_public) {
              return sendJson(res, 400, { error: 'Client has not given public showcase consent.' });
            }
            const todayIso = new Date().toISOString().slice(0, 10);
            await db.run('UPDATE client_profiles SET featured_week_at = NULL');
            await db.run('UPDATE client_profiles SET featured_week_at = ? WHERE user_id = ?', [todayIso, target.user_id]);
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_SET_CLIENT_OF_WEEK',
              targetClientId: target.user_id,
              ip,
            });
            return sendJson(res, 200, { ok: true, featuredClientId: target.user_id });
          }

          if (req.method === 'POST' && pathname === '/api/admin/challenges') {
            const c = parseWithSchema(challengeCreateSchema, await readBody(req));
            const id = `chg-${randomToken(6)}`;
            await db.run(
              `INSERT INTO challenges (id, title, description, metric, target_value, starts_on, ends_on, is_team, badge_id, deleted_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
              [id, c.title, c.description, c.metric, c.targetValue, c.startsOn, c.endsOn, c.isTeam ? 1 : 0, c.badgeId]
            );
            return sendJson(res, 201, { id, challenge: c });
          }

          if (req.method === 'POST' && pathname === '/api/admin/checkin-codes/regenerate') {
            const body = await readBody(req);
            const generated = await regenerateCheckinCode(db, {
              sessionId: body.sessionId || null,
              adminId: session.userId,
              ttlMinutes: Number(body.ttlMinutes || 120),
            });
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_REGENERATE_CHECKIN_CODE',
              meta: { sessionId: body.sessionId || null },
              ip,
            });
            return sendJson(res, 201, generated);
          }

          const sessPatchMatch = pathname.match(/^\/api\/admin\/sessions\/([^/]+)$/);
          if (sessPatchMatch && req.method === 'PATCH') {
            const sessionId = decodeURIComponent(sessPatchMatch[1]);
            const patch = parseWithSchema(adminSessionPatchSchema, await readBody(req));
            const updated = await adminPatchSession(db, sessionId, patch, session.userId, ip);
            if (updated && (patch.startsAt || patch.status === 'cancelled')) {
              const clientRow = await db.get(
                `SELECT u.id, u.email, u.name, u.timezone, rp.*
                 FROM users u
                 JOIN reminder_preferences rp ON rp.client_id = u.id
                 WHERE u.id = ?`,
                [updated.client_id]
              );
              if (clientRow) {
                const kind = patch.status === 'cancelled' ? 'session_cancelled' : 'session_moved';
                const title = patch.status === 'cancelled'
                  ? `Session cancelled: ${updated.title}`
                  : `Session moved: ${updated.title}`;
                const body = patch.status === 'cancelled'
                  ? 'Diksha updated your schedule. Open the app for details.'
                  : `New time: ${new Date(patch.startsAt).toLocaleString('en-IN', { timeZone: clientRow.timezone || 'Asia/Kolkata' })}`;
                await dispatchReminder(
                  db,
                  clientRow,
                  clientRow,
                  kind,
                  `${sessionId}:${Date.now()}`,
                  { title, body, url: `${getSiteUrl()}/app`, clipTitle: updated.title },
                  dbOptions.reminderAdapters || {}
                ).catch(() => {});
              }
            }
            return sendJson(res, 200, { session: updated });
          }

          if (req.method === 'GET' && pathname === '/api/admin/clips') {
            await ensureDefaultClips(db);
            const clips = await db.all('SELECT * FROM clips ORDER BY created_at DESC');
            return sendJson(res, 200, { clips });
          }

          if (req.method === 'POST' && pathname === '/api/admin/clips') {
            await ensureDefaultClips(db);
            const body = parseWithSchema(adminClipSchema, await readBody(req));
            const nowIso = new Date().toISOString();
            const id = body.id || `clip-${randomToken(6)}`;
            const existing = await db.get('SELECT id FROM clips WHERE id = ?', [id]);
            if (existing) {
              await db.run(
                'UPDATE clips SET title = ?, preset_key = ?, video_url = ?, duration_sec = ?, cues = ? WHERE id = ?',
                [body.title, body.presetKey, body.videoUrl, body.durationSec, body.cues, id]
              );
            } else {
              await db.run(
                `INSERT INTO clips (id, title, preset_key, video_url, thumbnail_url, duration_sec, cues, is_rest_day, created_at)
                 VALUES (?, ?, ?, ?, '', ?, ?, 0, ?)`,
                [id, body.title, body.presetKey, body.videoUrl, body.durationSec, body.cues, nowIso]
              );
            }
            const clip = await db.get('SELECT * FROM clips WHERE id = ?', [id]);
            return sendJson(res, existing ? 200 : 201, { clip });
          }

          const adminClipDelMatch = pathname.match(/^\/api\/admin\/clips\/([^/]+)$/);
          if (adminClipDelMatch && req.method === 'DELETE') {
            const clipId = decodeURIComponent(adminClipDelMatch[1]);
            const info = await db.run('DELETE FROM clips WHERE id = ?', [clipId]);
            if (info.changes === 0) return sendJson(res, 404, { error: 'Clip not found' });
            return sendJson(res, 200, { deleted: true });
          }

          const adminOneOffMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/sessions$/);
          if (adminOneOffMatch && req.method === 'POST') {
            const clientId = decodeURIComponent(adminOneOffMatch[1]);
            const data = parseWithSchema(adminOneOffSessionSchema, await readBody(req));
            const created = await adminCreateOneOffSession(db, clientId, data, session.userId, ip);
            if (data.notifyClient !== false && created) {
              const clientRow = await db.get(
                `SELECT u.id, u.email, u.name, u.timezone, rp.*
                 FROM users u
                 JOIN reminder_preferences rp ON rp.client_id = u.id
                 WHERE u.id = ?`,
                [clientId]
              );
              if (clientRow) {
                await dispatchReminder(
                  db,
                  clientRow,
                  clientRow,
                  'session_added',
                  created.id,
                  {
                    title: `New session added: ${created.title}`,
                    body: `Scheduled for ${new Date(created.starts_at).toLocaleString('en-IN', { timeZone: clientRow.timezone || 'Asia/Kolkata' })}`,
                    url: `${getSiteUrl()}/app`,
                    clipTitle: created.title,
                  },
                  dbOptions.reminderAdapters || {}
                ).catch(() => {});
              }
            }
            return sendJson(res, 201, { session: created });
          }

          if (adminOneOffMatch && req.method === 'DELETE') {
            const clientId = decodeURIComponent(adminOneOffMatch[1]);
            const nowIso = new Date().toISOString();
            const info = await db.run(
              "UPDATE sessions SET status = 'cancelled' WHERE client_id = ? AND status = 'scheduled' AND starts_at >= ?",
              [clientId, nowIso]
            );
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_CLEAR_UPCOMING_SESSIONS',
              targetClientId: clientId,
              meta: { clearedCount: Number(info.changes || 0) },
              ip,
            });
            return sendJson(res, 200, { ok: true, cleared: Number(info.changes || 0) });
          }

          const adminExcelMatch = pathname.match(/^\/api\/admin\/(?:clients\/([^/]+)\/(?:excel|export-excel)|export\/client\/([^/]+))$/);
          if (adminExcelMatch && req.method === 'GET') {
            const clientId = decodeURIComponent(adminExcelMatch[1] || adminExcelMatch[2]);
            const out = await buildClientWorkbookBuffer(db, clientId);
            if (!out) return sendJson(res, 404, { error: 'Client not found' });
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_EXPORT_EXCEL',
              targetClientId: clientId,
              ip,
            });
            res.writeHead(200, {
              'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'Content-Disposition': `attachment; filename="${out.filename}"`,
              'Cache-Control': 'no-store',
              ...securityHeaders(),
            });
            res.end(out.buffer);
            return;
          }

          if (req.method === 'GET' && pathname === '/api/admin/export/all') {
            const idsParam = urlObj.searchParams.get('ids');
            const ids = idsParam ? idsParam.split(',').map((s) => s.trim()).filter(Boolean) : null;
            const out = await buildClientsZipBuffer(db, ids);
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_EXPORT_ZIP',
              meta: { count: out.count },
              ip,
            });
            res.writeHead(200, {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename="${out.filename}"`,
              'Cache-Control': 'no-store',
              ...securityHeaders(),
            });
            res.end(out.buffer);
            return;
          }

          const adminPlanMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/plan$/);
          if (adminPlanMatch && req.method === 'PUT') {
            const clientId = decodeURIComponent(adminPlanMatch[1]);
            const patch = parseWithSchema(adminUpdateClientSchema, await readBody(req));
            const updated = await updateClientAdmin(db, clientId, patch, session.userId, ip);
            if (!updated) return sendJson(res, 404, { error: 'Client not found' });
            return sendJson(res, 200, { client: updated });
          }

          const adminRemMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/reminders$/);
          if (adminRemMatch && req.method === 'GET') {
            const clientId = decodeURIComponent(adminRemMatch[1]);
            const logs = await db.all(
              'SELECT * FROM reminder_log WHERE client_id = ? ORDER BY sent_at DESC LIMIT 10',
              [clientId]
            );
            return sendJson(res, 200, { reminders: logs });
          }

          if (req.method === 'GET' && pathname === '/api/admin/delivery-health') {
            const emailCfg = isEmailRemindersConfigured();
            const waCfg = isWhatsAppConfigured();
            const vapidConfigured = Boolean(getPublicVapidKey());
            const lastSuccess = await db.get(
              "SELECT sent_at, channel FROM reminder_log WHERE status IN ('sent', 'delivered', 'read') ORDER BY sent_at DESC LIMIT 1"
            );
            const lastErr = await db.get(
              "SELECT sent_at, channel, error FROM reminder_log WHERE status = 'failed' AND error <> '' ORDER BY sent_at DESC LIMIT 1"
            );
            const weekAgoIso = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
            const weeklyCounts = await db.all(
              `SELECT u.id AS client_id, u.name, COUNT(rl.id) AS sent_count
               FROM users u
               LEFT JOIN reminder_log rl
                 ON rl.client_id = u.id
                AND rl.sent_at >= ?
                AND rl.status IN ('sent', 'delivered', 'read')
               WHERE u.role = 'client'
               GROUP BY u.id, u.name
               ORDER BY sent_count DESC, u.name ASC`,
              [weekAgoIso]
            );
            return sendJson(res, 200, {
              emailConfigured: emailCfg.configured,
              emailReason: emailCfg.reason,
              transactionalMailConfigured: isMailConfigured(),
              pushConfigured: vapidConfigured,
              ...(process.env.WHATSAPP_REMINDERS_ENABLED === '1' ? { whatsappConfigured: waCfg } : {}),
              lastSuccessAt: lastSuccess?.sent_at || null,
              lastSuccessChannel: lastSuccess?.channel || null,
              lastErrorAt: lastErr?.sent_at || null,
              lastError: lastErr?.error || null,
              weeklyCounts,
            });
          }

          const adminTestRemMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/test-reminder$/);
          if (adminTestRemMatch && req.method === 'POST') {
            const clientId = decodeURIComponent(adminTestRemMatch[1]);
            const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
            const recentCount = await db.get(
              "SELECT COUNT(*) AS c FROM audit_log WHERE action = 'ADMIN_TEST_REMINDER' AND target_client_id = ? AND created_at >= ?",
              [clientId, oneHourAgo]
            );
            if (Number(recentCount?.c || 0) >= 5) {
              return sendJson(res, 429, { error: 'Test reminder rate limit reached (max 5/hour per client).' });
            }
            const result = await sendReminderToClient(db, clientId, 'session_morning', {
              quote: getDailyQuote(),
              ...(dbOptions.reminderAdapters || {}),
            });
            if (!result) return sendJson(res, 404, { error: 'Client not found' });
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_TEST_REMINDER',
              targetClientId: clientId,
              meta: { result },
              ip,
            });
            return sendJson(res, 200, result);
          }

          const adminNudgeMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/nudge$/);
          if (adminNudgeMatch && req.method === 'POST') {
            const clientId = decodeURIComponent(adminNudgeMatch[1]);
            const { kind } = await readBody(req);
            const useKind = kind || 'session_morning';
            const result = await sendReminderToClient(db, clientId, useKind, { quote: getDailyQuote() });
            if (!result) return sendJson(res, 404, { error: 'Client not found' });
            let inAppSaved = false;
            if (!result.sent) {
              const titleMap = {
                session_morning: 'Reminder from Diksha: check today’s session',
                session_pre: 'Reminder from Diksha: session coming up soon',
                missed_followup: 'Diksha checked in: let’s reschedule your session',
                rest_day: 'Rest-day mobility reminder from Diksha',
              };
              const inAppTitle = titleMap[useKind] || 'Reminder from Diksha';
              const inAppBody = 'Open Today to view your session plan.';
              await db.run(
                `INSERT INTO reminder_log (id, client_id, session_id, kind, channel, sent_at, title, body, status, error, provider_message_id)
                 VALUES (?, ?, ?, ?, 'in_app', ?, ?, ?, 'sent', '', '')
                 ON CONFLICT (client_id, session_id, kind, channel) DO UPDATE SET sent_at = excluded.sent_at, title = excluded.title, body = excluded.body, status = 'sent'`,
                [`remlog-${randomToken(6)}`, clientId, `nudge:${new Date().toISOString().slice(0, 10)}`, useKind, new Date().toISOString(), inAppTitle, inAppBody]
              );
              inAppSaved = true;
            }
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_SEND_NUDGE',
              targetClientId: clientId,
              meta: { kind: useKind, result, inAppSaved },
              ip,
            });
            return sendJson(res, 200, { ...result, inAppSaved });
          }

          const adminViewMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)$/);
          if (adminViewMatch && req.method === 'GET') {
            const clientId = decodeURIComponent(adminViewMatch[1]);
            const client = await getClientFull(db, clientId);
            if (!client) return sendJson(res, 404, { error: 'Client not found' });
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: 'admin',
              action: 'ADMIN_VIEW_CLIENT',
              targetClientId: clientId,
              ip,
            });
            return sendJson(res, 200, { client });
          }

          return sendJson(res, 404, { error: 'Admin route not found' });
        }

        // Client-scoped routes
        const clientMatch = pathname.match(/^\/api\/clients\/([^/]+)(?:\/(.*))?$/);
        if (clientMatch) {
          if (!session) return sendJson(res, 401, { error: 'Unauthorized' });
          const clientId = decodeURIComponent(clientMatch[1]);
          const subRoute = clientMatch[2] || '';

          if (session.role !== 'admin' && session.userId !== clientId) {
            return sendJson(res, 403, { error: 'Forbidden' });
          }

          const existing = await getClientFull(db, clientId);
          if (!existing) return sendJson(res, 404, { error: 'Client not found' });

          if (req.method === 'GET' && subRoute === '') {
            if (session.role === 'admin') {
              await writeAuditLog(db, {
                actorId: session.userId,
                actorRole: 'admin',
                action: 'ADMIN_VIEW_CLIENT',
                targetClientId: clientId,
                ip,
              });
              return sendJson(res, 200, { client: existing });
            }
            return sendJson(res, 200, { client: stripAdminOnlyFields(existing) });
          }

          if (req.method === 'PUT' && subRoute === 'email') {
            if (existing.emailVerified) {
              return sendJson(res, 400, { error: 'Email is already verified.' });
            }
            const fixCount = await db.get(
              "SELECT COUNT(*) AS c FROM audit_log WHERE actor_id = ? AND action = 'CLIENT_FIX_EMAIL'",
              [clientId]
            );
            if (Number(fixCount?.c || 0) >= 1) {
              return sendJson(res, 403, { error: 'Email can only be corrected once before verification.' });
            }
            const body = await readBody(req);
            const newEmail = String(body?.email || '').trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail) || newEmail.length > 160) {
              return sendJson(res, 400, { error: 'Please enter a valid email address.' });
            }
            const conflict = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?', [newEmail, clientId]);
            if (conflict) {
              return sendJson(res, 409, { error: 'That email address is already in use.' });
            }
            await db.run('UPDATE users SET email = ?, updated_at = ? WHERE id = ?', [
              newEmail,
              new Date().toISOString(),
              clientId,
            ]);
            await db.run('DELETE FROM email_verifications WHERE user_id = ?', [clientId]);
            const rawVerifyToken = await createEmailVerification(db, clientId);
            const verifyUrl = `${getSiteUrl()}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
            await sendVerificationEmail(
              { to: newEmail, name: existing.medical?.name || '', verifyUrl },
              dbOptions.mailAdapters || {}
            ).catch(() => {});
            await writeAuditLog(db, {
              actorId: session.userId,
              actorRole: session.role,
              action: 'CLIENT_FIX_EMAIL',
              targetClientId: clientId,
              meta: { newEmail },
              ip,
            });
            return sendJson(res, 200, { client: stripAdminOnlyFields(await getClientFull(db, clientId)) });
          }

          if (req.method === 'PUT' && subRoute === '') {
            const body = await readBody(req);
            if (session.role === 'client') {
              const patch = parseWithSchema(clientSelfUpdateSchema, body);
              if (patch.leaderboardOptIn === true && !existing.emailVerified) {
                return sendJson(res, 403, { error: 'Please verify your email before joining the leaderboard.' });
              }
              const updated = stripAdminOnlyFields(await updateClientSelf(db, clientId, patch));
              return sendJson(res, 200, { client: updated });
            }
            const adminPatch = parseWithSchema(adminUpdateClientSchema, body);
            const updated = await updateClientAdmin(db, clientId, adminPatch, session.userId, ip);
            return sendJson(res, 200, { client: updated });
          }

          if (req.method === 'PUT' && subRoute === 'onboarding') {
            const patch = parseWithSchema(onboardingUpdateSchema, await readBody(req));
            const updated = stripAdminOnlyFields(await updateClientOnboarding(db, clientId, patch));
            return sendJson(res, 200, { client: updated });
          }

          if (req.method === 'GET' && subRoute === 'export-json') {
            return sendJson(res, 200, { exportedAt: new Date().toISOString(), client: stripAdminOnlyFields(existing) });
          }

          if (req.method === 'DELETE' && subRoute === '') {
            if (session.role === 'client') {
              const { currentPassword } = parseWithSchema(deleteAccountSchema, await readBody(req));
              const uRow = await db.get('SELECT password_hash FROM users WHERE id = ?', [clientId]);
              if (!uRow || !verifyPassword(currentPassword, uRow.password_hash)) {
                return sendJson(res, 403, { error: 'Incorrect password.' });
              }
            }
            await deleteClientAccount(db, clientId, session.userId, session.role, ip);
            return sendJson(
              res,
              200,
              { deleted: true },
              session.role === 'client' ? { 'Set-Cookie': buildAuthCookies(req, '', '', true) } : {}
            );
          }

          if (req.method === 'POST' && (subRoute === 'measurements' || subRoute === 'weight')) {
            const data = parseWithSchema(measurementSchema, await readBody(req));
            const resMeas = await addMeasurement(db, clientId, data);
            const full = await getClientFull(db, clientId);
            const payload = session.role === 'admin' ? full : stripAdminOnlyFields(full);
            return sendJson(res, 200, { client: payload, levelUp: resMeas?.levelUp || null, newlyUnlocked: resMeas?.newlyUnlocked || [] });
          }

          if (req.method === 'POST' && subRoute === 'checklist/toggle') {
            const { itemId } = parseWithSchema(checklistToggleSchema, await readBody(req));
            const resToggle = await toggleChecklistItem(db, clientId, itemId);
            const full = await getClientFull(db, clientId);
            const payload = session.role === 'admin' ? full : stripAdminOnlyFields(full);
            return sendJson(res, 200, { client: payload, levelUp: resToggle?.levelUp || null, newlyUnlocked: resToggle?.newlyUnlocked || [] });
          }

          if (req.method === 'POST' && subRoute === 'clips/watched') {
            const { percent } = parseWithSchema(clipWatchedSchema, await readBody(req));
            const resClip = await markClipWatched(db, clientId, percent);
            const full = await getClientFull(db, clientId);
            const payload = session.role === 'admin' ? full : stripAdminOnlyFields(full);
            return sendJson(res, 200, { client: payload, awarded: resClip?.awarded || 0, levelUp: resClip?.levelUp || null, newlyUnlocked: resClip?.newlyUnlocked || [] });
          }

          const sessCompleteMatch = subRoute.match(/^sessions\/([^/]+)\/complete$/);
          if (req.method === 'POST' && sessCompleteMatch) {
            const sessionId = decodeURIComponent(sessCompleteMatch[1]);
            const body = await readBody(req);
            const resSess = await clientCompleteSession(db, clientId, sessionId, body.checkinCode || '');
            const full = await getClientFull(db, clientId);
            const payload = session.role === 'admin' ? full : stripAdminOnlyFields(full);
            return sendJson(res, 200, { client: payload, session: resSess.session, levelUp: resSess.levelUp || null, newlyUnlocked: resSess.newlyUnlocked || [] });
          }

          const sessReschedReqMatch = subRoute.match(/^sessions\/([^/]+)\/reschedule-request$/);
          if (req.method === 'POST' && sessReschedReqMatch) {
            const sessionId = decodeURIComponent(sessReschedReqMatch[1]);
            const { note } = parseWithSchema(rescheduleRequestSchema, await readBody(req));
            const info = await db.run(
              'UPDATE sessions SET reschedule_requested_at = ?, reschedule_note = ? WHERE id = ? AND client_id = ?',
              [new Date().toISOString(), note, sessionId, clientId]
            );
            if (info.changes === 0) return sendJson(res, 404, { error: 'Session not found' });
            return sendJson(res, 200, { client: await getClientFull(db, clientId) });
          }

          if (req.method === 'PUT' && subRoute === 'reminder-preferences') {
            const prefs = parseWithSchema(reminderPrefsSchema, await readBody(req));
            const fields = [];
            const vals = [];
            if (prefs.channel !== undefined) {
              fields.push('channel = ?');
              vals.push(prefs.channel);
              if (prefs.pushEnabled === undefined) {
                fields.push('push_enabled = ?');
                vals.push(prefs.channel === 'push' ? 1 : 0);
              }
              if (prefs.emailEnabled === undefined) {
                fields.push('email_enabled = ?');
                vals.push(prefs.channel === 'email' ? 1 : 0);
              }
            }
            if (prefs.pushEnabled !== undefined) { fields.push('push_enabled = ?'); vals.push(prefs.pushEnabled ? 1 : 0); }
            if (prefs.emailEnabled !== undefined) { fields.push('email_enabled = ?'); vals.push(prefs.emailEnabled ? 1 : 0); }
            if (prefs.morningTime !== undefined) { fields.push('morning_time = ?'); vals.push(prefs.morningTime); }
            if (prefs.preSessionEnabled !== undefined) { fields.push('pre_session_enabled = ?'); vals.push(prefs.preSessionEnabled ? 1 : 0); }
            if (prefs.preSessionMin !== undefined) { fields.push('pre_session_min = ?'); vals.push(prefs.preSessionMin); }
            if (prefs.restDayNudge !== undefined) { fields.push('rest_day_nudge = ?'); vals.push(prefs.restDayNudge ? 1 : 0); }
            if (prefs.streakNudge !== undefined) { fields.push('streak_nudge = ?'); vals.push(prefs.streakNudge ? 1 : 0); }
            if (prefs.quietStart !== undefined) { fields.push('quiet_start = ?'); vals.push(prefs.quietStart); }
            if (prefs.quietEnd !== undefined) { fields.push('quiet_end = ?'); vals.push(prefs.quietEnd); }
            if (prefs.whatsappNumber !== undefined) {
              const norm = normalizeIndianPhone(prefs.whatsappNumber);
              fields.push('whatsapp_number = ?');
              vals.push(norm ? norm.e164 : prefs.whatsappNumber);
            }
            if (prefs.whatsappOptIn !== undefined) {
              if (prefs.whatsappOptIn) {
                fields.push('whatsapp_opt_in_at = ?');
                vals.push(new Date().toISOString());
                fields.push('whatsapp_opt_out_at = ?');
                vals.push(null);
              } else {
                fields.push('whatsapp_opt_out_at = ?');
                vals.push(new Date().toISOString());
              }
            }
            if (fields.length > 0) {
              vals.push(clientId);
              await db.run(`UPDATE reminder_preferences SET ${fields.join(', ')} WHERE client_id = ?`, vals);
            }
            return sendJson(res, 200, { client: await getClientFull(db, clientId) });
          }

          if (req.method === 'GET' && subRoute === 'leaderboard') {
            const board = urlObj.searchParams.get('board') || 'week';
            const league = urlObj.searchParams.get('league') || 'all';
            return sendJson(res, 200, await getLeaderboardView(db, { boardType: board, viewerClientId: clientId, leagueFilter: league }));
          }

          if (req.method === 'POST' && subRoute === 'leaderboard/leave') {
            await leaveLeaderboard(db, clientId);
            return sendJson(res, 200, { client: stripAdminOnlyFields(await getClientFull(db, clientId)) });
          }

          if (req.method === 'GET' && subRoute === 'challenges') {
            return sendJson(res, 200, { challenges: await listChallengesForClient(db, clientId) });
          }

          const chgJoinMatch = subRoute.match(/^challenges\/([^/]+)\/join$/);
          if (req.method === 'POST' && chgJoinMatch) {
            const challengeId = decodeURIComponent(chgJoinMatch[1]);
            const body = await readBody(req);
            const challenges = await joinChallenge(db, clientId, challengeId, body.teamName || null);
            return sendJson(res, 200, { challenges });
          }

          if (req.method === 'GET' && subRoute === 'calendar.ics') {
            const icsContent = buildSessionsIcs(existing);
            res.writeHead(200, {
              'Content-Type': 'text/calendar; charset=utf-8',
              'Content-Disposition': 'attachment; filename="diksha-sessions.ics"',
              'Cache-Control': 'no-store',
              ...securityHeaders(),
            });
            res.end(icsContent);
            return;
          }

          return sendJson(res, 404, { error: 'Client route not found' });
        }

        return sendJson(res, 404, { error: 'API route not found' });
      } catch (err) {
        const status = Number(err.status) || 500;
        if (status >= 500) console.error('[API 500]', pathname, err);
        return sendJson(res, status, { error: err.message || 'Internal server error' });
      }
    }

    let relPath = pathname === '/' ? '/index.html' : pathname;
    relPath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(PUBLIC_DIR, relPath);

    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const isHtml = ext === '.html';
    const hasImmutablePrefix = pathname.startsWith('/fonts/') || pathname.startsWith('/icons/') || urlObj.searchParams.has('v');
    const cacheControl = isHtml
      ? 'no-cache'
      : hasImmutablePrefix
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600, stale-while-revalidate=86400';

    const compressible = ['.html', '.css', '.js', '.json', '.svg', '.webmanifest'].includes(ext);
    const acceptEnc = String(req.headers['accept-encoding'] || '');

    return new Promise((resolve) => {
      fs.readFile(filePath, (readErr, buf) => {
        if (readErr) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...securityHeaders() });
          res.end('Not found');
          return resolve();
        }
        const headers = {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': cacheControl,
          Vary: 'Accept-Encoding',
          ...securityHeaders(),
        };
        let payload = buf;
        if (compressible && buf.length > 512) {
          if (acceptEnc.includes('br')) {
            payload = zlib.brotliCompressSync(buf);
            headers['Content-Encoding'] = 'br';
          } else if (acceptEnc.includes('gzip')) {
            payload = zlib.gzipSync(buf);
            headers['Content-Encoding'] = 'gzip';
          }
        }
        res.writeHead(200, headers);
        res.end(payload);
        resolve();
      });
    });
  }

  const server = http.createServer(handler);

  // 1-minute reminder worker & nightly maintenance (disabled in tests or Vercel serverless)
  if (!dbOptions.disableScheduler && !process.env.VERCEL) {
    const reminderTimer = setInterval(() => {
      evaluateDueReminders(db, new Date(), { quote: getDailyQuote() }).catch(() => {});
    }, 60 * 1000);
    reminderTimer.unref();

    const maintenanceTimer = setInterval(() => {
      runCronMaintenance().catch(() => {
        // keep background maintenance resilient without leaking details
      });
    }, 6 * 60 * 60 * 1000);
    maintenanceTimer.unref();
  }

  return { server, handler, db, dialect, dataDir, dbPath, backupDatabase, runCronMaintenance };
}

if (require.main === module) {
  createApp()
    .then((app) => {
      app.server.listen(PORT, () => {
        console.log(`Diksha Fitness Platform (${app.dialect}) listening on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

let serverlessAppPromise = null;

async function vercelHandler(req, res) {
  try {
    if (!serverlessAppPromise) {
      serverlessAppPromise = createApp({ disableScheduler: true }).catch((err) => {
        serverlessAppPromise = null;
        throw err;
      });
    }
    const app = await serverlessAppPromise;
    return await app.handler(req, res);
  } catch (err) {
    console.error('Serverless request failed:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ error: err.message || 'Internal server error' }));
  }
}

async function resetServerlessAppForTests() {
  if (!serverlessAppPromise) return;
  try {
    const app = await serverlessAppPromise;
    await app.db.close();
  } finally {
    serverlessAppPromise = null;
  }
}

vercelHandler.createApp = createApp;
vercelHandler.resetServerlessAppForTests = resetServerlessAppForTests;

module.exports = vercelHandler;
