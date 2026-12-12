const { hashPassword, verifyPassword, sha256, randomToken } = require('../../lib/crypto');

const MAX_LOGIN_FAILS = 5;
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const SESSION_DAYS = 30;

function writeAuditLog(db, { actorId = null, actorRole = 'system', action, targetClientId = null, meta = {}, ip = null }) {
  db.prepare(
    `INSERT INTO audit_log (id, actor_id, actor_role, action, target_client_id, meta_json, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud-${randomToken(8)}`,
    actorId,
    actorRole,
    action,
    targetClientId,
    JSON.stringify(meta || {}),
    ip,
    new Date().toISOString()
  );
}

function ensureAdminFromEnv(db) {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');

  if (process.env.NODE_ENV === 'production' && (!email || password.length < 10)) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD (min 10 chars) must be set in production.');
  }

  if (!email || !password) {
    return null;
  }

  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return existing.id;

  const id = 'admin-diksha';
  db.prepare(
    `INSERT INTO users (id, role, email, password_hash, name, timezone, email_verified, must_reset_password, is_sample, created_at, updated_at)
     VALUES (?, 'admin', ?, ?, ?, 'Asia/Kolkata', 1, 0, 0, ?, ?)`
  ).run(id, email, hashPassword(password), process.env.ADMIN_NAME || 'Diksha Verma', now, now);

  return id;
}

function rateLimitKey(ip, email) {
  return `${String(ip || 'unknown')}|${String(email || '').trim().toLowerCase()}`;
}

function checkLoginRateLimit(db, ip, email) {
  const key = rateLimitKey(ip, email);
  const row = db.prepare('SELECT fail_count, window_start, locked_until FROM login_attempts WHERE attempt_key = ?').get(key);
  if (!row) return { blocked: false };

  const now = Date.now();
  if (row.locked_until && new Date(row.locked_until).getTime() > now) {
    return { blocked: true, retryAfterMs: new Date(row.locked_until).getTime() - now };
  }
  if (now - new Date(row.window_start).getTime() > LOCK_WINDOW_MS) {
    db.prepare('DELETE FROM login_attempts WHERE attempt_key = ?').run(key);
    return { blocked: false };
  }
  return { blocked: false };
}

function recordLoginFailure(db, ip, email) {
  const key = rateLimitKey(ip, email);
  const nowIso = new Date().toISOString();
  const now = Date.now();
  const row = db.prepare('SELECT fail_count, window_start FROM login_attempts WHERE attempt_key = ?').get(key);

  if (!row || now - new Date(row.window_start).getTime() > LOCK_WINDOW_MS) {
    db.prepare(
      `INSERT INTO login_attempts (attempt_key, fail_count, window_start, locked_until)
       VALUES (?, 1, ?, NULL)
       ON CONFLICT(attempt_key) DO UPDATE SET fail_count = 1, window_start = excluded.window_start, locked_until = NULL`
    ).run(key, nowIso);
    return 1;
  }

  const nextCount = Number(row.fail_count) + 1;
  const lockedUntil = nextCount >= MAX_LOGIN_FAILS ? new Date(now + LOCK_WINDOW_MS).toISOString() : null;
  db.prepare('UPDATE login_attempts SET fail_count = ?, locked_until = ? WHERE attempt_key = ?').run(
    nextCount,
    lockedUntil,
    key
  );
  return nextCount;
}

function clearLoginFailures(db, ip, email) {
  db.prepare('DELETE FROM login_attempts WHERE attempt_key = ?').run(rateLimitKey(ip, email));
}

function createAuthSession(db, userId) {
  const rawToken = randomToken(32);
  const tokenHash = sha256(rawToken);
  const csrfToken = randomToken(24);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86400 * 1000).toISOString();
  const nowIso = now.toISOString();

  db.prepare(
    `INSERT INTO auth_sessions (token_hash, user_id, csrf_token, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, userId, csrfToken, expiresAt, nowIso, nowIso);

  return { rawToken, csrfToken, expiresAt };
}

function getAuthSession(db, rawToken) {
  if (!rawToken) return null;
  const tokenHash = sha256(rawToken);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.user_id, s.csrf_token, s.expires_at,
              u.role, u.email, u.name, u.timezone, u.must_reset_password, u.email_verified
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);
  if (!row) return null;

  const now = new Date();
  if (new Date(row.expires_at).getTime() <= now.getTime()) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  // Sliding 30-day renewal
  const nextExpires = new Date(now.getTime() + SESSION_DAYS * 86400 * 1000).toISOString();
  db.prepare('UPDATE auth_sessions SET expires_at = ?, last_seen_at = ? WHERE token_hash = ?').run(
    nextExpires,
    now.toISOString(),
    tokenHash
  );

  return {
    tokenHash,
    userId: row.user_id,
    role: row.role,
    email: row.email,
    name: row.name,
    timezone: row.timezone,
    mustResetPassword: Boolean(row.must_reset_password),
    emailVerified: Boolean(row.email_verified),
    csrfToken: row.csrf_token,
    expiresAt: nextExpires,
  };
}

function deleteAuthSession(db, rawToken) {
  if (!rawToken) return;
  db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sha256(rawToken));
}

function createPasswordReset(db, userId, ttlHours = 24) {
  const rawToken = randomToken(24);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000).toISOString();
  db.prepare(
    `INSERT INTO password_resets (id, user_id, token_hash, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, NULL, ?)`
  ).run(`pwr-${randomToken(6)}`, userId, sha256(rawToken), expiresAt, now.toISOString());
  return rawToken;
}

function consumePasswordReset(db, rawToken, newPassword) {
  const tokenHash = sha256(rawToken);
  const row = db
    .prepare('SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?')
    .get(tokenHash);
  if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: 'Invalid or expired password reset token.' };
  }
  const nowIso = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, must_reset_password = 0, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      nowIso,
      row.user_id
    );
    db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(nowIso, row.id);
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(row.user_id);
  });
  tx();
  return { ok: true, userId: row.user_id };
}

function createEmailVerification(db, userId) {
  const rawToken = randomToken(24);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 72 * 3600 * 1000).toISOString();
  db.prepare(
    `INSERT INTO email_verifications (id, user_id, token_hash, expires_at, verified_at, created_at)
     VALUES (?, ?, ?, ?, NULL, ?)`
  ).run(`emv-${randomToken(6)}`, userId, sha256(rawToken), expiresAt, now.toISOString());
  return rawToken;
}

function verifyEmailToken(db, rawToken) {
  const tokenHash = sha256(rawToken);
  const row = db
    .prepare('SELECT id, user_id, expires_at, verified_at FROM email_verifications WHERE token_hash = ?')
    .get(tokenHash);
  if (!row || row.verified_at || new Date(row.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: 'Invalid or expired verification token.' };
  }
  const nowIso = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare('UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?').run(nowIso, row.user_id);
    db.prepare('UPDATE email_verifications SET verified_at = ? WHERE id = ?').run(nowIso, row.id);
  });
  tx();
  return { ok: true, userId: row.user_id };
}

function authenticateCredentials(db, email, password, ip) {
  const limit = checkLoginRateLimit(db, ip, email);
  if (limit.blocked) {
    return { ok: false, status: 429, error: 'Too many failed login attempts. Try again in 15 minutes.' };
  }

  const normalized = String(email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalized);

  if (!user || user.must_reset_password || !verifyPassword(String(password || ''), user.password_hash)) {
    recordLoginFailure(db, ip, email);
    if (user && user.must_reset_password) {
      return { ok: false, status: 403, error: 'Password reset required before signing in.' };
    }
    return { ok: false, status: 401, error: 'Invalid email or password.' };
  }

  clearLoginFailures(db, ip, email);
  return { ok: true, user };
}

module.exports = {
  writeAuditLog,
  ensureAdminFromEnv,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures,
  createAuthSession,
  getAuthSession,
  deleteAuthSession,
  createPasswordReset,
  consumePasswordReset,
  createEmailVerification,
  verifyEmailToken,
  authenticateCredentials,
};
