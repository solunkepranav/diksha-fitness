import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { createApp } = require('../server.js');
const {
  rebuildGamification,
  levelFor,
  computeStreak,
  weeklyProgress,
  awardXp,
  closeWeeklyGoals,
  computeSafetyFlags,
  BADGE_CATALOG,
  recalculateLeaderboards,
} = require('../lib/gamification');
const { markPastSessionsMissed, generateUpcomingSessions } = require('../db/repositories/sessionsRepo.js');
const { importLegacyJsonIfPresent } = require('../db/import-legacy.js');
const { toPostgresSql } = require('../db/adapter.js');
const { isWithinQuietHours, buildReminderCopy, evaluateDueReminders } = require('../lib/reminders/scheduler.js');
const { buildSessionsIcs } = require('../lib/reminders/ics.js');
const { localDateTimeToUtcIso, getUserLocalDate } = require('../lib/time.js');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function extractCookies(setCookieHeaders = []) {
  const jar = {};
  for (const raw of setCookieHeaders) {
    const [pair] = String(raw).split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      jar[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

async function runTests() {
  // 0. Quotes >= 120
  const quotes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'quotes.json'), 'utf8'));
  assert.ok(Array.isArray(quotes) && quotes.length >= 120, 'Expected >=120 quotes');

  // 1. Production mode must fail if ADMIN_EMAIL/ADMIN_PASSWORD/DATA_ENCRYPTION_KEY are unset
  {
    const prevEnv = { ...process.env };
    const prodDir = makeTempDir('diksha-prod-');
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ADMIN_EMAIL;
      delete process.env.ADMIN_PASSWORD;
      delete process.env.DATA_ENCRYPTION_KEY;
      await assert.rejects(() => createApp({ dataDir: prodDir }), /must be set in production/i);
    } finally {
      process.env = prevEnv;
      fs.rmSync(prodDir, { recursive: true, force: true });
    }
  }

  // 2. Without SEED_DEMO=1: zero demo accounts and zero sample showcase stories
  {
    const prevSeed = process.env.SEED_DEMO;
    const prevAdminEmail = process.env.ADMIN_EMAIL;
    const prevAdminPass = process.env.ADMIN_PASSWORD;
    const prevKey = process.env.DATA_ENCRYPTION_KEY;
    const cleanDir = makeTempDir('diksha-noseed-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: cleanDir });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const userCount = app.db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'client'").get();
      assert.equal(userCount.cnt, 0, 'No demo clients should exist when SEED_DEMO=0');

      const pubRes = await fetch(`${base}/api/public/showcase`);
      assert.equal(pubRes.status, 200);
      const pubJson = await pubRes.json();
      assert.equal(pubJson.transformations.length, 0);

      // Security headers check
      assert.equal(pubRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(pubRes.headers.get('x-frame-options'), 'DENY');
      assert.ok(pubRes.headers.get('content-security-policy'));

      // Signup password < 10 chars fails 400
      const shortPassRes = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'short@example.com',
          password: 'short',
          consentAccepted: true,
          goals: { startingWeight: 80, targetWeight: 70 },
          medical: {
            name: 'Short Pass',
            telephone: '9999999999',
            dob: '1995-05-10',
            height: '165 cm',
            emergencyContact: 'Relative',
            relationship: 'Sibling',
            address: 'Test City',
            phone: '8888888888',
          },
        }),
      });
      assert.equal(shortPassRes.status, 400);

      // Valid signup (Client A)
      const signupA = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'alice@example.com',
          password: 'AliceSecurePassword#1',
          consentAccepted: true,
          consentPublic: true,
          timezone: 'Asia/Kolkata',
          goals: { primaryGoal: 'Strength', startingWeight: 80, targetWeight: 70, weeklySessionsTarget: 4, preferredTime: '07:00 AM' },
          medical: {
            name: 'Alice Wonder',
            telephone: '9999999991',
            dob: '1995-05-10',
            height: '165 cm',
            emergencyContact: 'Secret Contact Person',
            relationship: 'Mother',
            address: 'Test City',
            phone: '8888888881',
            highBloodPressure: 'Yes',
          },
        }),
      });
      assert.equal(signupA.status, 201);
      const cookiesA = extractCookies(signupA.headers.getSetCookie());
      assert.ok(cookiesA.diksha_session, 'HttpOnly session cookie must be set');
      assert.ok(cookiesA.diksha_csrf, 'CSRF cookie must be set');
      const rawSetCookie = signupA.headers.getSetCookie().join('; ');
      assert.match(rawSetCookie, /HttpOnly/i);
      assert.match(rawSetCookie, /SameSite=Lax/i);

      const aliceData = await signupA.json();
      assert.equal(aliceData.token, undefined, 'Raw session token must not be returned in JSON body');
      const alice = aliceData.user;
      assert.equal(alice.needsClearance, true);
      assert.ok(alice.medicalFlags.includes('High Blood Pressure'));
      assert.ok(Number(alice.medical.age) >= 30);
      assert.ok(alice.sessions.length >= 20, 'Should generate ~8 weeks of dated sessions');

      // AES-256-GCM encryption check: raw SQLite medical_enc does NOT contain plaintext
      const rawProfile = app.db.prepare('SELECT medical_enc FROM client_profiles WHERE user_id = ?').get(alice.id);
      assert.equal(rawProfile.medical_enc.includes('Secret Contact Person'), false);

      // CSRF protection: mutating route without X-CSRF-Token returns 403
      const noCsrf = await fetch(`${base}/api/clients/${alice.id}/measurements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookiesA) },
        body: JSON.stringify({ weight: 79.2 }),
      });
      assert.equal(noCsrf.status, 403);

      // Client CANNOT edit server-owned fields (startingWeight, targetWeight, weeklySessionsTarget, gamification)
      const tamperAttempt = await fetch(`${base}/api/clients/${alice.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ goals: { startingWeight: 150, targetWeight: 50 } }),
      });
      assert.equal(tamperAttempt.status, 400);

      // Reserved display_alias rejected; valid alias saved; medical update creates version 2
      const reservedAlias = await fetch(`${base}/api/clients/${alice.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ displayAlias: 'Diksha' }),
      });
      assert.equal(reservedAlias.status, 400);

      const validSelfUpdate = await fetch(`${base}/api/clients/${alice.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({
          displayAlias: 'AliceStrong',
          publicQuote: 'Consistency works.',
          medical: { highStressLevel: 'Yes' },
        }),
      });
      assert.equal(validSelfUpdate.status, 200);
      const medVersions = app.db
        .prepare('SELECT version_num FROM medical_history_versions WHERE client_id = ? ORDER BY version_num ASC')
        .all(alice.id);
      assert.deepEqual(medVersions.map((v) => v.version_num), [1, 2]);

      // Public showcase must NOT contain weightLog
      const pubAfter = await (await fetch(`${base}/api/public/showcase`)).json();
      assert.equal(pubAfter.transformations.length, 1);
      assert.equal(pubAfter.transformations[0].sample, false);
      assert.equal(pubAfter.transformations[0].weightLog, undefined);
      assert.equal(pubAfter.transformations[0].firstNameInitial, 'Alice W.');

      // Checklist toggle + deterministic ref_id + reversal + rebuildGamification() cache == rebuild
      const toggleOn = await fetch(`${base}/api/clients/${alice.id}/checklist/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ itemId: 'chk-water' }),
      });
      assert.equal(toggleOn.status, 200);
      const afterOn = (await toggleOn.json()).client;
      assert.equal(afterOn.gamification.xp, 110);

      const toggleOff = await fetch(`${base}/api/clients/${alice.id}/checklist/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ itemId: 'chk-water' }),
      });
      assert.equal(toggleOff.status, 200);
      const afterOff = (await toggleOff.json()).client;
      assert.equal(afterOff.gamification.xp, 100);

      const xpReasons = app.db
        .prepare('SELECT reason, ref_id, amount FROM xp_events WHERE client_id = ? ORDER BY created_at ASC')
        .all(alice.id);
      assert.ok(xpReasons.some((x) => x.reason === 'checklist_item' && x.ref_id.startsWith('checklist:chk-water:')));
      assert.ok(xpReasons.some((x) => x.reason === 'checklist_reverse' && x.amount === -10));

      const rebuilt = await rebuildGamification(app.db, alice.id);
      const cachedRow = app.db
        .prepare('SELECT xp_total, level_num, streak_current, streak_best FROM client_profiles WHERE user_id = ?')
        .get(alice.id);
      assert.equal(cachedRow.xp_total, rebuilt.xpTotal);
      assert.equal(cachedRow.level_num, rebuilt.levelNum);
      assert.equal(cachedRow.streak_current, rebuilt.streakCurrent);
      assert.equal(cachedRow.streak_best, rebuilt.streakBest);

      // Measurement logs update derived currentWeight
      const measRes = await fetch(`${base}/api/clients/${alice.id}/measurements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ weight: 78.5, note: 'Week 2' }),
      });
      assert.equal(measRes.status, 200);
      const afterMeas = (await measRes.json()).client;
      assert.equal(afterMeas.goals.currentWeight, 78.5);

      // Login rate limit: 5 fails -> 6th blocked with 429
      for (let i = 0; i < 5; i++) {
        const fail = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'alice@example.com', password: 'WrongPassword123' }),
        });
        assert.equal(fail.status, 401);
      }
      const locked = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'alice@example.com', password: 'AliceSecurePassword#1' }),
      });
      assert.equal(locked.status, 429);

      // Admin login via ADMIN_EMAIL / ADMIN_PASSWORD env + session reschedule + check-in code + Excel + audit log
      const adminLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      assert.equal(adminLogin.status, 200);
      const adminCookies = extractCookies(adminLogin.headers.getSetCookie());

      const regen = await fetch(`${base}/api/admin/checkin-codes/regenerate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(adminCookies),
          'X-CSRF-Token': adminCookies.diksha_csrf,
        },
        body: JSON.stringify({ sessionId: alice.sessions[0].id, ttlMinutes: 60 }),
      });
      assert.equal(regen.status, 201);
      const { code } = await regen.json();
      assert.match(code, /^\d{6}$/);

      // Client completes session with gym check-in code (+100 XP)
      const completeSess = await fetch(`${base}/api/clients/${alice.id}/sessions/${alice.sessions[0].id}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ checkinCode: code }),
      });
      assert.equal(completeSess.status, 200);

      // Admin reschedules session 2 -> creates linked rescheduled_to_id
      const s2 = alice.sessions[1];
      const newIso = new Date(new Date(s2.startsAt).getTime() + 3600 * 1000).toISOString();
      const resched = await fetch(`${base}/api/admin/sessions/${s2.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(adminCookies),
          'X-CSRF-Token': adminCookies.diksha_csrf,
        },
        body: JSON.stringify({ startsAt: newIso }),
      });
      assert.equal(resched.status, 200);
      const reschedRow = (await resched.json()).session;
      assert.equal(reschedRow.status, 'rescheduled');
      assert.ok(reschedRow.rescheduled_to_id);

      // Nightly missed session job
      const futureCutoff = new Date(Date.now() + 30 * 86400 * 1000);
      const missedChanges = await markPastSessionsMissed(app.db, futureCutoff);
      assert.ok(missedChanges > 0);

      // Non-admin Excel request -> 403; Admin Excel request -> 200 + Cache-Control: no-store
      const clientExcelBlocked = await fetch(`${base}/api/admin/clients/${alice.id}/excel`, {
        headers: { Cookie: cookieHeader(cookiesA) },
      });
      assert.equal(clientExcelBlocked.status, 403);

      // Re-check chk-steps so Checklist matrix includes a checkmark row
      await fetch(`${base}/api/clients/${alice.id}/checklist/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ itemId: 'chk-steps' }),
      });

      const adminExcel = await fetch(`${base}/api/admin/clients/${alice.id}/excel`, {
        headers: { Cookie: cookieHeader(adminCookies) },
      });
      assert.equal(adminExcel.status, 200);
      assert.equal(adminExcel.headers.get('cache-control'), 'no-store');
      assert.match(adminExcel.headers.get('content-type') || '', /spreadsheetml\.sheet/);

      const xlsxBuf = Buffer.from(await adminExcel.arrayBuffer());
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsxBuf);
      const expectedSheetNames = [
        'Summary',
        'Medical History',
        'Goals',
        'Measurements',
        'Sessions',
        'Checklist',
        'Gamification',
        'Trainer Notes',
      ];
      assert.deepEqual(wb.worksheets.map((ws) => ws.name), expectedSheetNames);
      for (const ws of wb.worksheets) {
        assert.ok(ws.rowCount >= 2, `Sheet ${ws.name} must have header + data rows`);
        const headerCell = ws.getRow(1).getCell(1);
        assert.equal(headerCell.fill?.fgColor?.argb, 'FF000000');
        assert.equal(headerCell.font?.bold, true);
        assert.equal(headerCell.font?.color?.argb, 'FFFFFFFF');
        assert.equal(ws.views?.[0]?.ySplit, 1);
      }
      // Verify Measurements sheet uses real Date & numeric cells
      const measRow2 = wb.getWorksheet('Measurements').getRow(2);
      assert.ok(measRow2.getCell(1).value instanceof Date);
      assert.equal(typeof measRow2.getCell(2).value, 'number');

      // Zip export check (admin-only)
      const zipBlocked = await fetch(`${base}/api/admin/export/all`, { headers: { Cookie: cookieHeader(cookiesA) } });
      assert.equal(zipBlocked.status, 403);
      const zipRes = await fetch(`${base}/api/admin/export/all`, { headers: { Cookie: cookieHeader(adminCookies) } });
      assert.equal(zipRes.status, 200);
      assert.equal(zipRes.headers.get('cache-control'), 'no-store');
      const zip = await JSZip.loadAsync(Buffer.from(await zipRes.arrayBuffer()));
      const zipFiles = Object.keys(zip.files);
      assert.equal(zipFiles.length, 1);
      assert.match(zipFiles[0], /^Alice_Wonder_\d{4}-\d{2}-\d{2}\.xlsx$/);

      // Verify SheetJS is removed from index.html and public/excel.js is deleted
      const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
      assert.equal(indexHtml.includes('xlsx.full.min.js'), false);
      assert.equal(fs.existsSync(path.join(__dirname, '..', 'public', 'excel.js')), false);

      // Account deletion requires currentPassword; wrong password -> 403; right password -> deletes + wipes public showcase
      const badDel = await fetch(`${base}/api/clients/${alice.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ currentPassword: 'Wrong' }),
      });
      assert.equal(badDel.status, 403);

      const goodDel = await fetch(`${base}/api/clients/${alice.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookiesA),
          'X-CSRF-Token': cookiesA.diksha_csrf,
        },
        body: JSON.stringify({ currentPassword: 'AliceSecurePassword#1' }),
      });
      assert.equal(goodDel.status, 200);

      const pubAfterDelete = await (await fetch(`${base}/api/public/showcase`)).json();
      assert.equal(pubAfterDelete.transformations.length, 0);

      const auditRows = app.db.prepare('SELECT action FROM audit_log').all().map((a) => a.action);
      assert.ok(auditRows.includes('ADMIN_EXPORT_EXCEL'));
      assert.ok(auditRows.includes('ACCOUNT_DELETE'));

      // VACUUM INTO backup test
      const backupFile = await app.backupDatabase();
      assert.ok(fs.existsSync(backupFile) && fs.statSync(backupFile).size > 0);
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(cleanDir, { recursive: true, force: true });
      process.env.SEED_DEMO = prevSeed;
      process.env.ADMIN_EMAIL = prevAdminEmail;
      process.env.ADMIN_PASSWORD = prevAdminPass;
      process.env.DATA_ENCRYPTION_KEY = prevKey;
    }
  }

  // 3. Legacy db.json importer skips demo accounts & passwordHashes and forces password reset
  {
    const prevKey = process.env.DATA_ENCRYPTION_KEY;
    const prevSeed = process.env.SEED_DEMO;
    const impDir = makeTempDir('diksha-import-');
    process.env.SEED_DEMO = '0';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    fs.writeFileSync(
      path.join(impDir, 'db.json'),
      JSON.stringify({
        clients: [
          { id: 'client-ananya', email: 'ananya@dikshafit.com', passwordHash: 'oldhash' },
          {
            id: 'client-real-1',
            email: 'realuser@example.com',
            passwordHash: 'legacy-salt:legacy-hash',
            medical: { name: 'Real User', dob: '1992-01-01', telephone: '9876543210', height: '170 cm', emergencyContact: 'EC', relationship: 'Spouse', address: 'Test City', phone: '9876543211' },
            goals: { startingWeight: 75, currentWeight: 72, targetWeight: 68, weeklySessionsTarget: 4 },
            weightLog: [{ date: '2026-10-01', weight: 75 }, { date: '2026-11-01', weight: 72 }],
          },
        ],
      })
    );

    const app = await createApp({ dataDir: impDir });
    try {
      const demo = app.db.prepare('SELECT id FROM users WHERE email = ?').get('ananya@dikshafit.com');
      assert.equal(demo, undefined, 'Seeded demo account must be skipped by legacy importer');

      const imported = app.db.prepare('SELECT * FROM users WHERE email = ?').get('realuser@example.com');
      assert.ok(imported);
      assert.equal(imported.must_reset_password, 1);
      assert.notEqual(imported.password_hash, 'legacy-salt:legacy-hash');

      const resetRow = app.db.prepare('SELECT * FROM password_resets WHERE user_id = ?').get(imported.id);
      assert.ok(resetRow, 'Imported client must receive a password reset record');
      assert.ok(fs.existsSync(path.join(impDir, 'db.json.migrated')));
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(impDir, { recursive: true, force: true });
      process.env.DATA_ENCRYPTION_KEY = prevKey;
      process.env.SEED_DEMO = prevSeed;
    }
  }

  // 4. SEED_DEMO=1 creates sample stories flagged sample: true
  {
    const prevSeed = process.env.SEED_DEMO;
    const prevKey = process.env.DATA_ENCRYPTION_KEY;
    const seedDir = makeTempDir('diksha-seed-');
    process.env.SEED_DEMO = '1';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: seedDir });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    try {
      const pubRes = await (await fetch(`http://127.0.0.1:${port}/api/public/showcase`)).json();
      assert.equal(pubRes.transformations.length, 1);
      assert.equal(pubRes.transformations[0].sample, true);
      assert.equal(pubRes.transformations[0].weightLog, undefined);
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(seedDir, { recursive: true, force: true });
      process.env.SEED_DEMO = prevSeed;
      process.env.DATA_ENCRYPTION_KEY = prevKey;
    }
  }

  // 5. Phase 1: Reminders (quiet hours, timezone math, dedupe, copy, missed_followup only when scheduled, .ics, PWA, dev trigger)
  {
    assert.equal(isWithinQuietHours('23:30', '22:00', '06:00'), true);
    assert.equal(isWithinQuietHours('04:15', '22:00', '06:00'), true);
    assert.equal(isWithinQuietHours('07:00', '22:00', '06:00'), false);
    assert.equal(isWithinQuietHours('21:59', '22:00', '06:00'), false);

    // UI declutter check
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    assert.ok(html.includes('Start warm-up clip'));
    assert.ok(html.includes('Add to calendar'));
    assert.equal(html.includes('Trigger Live Reminder'), false);
    assert.equal(html.includes('Enable Browser Alerts'), false);
    assert.equal(html.includes('Copy WhatsApp Reminder'), false);

    const prevEnv = { ...process.env };
    const remDir = makeTempDir('diksha-rem-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: remDir, disableScheduler: true });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // PWA static files
      assert.equal((await fetch(`${base}/manifest.webmanifest`)).status, 200);
      assert.equal((await fetch(`${base}/service-worker.js`)).status, 200);

      // Sign up a client in Asia/Kolkata
      const signup = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'remclient@example.com',
          password: 'RemClientPassword#1',
          consentAccepted: true,
          timezone: 'Asia/Kolkata',
          goals: { startingWeight: 72, targetWeight: 64, weeklySessionsTarget: 4, preferredTime: '06:30 PM' },
          medical: {
            name: 'Riya Patel',
            telephone: '9999999900',
            dob: '1996-01-15',
            height: '162 cm',
            emergencyContact: 'Dev Patel',
            relationship: 'Brother',
            address: 'Test City',
            phone: '8888888800',
          },
        }),
      });
      assert.equal(signup.status, 201);
      const cookies = extractCookies(signup.headers.getSetCookie());
      const client = (await signup.json()).user;

      // Subscribe push & update reminder preferences
      const vapidRes = await fetch(`${base}/api/push/vapid-public-key`, { headers: { Cookie: cookieHeader(cookies) } });
      assert.equal(vapidRes.status, 200);
      assert.ok((await vapidRes.json()).publicKey);

      const subRes = await fetch(`${base}/api/push/subscribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({
          endpoint: 'https://push.example.test/sub/1',
          keys: { p256dh: 'BOr7xTestKey1234567890', auth: 'AuthSecret123' },
        }),
      });
      assert.equal(subRes.status, 201);

      const prefRes = await fetch(`${base}/api/clients/${client.id}/reminder-preferences`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({
          morningTime: '07:00',
          preSessionMin: 60,
          restDayNudge: true,
          quietStart: '22:00',
          quietEnd: '06:00',
        }),
      });
      assert.equal(prefRes.status, 200);

      // Verify RRULE-free .ics output
      const icsRes = await fetch(`${base}/api/clients/${client.id}/calendar.ics`, {
        headers: { Cookie: cookieHeader(cookies) },
      });
      assert.equal(icsRes.status, 200);
      const icsBody = await icsRes.text();
      assert.ok(icsBody.includes('BEGIN:VEVENT'));
      assert.ok(icsBody.includes('DTSTART;TZID=Asia/Kolkata:'));
      assert.ok(icsBody.includes('BEGIN:VALARM'));
      assert.equal(icsBody.includes('RRULE:'), false, '.ics must be RRULE-free list of real dated sessions');

      // Scheduler tests with deterministic mocked push sender
      const sentCalls = [];
      const mockAdapters = {
        quote: { text: 'Steady reps build calm strength.' },
        sendPush: async (_sub, payload) => {
          sentCalls.push({ channel: 'push', ...payload });
          return { ok: true };
        },
        sendEmail: async (payload) => {
          sentCalls.push({ channel: 'email', ...payload });
          return { ok: true };
        },
      };

      const firstSess = client.sessions[0];
      const sessDate = firstSess.localDate;
      // 07:00 IST == 01:30 UTC on sessDate -> triggers session_morning
      const morningUtc = new Date(localDateTimeToUtcIso(sessDate, '07:00 AM', 'Asia/Kolkata'));
      await evaluateDueReminders(app.db, morningUtc, mockAdapters);
      assert.equal(sentCalls.length, 1);
      assert.match(sentCalls[0].title, /^Today .* · /);
      assert.match(sentCalls[0].body, /Tap for your warm-up clip\./);

      // Dedupe: calling again in same window sends nothing
      await evaluateDueReminders(app.db, new Date(morningUtc.getTime() + 60 * 1000), mockAdapters);
      assert.equal(sentCalls.length, 1);

      // Pre-session (60 min before start) only fires when pre_session_enabled = 1
      await app.db.run('UPDATE reminder_preferences SET pre_session_enabled = 1 WHERE client_id = ?', [client.id]);
      const preUtc = new Date(new Date(firstSess.startsAt).getTime() - 60 * 60 * 1000);
      await evaluateDueReminders(app.db, preUtc, mockAdapters);
      assert.equal(sentCalls.length, 2);
      assert.equal(sentCalls[1].title, 'Session in 1 hour');

      // Missed follow-up (2h after start while still 'scheduled')
      const missedUtc = new Date(new Date(firstSess.startsAt).getTime() + 2 * 3600 * 1000 + 60 * 1000);
      await evaluateDueReminders(app.db, missedUtc, mockAdapters);
      assert.equal(sentCalls.length, 3);
      assert.equal(sentCalls[2].title, 'We missed you today');

      // Missed follow-up MUST NOT send if session is completed
      const secondSess = client.sessions[1];
      app.db.prepare("UPDATE sessions SET status = 'completed' WHERE id = ?").run(secondSess.id);
      const s2MissedUtc = new Date(new Date(secondSess.startsAt).getTime() + 2 * 3600 * 1000 + 60 * 1000);
      await evaluateDueReminders(app.db, s2MissedUtc, mockAdapters);
      assert.equal(sentCalls.length, 3, 'Completed session must not trigger missed_followup');

      // Find a non-session day within next 7 days and test rest_day touch at 07:00 IST
      const sessDates = new Set(client.sessions.map((s) => s.localDate));
      let restDate = null;
      for (let i = 1; i <= 7; i++) {
        const candidate = getUserLocalDate('Asia/Kolkata', new Date(Date.now() + i * 86400 * 1000));
        if (!sessDates.has(candidate)) {
          restDate = candidate;
          break;
        }
      }
      if (restDate) {
        const restMorningUtc = new Date(localDateTimeToUtcIso(restDate, '07:00 AM', 'Asia/Kolkata'));
        await evaluateDueReminders(app.db, restMorningUtc, mockAdapters);
        assert.equal(sentCalls.length, 4);
        assert.equal(sentCalls[3].title, 'Rest-day move · 12 min');
      }

      // Dev trigger works in dev, disabled in production
      const devTrig = await fetch(`${base}/api/dev/trigger-reminder?user=${client.id}&kind=streak_save`);
      assert.equal(devTrig.status, 200);
      process.env.NODE_ENV = 'production';
      const prodTrig = await fetch(`${base}/api/dev/trigger-reminder?user=${client.id}&kind=streak_save`);
      assert.equal(prodTrig.status, 404);
      process.env.NODE_ENV = 'development';

      // Admin reminder log & send nudge
      const adminLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      const adminCookies = extractCookies(adminLogin.headers.getSetCookie());
      const logRes = await fetch(`${base}/api/admin/clients/${client.id}/reminders`, {
        headers: { Cookie: cookieHeader(adminCookies) },
      });
      assert.equal(logRes.status, 200);
      assert.ok((await logRes.json()).reminders.length >= 3);
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(remDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 6. Phase 2: Gamification engine (levels, 250/day XP cap, comeback, rest token streak, Monday weekly reset, anti-cheat, safety flags)
  {
    assert.equal(levelFor(0).name, 'Starter');
    assert.equal(levelFor(250).name, 'Mover');
    assert.equal(levelFor(600).name, 'Regular');
    assert.equal(levelFor(1200).name, 'Builder');
    assert.equal(levelFor(15000).name, 'Icon');

    // Streak without vs with Rest Token
    const noGap = computeStreak(
      [
        { activity_date: '2026-12-08', had_checklist: 1 },
        { activity_date: '2026-12-09', had_checklist: 1 },
        { activity_date: '2026-12-10', had_session: 1 },
      ],
      '2026-12-10',
      'Asia/Kolkata'
    );
    assert.equal(noGap.streakCurrent, 3);
    assert.equal(noGap.restTokenAvailable, true);

    // 1-day gap inside same Mon-Sun week -> auto-bridged by Rest Token
    const oneGap = computeStreak(
      [
        { activity_date: '2026-12-08', had_checklist: 1 }, // Tue
        // Wed 2026-12-09 missed -> bridged by rest token
        { activity_date: '2026-12-10', had_checklist: 1 }, // Thu
      ],
      '2026-12-10',
      'Asia/Kolkata'
    );
    assert.equal(oneGap.streakCurrent, 3);
    assert.equal(oneGap.restTokenUsedThisWeek, true);

    // 2-day gap in same week -> resets streak
    const twoGap = computeStreak(
      [
        { activity_date: '2026-12-07', had_checklist: 1 }, // Mon
        // Tue + Wed missed
        { activity_date: '2026-12-10', had_checklist: 1 }, // Thu
      ],
      '2026-12-10',
      'Asia/Kolkata'
    );
    assert.equal(twoGap.streakCurrent, 1);

    // Weekly reset on Monday in IST (Sunday session does NOT count on Monday)
    const sundaySess = [{ localDate: '2026-12-06', status: 'completed' }];
    const monCheck = weeklyProgress(sundaySess, 'Asia/Kolkata', new Date('2026-12-07T06:00:00Z'), 4);
    assert.equal(monCheck.completed, 0, 'Weekly counter must reset on Monday IST');

    // Safety flags
    const paceFlags = computeSafetyFlags(
      {
        measurements: [
          { date: '2026-10-01', weight: 90 },
          { date: '2026-11-05', weight: 82 }, // 8 kg in 5 weeks (>1 kg/wk)
        ],
        lastActiveDate: '2026-11-20',
        joinedAt: '2026-10-01',
        timezone: 'Asia/Kolkata',
      },
      new Date('2026-12-12T06:00:00Z')
    );
    assert.ok(paceFlags.includes('Review pace'));
    assert.ok(paceFlags.includes('Possible disengagement'));

    // Integration: anti-cheat, daily 250 XP cap, clip >=80%, comeback, weekly goal close, admin verification
    const prevEnv = { ...process.env };
    const gamDir = makeTempDir('diksha-gam-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: gamDir, disableScheduler: true });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const signup = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'gam@example.com',
          password: 'GamClientPassword#1',
          consentAccepted: true,
          timezone: 'Asia/Kolkata',
          goals: { startingWeight: 80, targetWeight: 70, weeklySessionsTarget: 4, preferredTime: '07:00 AM' },
          medical: {
            name: 'Gam Client',
            telephone: '9999999911',
            dob: '1994-07-01',
            height: '168 cm',
            emergencyContact: 'EC',
            relationship: 'Friend',
            address: 'Test City',
            phone: '8888888811',
          },
        }),
      });
      const cookies = extractCookies(signup.headers.getSetCookie());
      const client = (await signup.json()).user;
      assert.equal(client.safetyFlags, undefined, 'safetyFlags must never be exposed to client');

      // Anti-cheat: tapping complete without check-in code yields 0 XP & pending_verification
      const noCodeRes = await fetch(`${base}/api/clients/${client.id}/sessions/${client.sessions[0].id}/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({}),
      });
      const noCodeData = await noCodeRes.json();
      assert.equal(noCodeData.session.status, 'pending_verification');
      assert.equal(noCodeData.client.gamification.xp, 100);

      // Clip < 80% awards 0 XP; >= 80% awards 30 XP once/day
      const clipLow = await fetch(`${base}/api/clients/${client.id}/clips/watched`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({ percent: 50 }),
      });
      assert.equal((await clipLow.json()).awarded, 0);

      const clipFull = await fetch(`${base}/api/clients/${client.id}/clips/watched`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({ percent: 95 }),
      });
      assert.equal((await clipFull.json()).awarded, 30);

      const clipDup = await fetch(`${base}/api/clients/${client.id}/clips/watched`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({ percent: 100 }),
      });
      assert.equal((await clipDup.json()).awarded, 0);

      // Admin verifies pending session (+100 XP) -> crosses 250 XP? (100+30+100=230) + measurement (+25) -> crosses 250 (Level 2 Mover)!
      const adminLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      const adminCookies = extractCookies(adminLogin.headers.getSetCookie());

      const queueRes = await fetch(`${base}/api/admin/sessions/verification-queue`, {
        headers: { Cookie: cookieHeader(adminCookies) },
      });
      assert.equal(queueRes.status, 200);
      assert.ok((await queueRes.json()).sessions.some((s) => s.id === client.sessions[0].id));

      await fetch(`${base}/api/admin/sessions/${client.sessions[0].id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(adminCookies),
          'X-CSRF-Token': adminCookies.diksha_csrf,
        },
        body: JSON.stringify({ status: 'completed' }),
      });

      const measLvl = await fetch(`${base}/api/clients/${client.id}/measurements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({ weight: 79.4 }),
      });
      const measData = await measLvl.json();
      assert.equal(measData.levelUp.to, 2);
      assert.equal(measData.levelUp.levelName, 'Mover');

      // Daily XP cap test (cannot exceed 250 XP on same day)
      const capTry = await awardXp(app.db, client.id, {
        amount: 200,
        reason: 'bonus_test',
        refId: 'cap-test-1',
        eventDate: getUserLocalDate('Asia/Kolkata'),
      });
      assert.equal(capTry.awarded, 0, 'Daily cap of 250 XP must block further XP today');

      // Hide weight numbers toggle
      const hideRes = await fetch(`${base}/api/clients/${client.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({ hideWeightNumbers: true }),
      });
      assert.equal((await hideRes.json()).client.gamification.hideWeightNumbers, true);
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(gamDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 7. Phase 3: 40+ badges, every badge has SVG icon file, persistence (earn -> untick -> still earned)
  {
    assert.ok(BADGE_CATALOG.length >= 40, `Expected >=40 badges, got ${BADGE_CATALOG.length}`);
    for (const b of BADGE_CATALOG) {
      const svgPath = path.join(__dirname, '..', 'public', 'icons', 'badges', `${b.icon_name}.svg`);
      assert.ok(fs.existsSync(svgPath), `Missing SVG icon file for badge ${b.id}: ${svgPath}`);
    }

    const prevEnv = { ...process.env };
    const bdgDir = makeTempDir('diksha-bdg-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: bdgDir, disableScheduler: true });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const dbBadgeCount = app.db.prepare('SELECT COUNT(*) AS cnt FROM badges WHERE deleted_at IS NULL').get().cnt;
      assert.ok(dbBadgeCount >= 40);

      const signup = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'badges@example.com',
          password: 'BadgeClientPassword#1',
          consentAccepted: true,
          timezone: 'Asia/Kolkata',
          goals: { startingWeight: 75, targetWeight: 68, weeklySessionsTarget: 4, preferredTime: '07:00 AM' },
          medical: {
            name: 'Badge Tester',
            telephone: '9999999922',
            dob: '1993-02-14',
            height: '165 cm',
            emergencyContact: 'EC',
            relationship: 'Spouse',
            address: 'Test City',
            phone: '8888888822',
          },
        }),
      });
      const cookies = extractCookies(signup.headers.getSetCookie());
      const client = (await signup.json()).user;
      assert.ok(client.badges.length >= 40);
      assert.equal(client.badges.find((b) => b.id === 'profile-complete')?.earned, true);
      assert.equal(client.badges.find((b) => b.id === 'first-measure')?.earned, true);

      // Tick all 5 checklist items to unlock clean-sweep-1
      let lastRes;
      for (const item of client.dailyChecklist) {
        lastRes = await fetch(`${base}/api/clients/${client.id}/checklist/toggle`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookieHeader(cookies),
            'X-CSRF-Token': cookies.diksha_csrf,
          },
          body: JSON.stringify({ itemId: item.id }),
        });
      }
      const afterAll = (await lastRes.json()).client;
      const sweepBadge = afterAll.badges.find((b) => b.id === 'clean-sweep-1');
      assert.equal(sweepBadge?.earned, true);
      assert.ok(sweepBadge?.earnedAt);

      // Untick one item -> clean-sweep-1 MUST remain earned in user_badges!
      const untickRes = await fetch(`${base}/api/clients/${client.id}/checklist/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader(cookies),
          'X-CSRF-Token': cookies.diksha_csrf,
        },
        body: JSON.stringify({ itemId: 'chk-water' }),
      });
      const afterUntick = (await untickRes.json()).client;
      assert.equal(afterUntick.badges.find((b) => b.id === 'clean-sweep-1')?.earned, true, 'Earned badges must persist after untick');
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(bdgDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 8. Phase 4: Leaderboards (opt-in privacy, consistency score, tie-breaks, 14d inactive pause, leave removal, challenges, Client of the Week consent)
  {
    const prevEnv = { ...process.env };
    const lbDir = makeTempDir('diksha-lb-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: lbDir, disableScheduler: true });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const makeClient = async (email, name, consentPublic = false) => {
        const res = await fetch(`${base}/api/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password: 'LeaderboardPass#123',
            consentAccepted: true,
            consentPublic,
            timezone: 'Asia/Kolkata',
            goals: { startingWeight: 80, targetWeight: 70, weeklySessionsTarget: 4, preferredTime: '07:00 AM' },
            medical: {
              name,
              telephone: '9999999933',
              dob: '1995-03-03',
              height: '166 cm',
              emergencyContact: 'EC',
              relationship: 'Sibling',
              address: 'Test City',
              phone: '8888888833',
            },
          }),
        });
        return { cookies: extractCookies(res.headers.getSetCookie()), user: (await res.json()).user };
      };

      const c1 = await makeClient('lb1@example.com', 'Private Real Name One', true);
      const c2 = await makeClient('lb2@example.com', 'Private Real Name Two', false);

      // Default opt-in is false -> empty top10
      const lbInit = await (await fetch(`${base}/api/clients/${c1.user.id}/leaderboard?board=week`, {
        headers: { Cookie: cookieHeader(c1.cookies) },
      })).json();
      assert.equal(lbInit.top10.length, 0);
      assert.equal(lbInit.viewerStatus.optedIn, false);

      // Both verify email and opt in with aliases
      app.db.prepare('UPDATE users SET email_verified = 1 WHERE id IN (?, ?)').run(c1.user.id, c2.user.id);
      await fetch(`${base}/api/clients/${c1.user.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(c1.cookies), 'X-CSRF-Token': c1.cookies.diksha_csrf },
        body: JSON.stringify({ leaderboardOptIn: true, displayAlias: 'IronAlpha' }),
      });
      await fetch(`${base}/api/clients/${c2.user.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(c2.cookies), 'X-CSRF-Token': c2.cookies.diksha_csrf },
        body: JSON.stringify({ leaderboardOptIn: true, displayAlias: 'SteadyBeta' }),
      });

      // Give c2 a completed session this week so c2 outranks c1; verify tie-break & privacy (no real names or weights!)
      app.db.prepare("UPDATE sessions SET status = 'completed', starts_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        c2.user.sessions[0].id
      );
      await recalculateLeaderboards(app.db);

      const lbAfter = await (await fetch(`${base}/api/clients/${c1.user.id}/leaderboard?board=week`, {
        headers: { Cookie: cookieHeader(c1.cookies) },
      })).json();
      assert.equal(lbAfter.top10.length, 2);
      assert.equal(lbAfter.top10[0].alias, 'SteadyBeta');
      assert.equal(lbAfter.top10[1].alias, 'IronAlpha');
      assert.match(lbAfter.viewerStatus.summaryLine, /^You are #2/);
      // Never expose real name or weight
      const serialized = JSON.stringify(lbAfter);
      assert.equal(serialized.includes('Private Real Name'), false);
      assert.equal(serialized.includes('startingWeight'), false);

      // 14+ days inactive drops to paused
      const oldDate = '2026-01-01';
      app.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2026-01-01T00:00:00.000Z', c1.user.id);
      app.db.prepare('UPDATE client_profiles SET last_active_date = ? WHERE user_id = ?').run(oldDate, c1.user.id);
      await recalculateLeaderboards(app.db);
      const lbPaused = await (await fetch(`${base}/api/clients/${c1.user.id}/leaderboard?board=week`, {
        headers: { Cookie: cookieHeader(c1.cookies) },
      })).json();
      assert.equal(lbPaused.top10.length, 1);
      assert.equal(lbPaused.viewerStatus.paused, true);

      // Leave leaderboard removes snapshots
      await fetch(`${base}/api/clients/${c2.user.id}/leaderboard/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(c2.cookies), 'X-CSRF-Token': c2.cookies.diksha_csrf },
        body: JSON.stringify({}),
      });
      const snapCnt = app.db.prepare('SELECT COUNT(*) AS cnt FROM leaderboard_snapshots WHERE client_id = ?').get(c2.user.id).cnt;
      assert.equal(snapCnt, 0);

      // Challenges join
      const chList = await (await fetch(`${base}/api/clients/${c1.user.id}/challenges`, {
        headers: { Cookie: cookieHeader(c1.cookies) },
      })).json();
      assert.ok(chList.challenges.length >= 2);
      const chJoin = await fetch(`${base}/api/clients/${c1.user.id}/challenges/${chList.challenges[0].id}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(c1.cookies), 'X-CSRF-Token': c1.cookies.diksha_csrf },
        body: JSON.stringify({}),
      });
      assert.equal(chJoin.status, 200);

      // Admin leaderboard & Client of the Week consent check
      const adminLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      const adminCookies = extractCookies(adminLogin.headers.getSetCookie());

      const adLb = await fetch(`${base}/api/admin/leaderboard`, { headers: { Cookie: cookieHeader(adminCookies) } });
      assert.equal(adLb.status, 200);
      assert.equal((await adLb.json()).ranked.length, 2);

      // c2 has consentPublic=false -> 400; c1 has consentPublic=true -> 200
      const cotwFail = await fetch(`${base}/api/admin/client-of-the-week`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(adminCookies), 'X-CSRF-Token': adminCookies.diksha_csrf },
        body: JSON.stringify({ clientId: c2.user.id }),
      });
      assert.equal(cotwFail.status, 400);

      const cotwOk = await fetch(`${base}/api/admin/client-of-the-week`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(adminCookies), 'X-CSRF-Token': adminCookies.diksha_csrf },
        body: JSON.stringify({ clientId: c1.user.id }),
      });
      assert.equal(cotwOk.status, 200);
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(lbDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 9. Phase 5: 5-tab mobile-first Dashboard UX + strict monochrome palette check
  {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    for (const id of ['client-pane-today', 'client-pane-progress', 'client-pane-trophies', 'client-pane-leaderboard', 'client-pane-profile', 'client-desktop-tabs', 'client-mobile-tabs']) {
      assert.ok(html.includes(id), `Expected Phase 5 element #${id} in index.html`);
    }
    const css =
      fs.readFileSync(path.join(__dirname, '..', 'public', 'styles.css'), 'utf8') +
      '\n' +
      fs.readFileSync(path.join(__dirname, '..', 'public', 'styles-app.css'), 'utf8');
    assert.ok(css.includes(':focus-visible'));
    assert.ok(css.includes('.mobile-bottom-tabs'));
    // Verify every hex color in CSS is strictly grayscale (R === G === B)
    const hexMatches = css.match(/#[0-9a-fA-F]{3,6}\b/g) || [];
    for (const hex of hexMatches) {
      const h = hex.slice(1);
      if (h.length === 3) {
        assert.ok(h[0] === h[1] && h[1] === h[2], `Non-monochrome hex in styles.css: ${hex}`);
      } else if (h.length === 6) {
        assert.ok(h.slice(0, 2).toLowerCase() === h.slice(2, 4).toLowerCase() && h.slice(2, 4).toLowerCase() === h.slice(4, 6).toLowerCase(), `Non-monochrome hex in styles.css: ${hex}`);
      }
    }
  }

  // 10. Phase 7: Checklist daily reset, session idempotency, leaderboard tie-breaks & month board, timezone offset, full-repo B&W check
  {
    const prevEnv = { ...process.env };
    const p7Dir = makeTempDir('diksha-p7-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: p7Dir, disableScheduler: true });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const makeUser = async (email, name, tz) => {
        const res = await fetch(`${base}/api/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password: 'Phase7Password#123',
            consentAccepted: true,
            timezone: tz,
            goals: { startingWeight: 70, targetWeight: 64, weeklySessionsTarget: 4, preferredTime: '07:00 AM' },
            medical: {
              name,
              telephone: '9999999944',
              dob: '1995-08-08',
              height: '165 cm',
              emergencyContact: 'EC',
              relationship: 'Sibling',
              address: 'Test City',
              phone: '8888888844',
            },
          }),
        });
        return { cookies: extractCookies(res.headers.getSetCookie()), user: (await res.json()).user };
      };

      const u1 = await makeUser('p7a@example.com', 'User Earlier', 'Asia/Kolkata');
      const u2 = await makeUser('p7b@example.com', 'User Later', 'UTC');

      // Checklist daily reset: yesterday's log does NOT mark today's checklist as done
      app.db.prepare('INSERT INTO checklist_logs (client_id, item_id, log_date, done_at) VALUES (?, ?, ?, ?)').run(
        u1.user.id,
        'chk-water',
        '2025-01-01',
        '2025-01-01T08:00:00.000Z'
      );
      const me1 = await (await fetch(`${base}/api/me`, { headers: { Cookie: cookieHeader(u1.cookies) } })).json();
      assert.equal(me1.user.dailyChecklist.every((c) => c.done === false), true, 'Checklist must reset daily');

      // Session generation idempotency (UNIQUE(client_id, starts_at))
      const countBefore = app.db.prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE client_id = ?').get(u1.user.id).cnt;
      await generateUpcomingSessions(app.db, u1.user.id, u1.user.recurringPlan, 'Asia/Kolkata', 8);
      const countAfter = app.db.prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE client_id = ?').get(u1.user.id).cnt;
      assert.equal(countAfter, countBefore);

      // Leaderboard tie-breaks (same consistency score -> higher streak wins; equal streak -> earlier join wins) + Month board
      app.db.prepare('UPDATE users SET email_verified = 1 WHERE id IN (?, ?)').run(u1.user.id, u2.user.id);
      await fetch(`${base}/api/clients/${u1.user.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(u1.cookies), 'X-CSRF-Token': u1.cookies.diksha_csrf },
        body: JSON.stringify({ leaderboardOptIn: true, displayAlias: 'EarlyBirdA' }),
      });
      await fetch(`${base}/api/clients/${u2.user.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(u2.cookies), 'X-CSRF-Token': u2.cookies.diksha_csrf },
        body: JSON.stringify({ leaderboardOptIn: true, displayAlias: 'LatecomerB' }),
      });
      const todayIst = getUserLocalDate('Asia/Kolkata');
      app.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2026-01-01T00:00:00.000Z', u1.user.id);
      app.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run('2026-02-01T00:00:00.000Z', u2.user.id);
      app.db.prepare('UPDATE client_profiles SET last_active_date = ? WHERE user_id IN (?, ?)').run(todayIst, u1.user.id, u2.user.id);
      await recalculateLeaderboards(app.db);

      const monthBoard = await (await fetch(`${base}/api/clients/${u1.user.id}/leaderboard?board=month`, {
        headers: { Cookie: cookieHeader(u1.cookies) },
      })).json();
      assert.equal(monthBoard.top10.length, 2);
      assert.equal(monthBoard.top10[0].alias, 'EarlyBirdA', 'Tie must break by earlier join when scores & streaks match');

      // Timezone reminder check on rest day: 07:00 UTC triggers u2 (UTC 07:00), NOT u1 (IST 12:30)
      app.db.prepare('DELETE FROM sessions WHERE client_id IN (?, ?)').run(u1.user.id, u2.user.id);
      const utcSent = [];
      const utcDay = getUserLocalDate('UTC');
      app.db.prepare("UPDATE reminder_preferences SET rest_day_nudge = 1, channel = 'email', email_enabled = 1 WHERE client_id IN (?, ?)").run(u1.user.id, u2.user.id);
      const sevenAmUtc = new Date(`${utcDay}T07:00:00.000Z`);
      await evaluateDueReminders(app.db, sevenAmUtc, {
        quote: { text: 'Focus' },
        sendEmail: async (p) => { utcSent.push(p.to); return { ok: true }; },
      });
      assert.ok(utcSent.includes('p7b@example.com'));
      assert.equal(utcSent.includes('p7a@example.com'), false, 'IST client must not receive 07:00 reminder at 07:00 UTC');

      // Monochrome hex check across all public HTML, JS, CSS, and SVG files
      const checkMonoHex = (text, fileLabel) => {
        const matches = text.match(/#[0-9a-fA-F]{3,6}\b/g) || [];
        for (const hex of matches) {
          const h = hex.slice(1);
          if (h.length === 3) {
            assert.ok(h[0] === h[1] && h[1] === h[2], `Non-monochrome hex ${hex} in ${fileLabel}`);
          } else if (h.length === 6) {
            assert.ok(
              h.slice(0, 2).toLowerCase() === h.slice(2, 4).toLowerCase() &&
                h.slice(2, 4).toLowerCase() === h.slice(4, 6).toLowerCase(),
              `Non-monochrome hex ${hex} in ${fileLabel}`
            );
          }
        }
      };
      for (const f of [
        'index.html',
        'offline.html',
        'styles.css',
        'styles-app.css',
        'app.js',
        'share-card.js',
        'motion.js',
        'js/core.js',
        'js/landing.js',
        'js/auth.js',
        'js/client-app.js',
        'js/admin-app.js',
        'js/weight-chart.js',
      ]) {
        checkMonoHex(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), f);
      }
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(p7Dir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 10. Serverless & Postgres adapter readiness (toPostgresSql, /api/cron/reminders auth, api/index.js handler)
  {
    assert.equal(
      toPostgresSql("SELECT * FROM users WHERE email = ? AND note = 'why?' AND role = ?"),
      "SELECT * FROM users WHERE email = $1 AND note = 'why?' AND role = $2"
    );

    const prevEnv = { ...process.env };
    const slDir = makeTempDir('diksha-sl-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.DATA_DIR = slDir;
    process.env.CRON_SECRET = 'cron-test-secret-xyz';

    const app = await createApp({ dataDir: slDir, disableScheduler: true, cronSecret: 'cron-test-secret-xyz' });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const unauthCron = await fetch(`${base}/api/cron/reminders`);
      assert.equal(unauthCron.status, 401);

      const okCron = await fetch(`${base}/api/cron/reminders`, {
        headers: { Authorization: 'Bearer cron-test-secret-xyz' },
      });
      assert.equal(okCron.status, 200);
      const cronJson = await okCron.json();
      assert.equal(cronJson.ok, true);
      assert.equal(cronJson.dialect, 'sqlite');

      // Direct root handler invocation (server.js default export for Vercel Node preset)
      const rootServerHandler = require('../server.js');
      assert.equal(typeof rootServerHandler, 'function');
      let rootStatus = 0;
      let rootBody = '';
      await rootServerHandler(
        { url: '/api/health', method: 'GET', headers: { host: 'localhost' } },
        {
          writeHead(status) { rootStatus = status; },
          end(chunk) { rootBody = String(chunk || ''); },
        }
      );
      assert.equal(rootStatus, 200);
      assert.equal(JSON.parse(rootBody).ok, true);
      await rootServerHandler.resetServerlessAppForTests();

      // Direct serverless handler invocation (api/index.js)
      const { resetAppForTests } = require('../api/_app.js');
      const vercelHandler = require('../api/index.js');
      let resStatus = 0;
      let resBody = '';
      const mockReq = {
        url: '/api/health',
        method: 'GET',
        headers: { host: 'localhost' },
      };
      const mockRes = {
        writeHead(status) { resStatus = status; },
        end(chunk) { resBody = String(chunk || ''); },
      };
      await vercelHandler(mockReq, mockRes);
      assert.equal(resStatus, 200);
      const health = JSON.parse(resBody);
      assert.equal(health.ok, true);
      assert.equal(health.dialect, 'sqlite');
      await resetAppForTests();
    } finally {
      app.server.close();
      await app.db.close();
      fs.rmSync(slDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 11. v3 Phase 1: Simplified 5-section landing, zero dev jargon, no JetBrains Mono, mobile chrome
  {
    const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
    for (const id of ['bm-hero', 'meet-diksha', 'how-it-works', 'public-results-section', 'consult', 'mobile-menu-btn', 'mobile-nav-sheet', 'mobile-sticky-cta', 'login-pw-toggle']) {
      assert.ok(html.includes(id), `Expected Phase 1 v3 element #${id} in index.html`);
    }
    assert.equal(html.includes('JetBrains Mono'), false, 'JetBrains Mono should be removed from public index.html');
    assert.equal(html.includes('Diksha Admin'), false, 'Public nav must not show Diksha Admin link');
    assert.equal(html.includes('Medical-First'), false, 'No Medical-First dev jargon on landing');
    assert.equal(html.includes('Individual Client Excel'), false, 'No Excel jargon on landing');
    assert.equal(html.includes('Private Health Ledger'), false, 'Sign-in screen must not have marketing panel');
    assert.ok(html.includes('Your health data is private.'), 'Expected privacy note below login form');

    // v3 Phase 2: Tiered motion checks
    assert.equal(html.includes('feGaussianBlur'), false, 'Animated SVG feGaussianBlur filters must be removed');
    assert.equal(html.includes('gsap.min.js'), false, 'GSAP must not be eagerly loaded in initial HTML head');
    const motionJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'motion.js'), 'utf8');
    assert.ok(motionJs.includes('detectMotionTier'));
    assert.ok(motionJs.includes('IntersectionObserver'));
    assert.ok(motionJs.includes('saveData'));
    assert.ok(motionJs.includes('deviceMemory'));

    // v3 Phase 3 HTML markup & balanced <main> landmarks
    assert.equal(html.match(/<main\b/g)?.length, html.match(/<\/main>/g)?.length, 'Balanced <main> landmarks required');
    for (const id of ['cd-finish-healthcheck-card', 'onboarding-wizard-modal', 'hc-question-stage', 'su-pw-toggle', 'su-pw-strength']) {
      assert.ok(html.includes(id), `Expected Phase 3 element #${id} in index.html`);
    }

    // v3 Phase 4: One-thing-per-screen client UI + mobile Admin cards + optimistic haptic
    assert.equal((html.match(/id="cd-daily-quote"/g) || []).length, 1, 'Expected single #cd-daily-quote in Today tab');
    for (const id of ['btn-checklist-see-all', 'log-today-fab', 'cd-meas-details-list', 'cd-inline-trophy-filters', 'ranks-seg-board', 'cd-lb-podium', 'ad-mobile-cards']) {
      assert.ok(html.includes(id), `Expected Phase 4 element #${id} in index.html`);
    }
    const clientJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'client-app.js'), 'utf8');
    const adminJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'admin-app.js'), 'utf8');
    assert.ok(clientJs.includes('navigator.vibrate'), 'Expected subtle haptic feedback in client-app.js');
    assert.ok(adminJs.includes('ad-mobile-cards'), 'Expected mobile admin card renderer in admin-app.js');
    assert.equal(clientJs.includes('JetBrains Mono'), false, 'JetBrains Mono should be removed');

    // Zero invented facts, admin wording cleanup, and quotes attribution check
    for (const forbidden of ['Verma', 'ACE Certified', 'Corrective Exercise Specialist', '6+ Years', 'Pune', 'ANTI-CHEAT', 'Individual .xlsx Ready', 'DOSSIER', 'dossiers']) {
      assert.equal(html.includes(forbidden), false, `Forbidden copy "${forbidden}" must not appear in index.html`);
    }
    assert.ok(html.includes('<!-- TODO:'), 'Expected visible TODO placeholder comment for coach details');
    const quotesArr = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'quotes.json'), 'utf8'));
    for (const q of quotesArr) {
      assert.equal(q.author.includes('Verma'), false);
      assert.equal(q.author.includes('Diksha'), false);
      assert.equal(q.text.includes('Diksha'), false);
    }

    // Cache-busting consistency + SPA rewrites + WhatsApp default hidden
    const coreJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8');
    const swJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'service-worker.js'), 'utf8');
    const verMatch = coreJs.match(/ASSET_VERSION\s*=\s*'([^']+)'/);
    assert.ok(verMatch, 'Expected ASSET_VERSION in core.js');
    const assetV = verMatch[1];
    assert.ok(html.includes(`/app.js?v=${assetV}`), `index.html should load app.js?v=${assetV}`);
    assert.ok(swJs.includes(`diksha-shell-v${assetV}`), `service-worker.js should use diksha-shell-v${assetV}`);
    assert.ok(html.includes('id="whatsapp-cta-btn"') && html.includes('btn-outline-light hidden'), 'WhatsApp CTA must start hidden');
    const hintJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'route-hint.js'), 'utf8');
    assert.ok(hintJs.includes("'/join'") && hintJs.includes("'/app/'"), 'route-hint.js must recognize /join and /app/*');
    const vercelJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
    const rewriteSources = (vercelJson.rewrites || []).map((r) => r.source);
    for (const s of ['/login', '/join', '/app', '/app/:path*', '/admin']) {
      assert.ok(rewriteSources.includes(s), `vercel.json missing SPA rewrite for ${s}`);
    }

    // v3 Phase 5: Split bundles, self-hosted fonts, no CDN Chart.js, offline & SW checks
    assert.equal(html.includes('fonts.googleapis.com'), false, 'External Google Fonts link must be removed');
    assert.equal(html.includes('chart.umd.min.js'), false, 'CDN Chart.js must be removed');
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'fonts', 'plus-jakarta-sans-latin.woff2')));
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'fonts', 'instrument-serif-latin.woff2')));
    const offHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'offline.html'), 'utf8');
    assert.ok(offHtml.includes("You're offline. Today's session and clip link are saved."));
    assert.ok(swJs.includes("url.pathname.startsWith('/api/')"));
  }

  // 12. v3 Phase 3: Progressive 5-step onboarding API + lock after consent
  {
    const prevEnv = { ...process.env };
    const obDir = makeTempDir('diksha-ob-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const app = await createApp({ dataDir: obDir, disableScheduler: true });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // Step 1: Quick signup creates account cleanly with healthCheckComplete=false
      const su = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quickSignup: true,
          name: 'Meera Nair',
          email: 'meera@example.com',
          password: 'MeeraStrongPassword#9',
          timezone: 'Asia/Kolkata',
        }),
      });
      assert.equal(su.status, 201);
      const suCookies = extractCookies(su.headers.getSetCookie());
      const suJson = await su.json();
      const cid = suJson.user.id;
      assert.equal(suJson.user.healthCheckComplete, false);
      assert.equal(suJson.user.onboardingStep, 2);
      assert.equal(suJson.user.gamification.xp, 0);

      // Step 2 + 3 autosave via /onboarding
      const s2 = await fetch(`${base}/api/clients/${cid}/onboarding`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(suCookies), 'X-CSRF-Token': suCookies.diksha_csrf },
        body: JSON.stringify({
          onboardingStep: 4,
          goals: { primaryGoal: 'Strength & Muscle Building', startingWeight: 72, targetWeight: 66, preferredTime: '06:00 AM' },
          medical: {
            telephone: '9820011223',
            dob: '1994-03-15',
            height: '162 cm',
            address: 'Neighborhood A',
            emergencyContact: 'Rohan Nair',
            relationship: 'Spouse',
            phone: '9820011224',
          },
        }),
      });
      assert.equal(s2.status, 200);
      const s2Json = await s2.json();
      assert.equal(s2Json.client.goals.startingWeight, 72);
      assert.equal(s2Json.client.goals.targetWeight, 66);
      assert.equal(s2Json.client.healthCheckComplete, false);

      // Step 4 + 5 Consent completes onboarding, derives needsClearance, awards +100 XP, and locks /onboarding
      const s5 = await fetch(`${base}/api/clients/${cid}/onboarding`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(suCookies), 'X-CSRF-Token': suCookies.diksha_csrf },
        body: JSON.stringify({
          onboardingStep: 5,
          consentAccepted: true,
          consentPublic: false,
          medical: { highBloodPressure: 'Yes', smoke: 'No' },
        }),
      });
      assert.equal(s5.status, 200);
      const s5Json = await s5.json();
      assert.equal(s5Json.client.healthCheckComplete, true);
      assert.equal(s5Json.client.needsClearance, true);
      assert.equal(s5Json.client.gamification.xp, 100);

      // Trying to tamper via /onboarding after completion returns 403
      const lockedRes = await fetch(`${base}/api/clients/${cid}/onboarding`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(suCookies), 'X-CSRF-Token': suCookies.diksha_csrf },
        body: JSON.stringify({ goals: { targetWeight: 45 } }),
      });
      assert.equal(lockedRes.status, 403);

      // Phase 5 Server-Timing, Cache-Control, and RUM beacon
      const rootPage = await fetch(`${base}/`);
      assert.equal(rootPage.status, 200);
      assert.ok(rootPage.headers.get('server-timing')?.includes('app;dur='));
      assert.equal(rootPage.headers.get('cache-control'), 'no-cache');

      const fontRes = await fetch(`${base}/fonts/plus-jakarta-sans-latin.woff2`);
      assert.equal(fontRes.status, 200);
      assert.equal(fontRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');

      const rumRes = await fetch(`${base}/api/rum`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ route: '/', lcp: 1120, inp: 35, cls: 0 }),
      });
      assert.equal(rumRes.status, 204);

      // 5-minute reminder cadence idempotency in Asia/Kolkata (morning, pre-session, missed-session)
      const istSid = `sess-ist-${Date.now()}`;
      const istEmail = `ist5m.${Date.now()}@example.com`;
      const istSu = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quickSignup: true,
          name: 'IST FiveMin',
          email: istEmail,
          password: 'IstPassword#2026!',
          timezone: 'Asia/Kolkata',
        }),
      });
      assert.equal(istSu.status, 201);
      const istCid = (await istSu.json()).user.id;
      app.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(istCid);
      const istCookies = extractCookies(istSu.headers.getSetCookie());
      await fetch(`${base}/api/clients/${istCid}/reminder-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(istCookies), 'X-CSRF-Token': istCookies.diksha_csrf },
        body: JSON.stringify({
          channel: 'email',
          pushEnabled: false,
          emailEnabled: true,
          morningTime: '07:00',
          preSessionEnabled: true,
          preSessionMin: 60,
          restDayNudge: false,
          streakNudge: false,
          quietStart: '22:00',
          quietEnd: '06:00',
        }),
      });

      // Replace sessions with one known IST session at 2026-12-14 18:30 IST (13:00Z)
      app.db.prepare('DELETE FROM sessions WHERE client_id = ?').run(istCid);
      app.db.prepare(
        `INSERT INTO sessions (id, client_id, title, starts_at, duration_min, status, plan_json, location, created_at)
         VALUES (?, ?, 'Upper Strength', '2026-12-14T13:00:00.000Z', 45, 'scheduled', '{}', 'Studio', ?)`
      ).run(istSid, istCid, new Date().toISOString());

      const sentEvents = [];
      const mockEmail = async (p) => { if (p.to === istEmail) sentEvents.push(p.title); return { ok: true }; };

      // 07:00 IST (01:30Z) sends morning once; 07:05 IST (01:35Z) dedupes under production cadence
      const r0700 = await evaluateDueReminders(app.db, new Date('2026-12-14T01:30:00.000Z'), { sendEmail: mockEmail });
      assert.ok(r0700.some((x) => x.clientId === istCid && x.kind === 'session_morning' && x.sent === true));
      const r0705 = await evaluateDueReminders(app.db, new Date('2026-12-14T01:35:00.000Z'), { sendEmail: mockEmail });
      assert.ok(r0705.some((x) => x.clientId === istCid && x.kind === 'session_morning' && x.skipped === 'deduped'));

      // 17:30 IST (12:00Z, 60 min prior) sends pre-session once; 17:35 IST (12:05Z) dedupes
      const r1730 = await evaluateDueReminders(app.db, new Date('2026-12-14T12:00:00.000Z'), { sendEmail: mockEmail });
      assert.ok(r1730.some((x) => x.clientId === istCid && x.kind === 'session_pre' && x.sent === true));
      const r1735 = await evaluateDueReminders(app.db, new Date('2026-12-14T12:05:00.000Z'), { sendEmail: mockEmail });
      assert.ok(r1735.some((x) => x.clientId === istCid && x.kind === 'session_pre' && x.skipped === 'deduped'));

      // 20:30 IST (15:00Z, 2h after scheduled) sends missed-session once; 20:35 IST (15:05Z) dedupes
      const r2030 = await evaluateDueReminders(app.db, new Date('2026-12-14T15:00:00.000Z'), { sendEmail: mockEmail });
      assert.ok(r2030.some((x) => x.clientId === istCid && x.kind === 'missed_followup' && x.sent === true));
      const r2035 = await evaluateDueReminders(app.db, new Date('2026-12-14T15:05:00.000Z'), { sendEmail: mockEmail });
      assert.ok(r2035.some((x) => x.clientId === istCid && x.kind === 'missed_followup' && x.skipped === 'deduped'));

      assert.equal(sentEvents.length, 3, 'Expected exactly 3 emails (morning, pre, missed) across six 5-minute ticks');

      // TRAINER_WHATSAPP unset vs set behavior in /api/public/showcase and /api/me
      delete process.env.TRAINER_WHATSAPP;
      const pubNoWa = await (await fetch(`${base}/api/public/showcase`)).json();
      assert.equal(pubNoWa.trainerWhatsapp, '');
      const meNoWa = await (await fetch(`${base}/api/me`, { headers: { Cookie: cookieHeader(istCookies) } })).json();
      assert.equal(meNoWa.user.trainerWhatsAppLink, '');

      process.env.TRAINER_WHATSAPP = '+91 7715883990';
      const pubWithWa = await (await fetch(`${base}/api/public/showcase`)).json();
      assert.equal(pubWithWa.trainerWhatsapp, '+91 7715883990');
      const meWithWa = await (await fetch(`${base}/api/me`, { headers: { Cookie: cookieHeader(istCookies) } })).json();
      assert.ok(meWithWa.user.trainerWhatsAppLink.startsWith('https://wa.me/917715883990?text='));

      // Non-admin 403 + admin 200 on both /excel and /export-excel alias
      const nonAdm1 = await fetch(`${base}/api/admin/clients/${istCid}/excel`, { headers: { Cookie: cookieHeader(istCookies) } });
      assert.equal(nonAdm1.status, 403);
      const nonAdm2 = await fetch(`${base}/api/admin/clients/${istCid}/export-excel`, { headers: { Cookie: cookieHeader(istCookies) } });
      assert.equal(nonAdm2.status, 403);

      const admLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      assert.equal(admLogin.status, 200);
      const admCookies = extractCookies(admLogin.headers.getSetCookie());
      for (const suffix of ['excel', 'export-excel']) {
        const expRes = await fetch(`${base}/api/admin/clients/${istCid}/${suffix}`, { headers: { Cookie: cookieHeader(admCookies) } });
        assert.equal(expRes.status, 200, `Expected 200 on /${suffix}`);
        const cd = expRes.headers.get('content-disposition') || '';
        assert.match(cd, /^attachment; filename="[^"]+_\d{4}-\d{2}-\d{2}\.xlsx"$/);
      }
    } finally {
      app.server.closeAllConnections?.();
      app.server.close();
      await app.db.close();
      fs.rmSync(obDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 13. Frontend API route audit against server.js route table
  {
    const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const exactPaths = new Set();
    for (const m of serverSrc.matchAll(/pathname\s*===\s*'(\/api\/[^']+)'/g)) {
      exactPaths.add(m[1]);
    }
    const regexRoutes = [];
    for (const m of serverSrc.matchAll(/pathname\.match\(\/((?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\[\n])+)\/\)/g)) {
      regexRoutes.push(new RegExp(m[1]));
    }
    const clientSubExact = new Set();
    for (const m of serverSrc.matchAll(/subRoute\s*===\s*'([^']*)'/g)) {
      clientSubExact.add(m[1]);
    }
    const clientSubRegex = [];
    for (const m of serverSrc.matchAll(/subRoute\.match\(\/((?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\[\n])+)\/\)/g)) {
      clientSubRegex.push(new RegExp(m[1]));
    }

    const publicDir = path.join(__dirname, '..', 'public');
    const jsFiles = [
      path.join(publicDir, 'app.js'),
      path.join(publicDir, 'motion.js'),
      ...fs.readdirSync(path.join(publicDir, 'js')).map((f) => path.join(publicDir, 'js', f)),
    ];

    const missing = [];
    for (const file of jsFiles) {
      const src = fs.readFileSync(file, 'utf8');
      for (const m of src.matchAll(/(?:api|fetch|sendBeacon)\(\s*([`'"])(\/api\/[^`'"\n]+)\1|\.href\s*=\s*([`'"])(\/api\/[^`'"\n]+)\3/g)) {
        const rawUrl = m[2] || m[4];
        const normalized = rawUrl.replace(/\$\{[^}]+\}/g, 'sample-id').split('?')[0];
        let matched = exactPaths.has(normalized) || regexRoutes.some((re) => re.test(normalized));
        if (!matched) {
          const cm = normalized.match(/^\/api\/clients\/([^/]+)(?:\/(.*))?$/);
          if (cm) {
            const sub = cm[2] || '';
            matched = clientSubExact.has(sub) || clientSubRegex.some((re) => re.test(sub));
          }
        }
        if (!matched) {
          missing.push(`${path.relative(publicDir, file)} -> ${rawUrl}`);
        }
      }
    }
    assert.deepEqual(missing, [], `Frontend references unknown server API routes: ${missing.join(', ')}`);
  }

  // 14. Leads intake, spam checks, instant email+push notifications, CSV escaping, retry & 403
  {
    const prevEnv = { ...process.env };
    const leadDir = makeTempDir('diksha-leads-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.SITE_URL = 'https://diksha-fitness.vercel.app';

    let emailCalls = [];
    let pushCalls = [];
    let forceNotifyFail = false;

    const app = await createApp({
      dataDir: leadDir,
      disableScheduler: true,
      cronSecret: 'test-cron-secret',
      leadNotifyAdapters: {
        sendEmail: async (msg) => {
          if (forceNotifyFail) return { ok: false, error: 'Simulated email outage' };
          emailCalls.push(msg);
          return { ok: true };
        },
        sendPush: async (sub, payload) => {
          if (forceNotifyFail) return { ok: false, error: 'Simulated push outage' };
          pushCalls.push({ sub, payload });
          return { ok: true };
        },
      },
    });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // Login admin and subscribe a push endpoint so pushCalls fire too
      const admLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      assert.equal(admLogin.status, 200);
      const admCookies = extractCookies(admLogin.headers.getSetCookie());
      const admSubRes = await fetch(`${base}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
        body: JSON.stringify({
          endpoint: 'https://push.example.com/admin-dev',
          keys: { p256dh: 'BOr7fakeKey1234567890', auth: 'authSecret123' },
        }),
      });
      assert.equal(admSubRes.status, 201);

      // Sign up a non-admin client to test 403 on every leads endpoint
      const clSu = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quickSignup: true, name: 'Client User', email: 'client-lead@example.com', password: 'ClientPassword#1' }),
      });
      assert.equal(clSu.status, 201);
      const clCookies = extractCookies(clSu.headers.getSetCookie());

      // Invalid phone rejected (400)
      for (const badPhone of ['12345', '5123456789', 'abcde98765']) {
        const badRes = await fetch(`${base}/api/leads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Bad Phone', phone: badPhone }),
        });
        assert.equal(badRes.status, 400, `Expected 400 for invalid phone ${badPhone}`);
      }

      // Honeypot silently accepted (200) and creates nothing
      const hpRes = await fetch(`${base}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Bot', phone: '9876543210', website: 'http://spam.example' }),
      });
      assert.equal(hpRes.status, 200);
      assert.equal((await app.db.all('SELECT * FROM leads')).length, 0);
      assert.equal(emailCalls.length, 0);

      // Valid lead with HTML/script in name + formula-injection test later
      const xssName = '<script>alert(1)</script> =CMD()';
      const okRes = await fetch(`${base}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: xssName, phone: '0 98765-43210' }),
      });
      assert.equal(okRes.status, 201);
      const okJson = await okRes.json();
      assert.equal(okJson.message, 'Thanks, Diksha will contact you soon.');
      const leadId = okJson.id;

      // Email and push called exactly once; email escapes <script>; plain text included; notified_at set
      assert.equal(emailCalls.length, 1);
      assert.equal(pushCalls.length, 1);
      assert.ok(emailCalls[0].text.includes('New callback request'));
      assert.equal(emailCalls[0].html.includes('<script>'), false, 'Email HTML must escape <script>');
      assert.ok(emailCalls[0].html.includes('&lt;script&gt;'));
      assert.equal(pushCalls[0].payload.title, 'New callback request');
      assert.ok(pushCalls[0].payload.actions.some((a) => a.action === 'call'));
      assert.ok(pushCalls[0].payload.actions.some((a) => a.action === 'whatsapp'));
      const savedLead = await app.db.get('SELECT * FROM leads WHERE id = ?', [leadId]);
      assert.equal(savedLead.phone_normalized, '+919876543210');
      assert.ok(savedLead.consent_at);
      assert.ok(savedLead.notified_at);

      // Duplicate phone within 24h creates only one row and one notification
      const dupRes = await fetch(`${base}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Duplicate Attempt', phone: '+91 98765 43210' }),
      });
      assert.equal(dupRes.status, 200);
      assert.equal((await dupRes.json()).message, 'Thanks, Diksha will contact you soon.');
      assert.equal((await app.db.all('SELECT * FROM leads')).length, 1);
      assert.equal(emailCalls.length, 1);
      assert.equal(pushCalls.length, 1);

      // Non-admin & logged-out get 403 on every leads endpoint
      const leadEndpoints = [
        ['GET', '/api/admin/leads'],
        ['PATCH', `/api/admin/leads/${leadId}`],
        ['DELETE', `/api/admin/leads/${leadId}`],
        ['GET', '/api/admin/leads.csv'],
        ['PUT', '/api/admin/lead-templates'],
      ];
      for (const [m, ep] of leadEndpoints) {
        const unauthR = await fetch(`${base}${ep}`, { method: m });
        assert.equal(unauthR.status, 403, `Logged-out ${m} ${ep} must be 403`);
        const nonAdmR = await fetch(`${base}${ep}`, {
          method: m,
          headers: { Cookie: cookieHeader(clCookies), 'X-CSRF-Token': clCookies.diksha_csrf },
        });
        assert.equal(nonAdmR.status, 403, `Non-admin ${m} ${ep} must be 403`);
      }

      // /api/admin/clients no longer returns leads array
      const clListRes = await (await fetch(`${base}/api/admin/clients`, { headers: { Cookie: cookieHeader(admCookies) } })).json();
      assert.equal(clListRes.leads, undefined, '/api/admin/clients must not return unused leads array');

      // Admin GET /api/admin/leads + auto-Contacted + manual note/status + CSV formula escaping
      const leadsList = await (await fetch(`${base}/api/admin/leads`, { headers: { Cookie: cookieHeader(admCookies) } })).json();
      assert.equal(leadsList.leads.length, 1);
      assert.equal(leadsList.newCount, 1);

      const autoRes = await fetch(`${base}/api/admin/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
        body: JSON.stringify({ autoContacted: true }),
      });
      assert.equal(autoRes.status, 200);
      const autoLead = (await autoRes.json()).lead;
      assert.equal(autoLead.status, 'contacted');
      assert.ok(autoLead.contacted_at);

      const noteRes = await fetch(`${base}/api/admin/leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
        body: JSON.stringify({ status: 'booked', notes: '+1234=FORMULA' }),
      });
      assert.equal(noteRes.status, 200);
      assert.equal((await noteRes.json()).lead.status, 'booked');

      const csvRes = await fetch(`${base}/api/admin/leads.csv`, { headers: { Cookie: cookieHeader(admCookies) } });
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes("'+1234=FORMULA"), 'CSV must escape cells starting with +/=/@/-');

      // Notification failure does not block saving and is retried via cron
      forceNotifyFail = true;
      const failRes = await fetch(`${base}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Retry Lead', phone: '9123456789' }),
      });
      assert.equal(failRes.status, 201);
      const failLeadId = (await failRes.json()).id;
      const beforeRetry = await app.db.get('SELECT * FROM leads WHERE id = ?', [failLeadId]);
      assert.equal(beforeRetry.notified_at, null);

      forceNotifyFail = false;
      const cronRes = await fetch(`${base}/api/cron/reminders`, { headers: { Authorization: 'Bearer test-cron-secret' } });
      assert.equal(cronRes.status, 200);
      const afterRetry = await app.db.get('SELECT * FROM leads WHERE id = ?', [failLeadId]);
      assert.ok(afterRetry.notified_at, 'Expected retry via cron to set notified_at');

      // Delete lead
      const delRes = await fetch(`${base}/api/admin/leads/${leadId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
      });
      assert.equal(delRes.status, 200);
      assert.equal(await app.db.get('SELECT * FROM leads WHERE id = ?', [leadId]), undefined);

      // Rate limit returns 429 after 5 requests from same IP (we have 1 active lead remaining; send 4 more, 6th = 429)
      for (const p of ['9222222221', '9222222222', '9222222223', '9222222224']) {
        const r = await fetch(`${base}/api/leads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Rate Test', phone: p }),
        });
        assert.equal(r.status, 201);
      }
      const rlRes = await fetch(`${base}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Rate Test 6', phone: '9222222225' }),
      });
      assert.equal(rlRes.status, 429, 'Expected 429 after 5 leads from same IP in 1 hour');
    } finally {
      app.server.closeAllConnections?.();
      app.server.close();
      await app.db.close();
      fs.rmSync(leadDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 15. One-channel reminder policy, silent-failure prevention, & WhatsApp Cloud API (mocked)
  {
    const prevEnv = { ...process.env };
    const waDir = makeTempDir('diksha-wa-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.WHATSAPP_REMINDERS_ENABLED = '1';
    process.env.WHATSAPP_TOKEN = 'test-wa-token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '100200300400';
    process.env.WHATSAPP_VERIFY_TOKEN = 'wa-verify-xyz';
    process.env.WHATSAPP_APP_SECRET = 'wa-app-secret-123';
    process.env.SITE_URL = 'https://diksha-fitness.vercel.app';
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;

    const { sendTemplate, buildTemplatePayload, verifyWhatsAppSignature } = require('../lib/channels/whatsapp');
    const { sendReminderEmail } = require('../lib/reminders/email');

    // A. Email silent-failure fix: missing RESEND_API_KEY or EMAIL_FROM returns not_configured (never simulated:true)
    const uncfgEmail = await sendReminderEmail({ to: 'x@example.com', title: 'Hi', body: 'Body', clipUrl: '/app' });
    assert.equal(uncfgEmail.ok, false);
    assert.equal(uncfgEmail.reason, 'not_configured');

    // B. WhatsApp template payload shape & mocked Graph API (rate limit retry + invalid number error)
    const tplPayload = buildTemplatePayload({
      to: '919876543210',
      template: 'session_reminder_v1',
      language: 'en',
      params: ['Riya', 'Upper Strength', '07:00 AM'],
      buttonUrlSuffix: 'tok123.sig',
    });
    assert.equal(tplPayload.type, 'template');
    assert.equal(tplPayload.to, '919876543210');
    assert.equal(tplPayload.template.name, 'session_reminder_v1');
    assert.equal(tplPayload.template.components[0].parameters.length, 3);
    assert.equal(tplPayload.template.components[1].sub_type, 'url');
    assert.equal(tplPayload.template.components[1].parameters[0].text, 'tok123.sig');

    let graphAttempts = 0;
    const retryRes = await sendTemplate(
      { to: '+91 98765-43210', template: 'session_pre_v1', language: 'en', params: ['Riya', 'Cardio', '1 hour'] },
      {
        retryDelayMs: 5,
        fetch: async () => {
          graphAttempts += 1;
          if (graphAttempts === 1) {
            return new Response(JSON.stringify({ error: { code: 130429, message: 'Rate limited' } }), { status: 429 });
          }
          return new Response(JSON.stringify({ messages: [{ id: 'wamid.HBgMRETRY1' }] }), { status: 200 });
        },
      }
    );
    assert.equal(retryRes.ok, true);
    assert.equal(graphAttempts, 2);
    assert.equal(retryRes.messageId, 'wamid.HBgMRETRY1');

    const blockedRes = await sendTemplate(
      { to: '+91 9876543210', template: 'session_pre_v1', language: 'en', params: ['A', 'B', '1 hour'] },
      {
        retryDelayMs: 1,
        fetch: async () => new Response(JSON.stringify({ error: { code: 131021, message: 'User blocked' } }), { status: 400 }),
      }
    );
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.reason, 'user_blocked');
    assert.equal(blockedRes.code, 131021);

    let stopConfirmCount = 0;
    const app = await createApp({
      dataDir: waDir,
      disableScheduler: true,
      waStopSender: async () => {
        stopConfirmCount += 1;
        return { ok: true };
      },
    });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // C. Default client preferences: email_enabled=0, pre_session_enabled=0, channel='push'
      const su = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quickSignup: true,
          name: 'Asha Rao',
          email: 'asha.wa@example.com',
          password: 'AshaPassword#2026',
          timezone: 'Asia/Kolkata',
        }),
      });
      assert.equal(su.status, 201);
      const suJson = await su.json();
      const cid = suJson.user.id;
      app.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(cid);
      const cookies = extractCookies(su.headers.getSetCookie());
      assert.equal(suJson.user.reminderPreferences.emailEnabled, false, 'Email must be OFF by default');
      assert.equal(suJson.user.reminderPreferences.preSessionEnabled, false, 'Pre-session must be OFF by default');

      // Switch to email while unconfigured -> must log status='failed', NEVER 'sent', and allow retry!
      await fetch(`${base}/api/clients/${cid}/reminder-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ channel: 'email', morningTime: '07:00' }),
      });

      const sessId = `sess-wa-${Date.now()}`;
      app.db.prepare('DELETE FROM sessions WHERE client_id = ?').run(cid);
      app.db.prepare(
        `INSERT INTO sessions (id, client_id, title, starts_at, duration_min, status, plan_json, location, created_at)
         VALUES (?, ?, 'Lower Strength', '2026-12-15T13:00:00.000Z', 45, 'scheduled', '{}', 'Studio', ?)`
      ).run(sessId, cid, new Date().toISOString());

      const uncfgTick = await evaluateDueReminders(app.db, new Date('2026-12-15T01:30:00.000Z'));
      assert.ok(uncfgTick.some((x) => x.clientId === cid && x.sent === false));
      const failLog = await app.db.get("SELECT * FROM reminder_log WHERE client_id = ? AND session_id = ?", [cid, sessId]);
      assert.equal(failLog.status, 'failed');

      // On normal session day with pre_session_enabled=0 and rest_day_nudge=0, only 1 morning reminder sends (even with mockEmail)
      let emailCount = 0;
      const okTick = await evaluateDueReminders(app.db, new Date('2026-12-15T01:30:00.000Z'), {
        sendEmail: async () => { emailCount += 1; return { ok: true, messageId: 'em-1' }; },
      });
      assert.ok(okTick.some((x) => x.clientId === cid && x.kind === 'session_morning' && x.sent === true));
      const preSkipTick = await evaluateDueReminders(app.db, new Date('2026-12-15T12:00:00.000Z'), {
        sendEmail: async () => { emailCount += 1; return { ok: true }; },
      });
      assert.equal(preSkipTick.some((x) => x.clientId === cid && x.kind === 'session_pre'), false);
      assert.equal(emailCount, 1, 'Expected retry to succeed and exactly 1 reminder on normal session day');

      // D. Fallback ONLY for session_morning and ONLY after a confirmed delivery failure (not just no subscription)
      const sessFbId = `sess-fb-${Date.now()}`;
      app.db.prepare(
        `INSERT INTO sessions (id, client_id, title, starts_at, duration_min, status, plan_json, location, created_at)
         VALUES (?, ?, 'Morning Mobility', '2026-12-16T13:00:00.000Z', 45, 'scheduled', '{}', 'Studio', ?)`
      ).run(sessFbId, cid, new Date().toISOString());
      await fetch(`${base}/api/clients/${cid}/reminder-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ channel: 'push', emailEnabled: true, morningTime: '07:00' }),
      });

      // No push subscription -> skipped, NO email fallback!
      let fbEmails = 0;
      const noSubTick = await evaluateDueReminders(app.db, new Date('2026-12-16T01:30:00.000Z'), {
        sendEmail: async () => { fbEmails += 1; return { ok: true }; },
      });
      assert.equal(fbEmails, 0, 'Must NOT fall back to email just because push has no subscription');
      assert.ok(noSubTick.some((x) => x.clientId === cid && x.skipped === 'no_subscription'));

      // Add a push subscription that fails delivery -> NOW session_morning falls back to email!
      await app.db.run(
        'INSERT INTO push_subscriptions (id, client_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ['psub-fail-1', cid, 'https://push.example.com/fail', 'key1234567890', 'auth123', new Date().toISOString()]
      );
      const failPushTick = await evaluateDueReminders(app.db, new Date('2026-12-16T01:30:00.000Z'), {
        sendPush: async () => ({ ok: false, gone: false, error: 'Push transport failed' }),
        sendEmail: async () => { fbEmails += 1; return { ok: true }; },
      });
      assert.equal(fbEmails, 1, 'Expected fallback to email after confirmed push delivery failure');
      assert.ok(failPushTick.some((x) => x.clientId === cid && x.channel === 'email' && x.fallbackFrom === 'push'));

      // E. WhatsApp opt-in enforcement + never rest-day/streak + no duplicate + webhook signature/statuses/buttons/STOP
      const sessWaId = `sess-wautil-${Date.now()}`;
      app.db.prepare("UPDATE sessions SET status = 'completed' WHERE client_id = ?").run(cid);
      app.db.prepare(
        `INSERT INTO sessions (id, client_id, title, starts_at, duration_min, status, plan_json, location, created_at)
         VALUES (?, ?, 'Core & Kettlebell', '2026-12-17T13:00:00.000Z', 45, 'scheduled', '{}', 'Studio', ?)`
      ).run(sessWaId, cid, new Date().toISOString());

      // Set channel='whatsapp' WITHOUT opt-in -> must NOT send!
      await fetch(`${base}/api/clients/${cid}/reminder-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ channel: 'whatsapp', whatsappOptIn: false, whatsappNumber: '+91 98765 00001' }),
      });
      let waSentCount = 0;
      const noOptRes = await evaluateDueReminders(app.db, new Date('2026-12-17T01:30:00.000Z'), {
        sendWhatsApp: async () => { waSentCount += 1; return { ok: true, messageId: 'wamid.NO' }; },
      });
      assert.equal(waSentCount, 0, 'Must never send WhatsApp without opt-in');
      assert.ok(noOptRes.some((x) => x.clientId === cid && x.skipped === 'no_opt_in'));

      // Opt-in -> sends once, dedupes on 2nd tick, and rest-day never goes to WhatsApp
      await fetch(`${base}/api/clients/${cid}/reminder-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ channel: 'whatsapp', whatsappOptIn: true, whatsappNumber: '+91 98765 00001', restDayNudge: true }),
      });
      const waOk1 = await evaluateDueReminders(app.db, new Date('2026-12-17T01:30:00.000Z'), {
        sendWhatsApp: async () => { waSentCount += 1; return { ok: true, messageId: 'wamid.SESSION1' }; },
      });
      const waOk2 = await evaluateDueReminders(app.db, new Date('2026-12-17T01:35:00.000Z'), {
        sendWhatsApp: async () => { waSentCount += 1; return { ok: true, messageId: 'wamid.SESSION1_DUP' }; },
      });
      assert.equal(waSentCount, 1);
      assert.ok(waOk1.some((x) => x.clientId === cid && x.channel === 'whatsapp' && x.sent === true));
      assert.ok(waOk2.some((x) => x.clientId === cid && x.skipped === 'deduped'));

      // Rest day on 2026-12-18: must NOT send on WhatsApp even when rest_day_nudge=1
      await evaluateDueReminders(app.db, new Date('2026-12-18T01:30:00.000Z'), {
        sendWhatsApp: async () => { waSentCount += 1; return { ok: true }; },
      });
      assert.equal(waSentCount, 1, 'Rest-day nudges must never go on WhatsApp');

      // Webhook GET handshake
      const whChallenge = await fetch(`${base}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wa-verify-xyz&hub.challenge=CHALLENGE_OK`);
      assert.equal(whChallenge.status, 200);
      assert.equal(await whChallenge.text(), 'CHALLENGE_OK');
      const whBad = await fetch(`${base}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=NO`);
      assert.equal(whBad.status, 403);

      // Webhook POST signature check (invalid -> 403, valid -> 200 + updates status to delivered + I'll be there -> confirmed_at)
      const signPayload = (obj) => {
        const raw = JSON.stringify(obj);
        const sig = 'sha256=' + require('node:crypto').createHmac('sha256', 'wa-app-secret-123').update(raw).digest('hex');
        return { raw, sig };
      };
      const badPost = await fetch(`${base}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=deadbeef' },
        body: JSON.stringify({ entry: [] }),
      });
      assert.equal(badPost.status, 403);

      const statusEvent = signPayload({
        entry: [{
          changes: [{
            value: {
              statuses: [{ id: 'wamid.SESSION1', status: 'delivered' }],
              messages: [{ from: '919876500001', button: { text: "I'll be there" } }],
            },
          }],
        }],
      });
      const goodPost = await fetch(`${base}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': statusEvent.sig },
        body: statusEvent.raw,
      });
      assert.equal(goodPost.status, 200);
      const updatedLog = await app.db.get("SELECT status FROM reminder_log WHERE provider_message_id = 'wamid.SESSION1'");
      assert.equal(updatedLog.status, 'delivered');
      const confirmedSess = await app.db.get('SELECT confirmed_at FROM sessions WHERE id = ?', [sessWaId]);
      assert.ok(confirmedSess.confirmed_at, "I'll be there must set confirmed_at");

      // Webhook Need to reschedule -> sets reschedule_requested_at
      const reschedEvent = signPayload({
        entry: [{ changes: [{ value: { messages: [{ from: '919876500001', button: { text: 'Need to reschedule' } }] } }] }],
      });
      await fetch(`${base}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': reschedEvent.sig },
        body: reschedEvent.raw,
      });
      const reschedSess = await app.db.get('SELECT reschedule_requested_at FROM sessions WHERE id = ?', [sessWaId]);
      assert.ok(reschedSess.reschedule_requested_at);

      // Webhook STOP -> sets whatsapp_opt_out_at, disables channel, confirms once even if sent twice
      const stopEvent = signPayload({
        entry: [{ changes: [{ value: { messages: [{ from: '919876500001', text: { body: 'STOP' } }] } }] }],
      });
      await fetch(`${base}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': stopEvent.sig },
        body: stopEvent.raw,
      });
      await fetch(`${base}/api/webhooks/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': stopEvent.sig },
        body: stopEvent.raw,
      });
      const optOutRow = await app.db.get('SELECT whatsapp_opt_out_at, channel FROM reminder_preferences WHERE client_id = ?', [cid]);
      assert.ok(optOutRow.whatsapp_opt_out_at);
      assert.equal(optOutRow.channel, 'none');
      assert.equal(stopConfirmCount, 1, 'STOP confirmation must be sent once');

      // Admin delivery health endpoint
      const admLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      const admCookies = extractCookies(admLogin.headers.getSetCookie());
      const healthRes = await (await fetch(`${base}/api/admin/delivery-health`, {
        headers: { Cookie: cookieHeader(admCookies) },
      })).json();
      assert.equal(healthRes.whatsappConfigured, true);
      assert.equal(healthRes.emailConfigured, false);
      assert.ok(Array.isArray(healthRes.weeklyCounts));
    } finally {
      app.server.closeAllConnections?.();
      app.server.close();
      await app.db.close();
      fs.rmSync(waDir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 16. Shelved WhatsApp flag, no-working-channel detection, session top-up, past skip, training days & clips library
  {
    const prevEnv = { ...process.env };
    const s16Dir = makeTempDir('diksha-s16-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.WHATSAPP_REMINDERS_ENABLED = '0';
    process.env.WHATSAPP_TOKEN = 'even-if-set-flag-off';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '100200300400';

    const notified = [];
    const app = await createApp({
      dataDir: s16Dir,
      disableScheduler: true,
      reminderAdapters: {
        sendEmail: async (p) => { notified.push(p); return { ok: true, messageId: `em-${notified.length}` }; },
      },
    });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // Flag off: showcase hides WhatsApp reminders, delivery-health omits whatsappConfigured
      const pub = await (await fetch(`${base}/api/public/showcase`)).json();
      assert.equal(pub.whatsappRemindersAvailable, false);

      const admLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      const admCookies = extractCookies(admLogin.headers.getSetCookie());
      const dh = await (await fetch(`${base}/api/admin/delivery-health`, { headers: { Cookie: cookieHeader(admCookies) } })).json();
      assert.equal(dh.whatsappConfigured, undefined, 'Delivery health must hide WhatsApp line when flag is off');

      // Client with default settings & no push subscription -> appears with push chosen and hasPushSubscription=false
      const su = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quickSignup: true, name: 'NoPush Client', email: 'nopush@example.com', password: 'Password#2026' }),
      });
      assert.equal(su.status, 201);
      const suJson = await su.json();
      const cid = suJson.user.id;
      app.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(cid);
      const cookies = extractCookies(su.headers.getSetCookie());
      assert.equal(suJson.user.reminderPreferences.channel, 'push');
      assert.equal(suJson.user.reminderPreferences.hasPushSubscription, false);

      // Verify onboarding preferredDays updates recurringPlan & skips any past first session
      const obRes = await fetch(`${base}/api/clients/${cid}/onboarding`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({
          onboardingStep: 3,
          goals: { preferredTime: '12:05 AM', preferredDays: ['Mon', 'Thu'] },
        }),
      });
      assert.equal(obRes.status, 200);
      const obClient = (await obRes.json()).client;
      assert.deepEqual(obClient.recurringPlan.map((p) => p.day), ['Mon', 'Thu']);
      for (const s of obClient.sessions) {
        assert.ok(new Date(s.startsAt).getTime() > Date.now() - 60000, 'Must skip past first session');
      }

      // Daily top-up preserves/generates 8 weeks ahead without duplicating
      const { topUpUpcomingSessions } = require('../db/repositories/sessionsRepo');
      await topUpUpcomingSessions(app.db, 8);
      const afterTopUp = await app.db.all('SELECT id FROM sessions WHERE client_id = ?', [cid]);
      assert.ok(afterTopUp.length >= 14, 'Expected ~16 sessions over 8 weeks for 2 days/week');

      // Switch to email (with verified email) -> sends exactly 1 message on a normal session day
      app.db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(cid);
      await fetch(`${base}/api/clients/${cid}/reminder-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ channel: 'email', morningTime: '07:00' }),
      });

      // Admin one-off session + move + cancel notify client
      const oneOffRes = await fetch(`${base}/api/admin/clients/${cid}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
        body: JSON.stringify({
          title: 'One-Off Mobility',
          startsAt: new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(),
          notifyClient: true,
        }),
      });
      assert.equal(oneOffRes.status, 201);
      const oneOffSess = (await oneOffRes.json()).session;
      assert.equal(notified.length, 1);

      const moveRes = await fetch(`${base}/api/admin/sessions/${oneOffSess.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
        body: JSON.stringify({ startsAt: new Date(Date.now() + 4 * 24 * 3600 * 1000).toISOString() }),
      });
      assert.equal(moveRes.status, 200);
      assert.equal(notified.length, 2);

      // Admin Clips library CRUD
      const clipCreate = await fetch(`${base}/api/admin/clips`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
        body: JSON.stringify({ title: 'Custom Hip Flow', videoUrl: 'https://example.com/hip.mp4', cues: 'Breathe slowly' }),
      });
      assert.equal(clipCreate.status, 201);
      const createdClip = (await clipCreate.json()).clip;
      const clipsList = await (await fetch(`${base}/api/admin/clips`, { headers: { Cookie: cookieHeader(admCookies) } })).json();
      assert.ok(clipsList.clips.some((c) => c.id === createdClip.id));
      const clipDel = await fetch(`${base}/api/admin/clips/${createdClip.id}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
      });
      assert.equal(clipDel.status, 200);
    } finally {
      app.server.closeAllConnections?.();
      app.server.close();
      await app.db.close();
      fs.rmSync(s16Dir, { recursive: true, force: true });
      process.env = prevEnv;
    }
  }

  // 17. Incomplete HC guard, real email verification, soft gates, fix-email, password reset & session invalidation
  {
    const prevEnv = { ...process.env };
    const s17Dir = makeTempDir('diksha-s17-');
    process.env.SEED_DEMO = '0';
    process.env.ADMIN_EMAIL = 'coach@example.com';
    process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.SITE_URL = 'https://diksha-fitness.vercel.app';
    delete process.env.RESEND_API_KEY;
    delete process.env.MAIL_FROM;
    delete process.env.SMTP_HOST;

    const sentMails = [];
    const app = await createApp({
      dataDir: s17Dir,
      disableScheduler: true,
      mailAdapters: {
        sendEmail: async (m) => {
          sentMails.push(m);
          return { ok: true, messageId: `m-${sentMails.length}` };
        },
      },
    });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    const { port } = app.server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // Admin delivery-health shows transactionalMailConfigured=false when mail env vars are unset
      const admLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
      });
      const admCookies = extractCookies(admLogin.headers.getSetCookie());
      const dh = await (await fetch(`${base}/api/admin/delivery-health`, { headers: { Cookie: cookieHeader(admCookies) } })).json();
      assert.equal(dh.transactionalMailConfigured, false);

      // Sign up quick client -> verification email sent with /verify-email?token=...
      const su = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quickSignup: true, name: 'Neha K', email: 'neha.typo@example.com', password: 'NehaPassword#2026' }),
      });
      assert.equal(su.status, 201);
      const suJson = await su.json();
      const cid = suJson.user.id;
      const cookies = extractCookies(su.headers.getSetCookie());
      assert.equal(suJson.user.emailVerified, false);
      assert.equal(suJson.user.healthCheckComplete, false);
      assert.equal(sentMails.length, 1);
      assert.ok(sentMails[0].devUrl.includes('/verify-email?token='));

      // Incomplete health check blocks both client session confirmation and admin session verification
      const sessId = suJson.user.sessions[0].id;
      const clCompRes = await fetch(`${base}/api/clients/${cid}/sessions/${sessId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({}),
      });
      assert.equal(clCompRes.status, 403);
      const admVerRes = await fetch(`${base}/api/admin/sessions/${sessId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(admCookies), 'X-CSRF-Token': admCookies.diksha_csrf },
        body: JSON.stringify({ status: 'completed' }),
      });
      assert.equal(admVerRes.status, 403);

      // Soft gates while unverified: leaderboard opt-in rejected (403), password reset sends nothing
      const lbGate = await fetch(`${base}/api/clients/${cid}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ leaderboardOptIn: true, displayAlias: 'NehaGate' }),
      });
      assert.equal(lbGate.status, 403);

      await fetch(`${base}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'neha.typo@example.com' }),
      });
      assert.equal(sentMails.length, 1, 'Unverified account must not receive password reset email');

      // Fix mistyped email once -> succeeds and sends new verification link; 2nd fix fails (403)
      const fix1 = await fetch(`${base}/api/clients/${cid}/email`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ email: 'neha.real@example.com' }),
      });
      assert.equal(fix1.status, 200);
      assert.equal(sentMails.length, 2);
      const verifyToken = new URL(sentMails[1].devUrl).searchParams.get('token');

      const fix2 = await fetch(`${base}/api/clients/${cid}/email`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(cookies), 'X-CSRF-Token': cookies.diksha_csrf },
        body: JSON.stringify({ email: 'neha.third@example.com' }),
      });
      assert.equal(fix2.status, 403);

      // Verify email token works once, and reused token fails (400)
      const vOk = await fetch(`${base}/api/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: verifyToken }),
      });
      assert.equal(vOk.status, 200);
      const vReuse = await fetch(`${base}/api/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: verifyToken }),
      });
      assert.equal(vReuse.status, 400);

      // Expired verification token fails (400)
      const expTok = await app.db.run(
        "INSERT INTO email_verifications (id, user_id, token_hash, expires_at, verified_at, created_at) VALUES ('emv-exp', ?, ?, '2020-01-01T00:00:00.000Z', NULL, '2020-01-01T00:00:00.000Z')",
        [cid, require('../lib/crypto').sha256('expired-v-tok')]
      );
      assert.ok(expTok);
      const vExp = await fetch(`${base}/api/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'expired-v-tok' }),
      });
      assert.equal(vExp.status, 400);

      // Password reset on verified email sends link, works once, invalidates old sessions, and rate limits after 5
      const resetReq = await fetch(`${base}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'neha.real@example.com' }),
      });
      assert.equal(resetReq.status, 200);
      assert.equal(sentMails.length, 3);
      assert.ok(sentMails[2].devUrl.includes('/reset-password?token='));
      const resetToken = new URL(sentMails[2].devUrl).searchParams.get('token');

      const resetApply = await fetch(`${base}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword: 'NehaNewPassword#99' }),
      });
      assert.equal(resetApply.status, 200);

      // Reusing reset token fails (400)
      const resetReuse = await fetch(`${base}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword: 'AnotherPassword#99' }),
      });
      assert.equal(resetReuse.status, 400);

      // Old session cookie is invalidated (401)
      const meAfterReset = await fetch(`${base}/api/me`, { headers: { Cookie: cookieHeader(cookies) } });
      assert.equal(meAfterReset.status, 401);

      // Rate limit password reset after 5 requests (we sent 2 so far: 1 unverified + 1 verified; send 3 more, 6th = 429)
      for (let i = 0; i < 3; i++) {
        const r = await fetch(`${base}/api/auth/request-password-reset`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'neha.real@example.com' }),
        });
        assert.equal(r.status, 200);
      }
      const resetRl = await fetch(`${base}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'neha.real@example.com' }),
      });
      assert.equal(resetRl.status, 429);

      // Pre-signup OTP flow: signup-start creates NO user yet; wrong code fails 400; valid code creates verified user (201)
      const otpStart = await fetch(`${base}/api/auth/signup-start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quickSignup: true,
          name: 'Priya OTP',
          email: 'priya.otp@example.com',
          password: 'PriyaPassword#2026',
        }),
      });
      assert.equal(otpStart.status, 200);
      const { pendingId } = await otpStart.json();
      assert.equal(await app.db.get("SELECT id FROM users WHERE email = 'priya.otp@example.com'"), undefined, 'No user must exist before OTP verify');
      const otpCode = String(sentMails[sentMails.length - 1].devUrl).replace('code:', '');
      assert.match(otpCode, /^\d{6}$/);

      const wrongOtp = await fetch(`${base}/api/auth/signup-verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingId, email: 'priya.otp@example.com', code: '000000' }),
      });
      assert.equal(wrongOtp.status, 400);

      const goodOtp = await fetch(`${base}/api/auth/signup-verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingId, email: 'priya.otp@example.com', code: otpCode }),
      });
      assert.equal(goodOtp.status, 201);
      const otpUserJson = await goodOtp.json();
      assert.equal(otpUserJson.user.emailVerified, true);
    } finally {
      app.server.closeAllConnections?.();
      app.server.close();
      await app.db.close();
      fs.rmSync(s17Dir, { recursive: true, force: true });
      process.env = prevEnv;
    }

    // Nodemailer SMTP transport configuration (465 SSL vs 587 STARTTLS, timeouts, UTF-8 subject)
    {
      const prevM = { ...process.env };
      const { createSmtpTransport, getMailConfig, sendTransactionalEmail } = require('../lib/mail');
      process.env.SMTP_HOST = 'smtp.gmail.com';
      process.env.SMTP_PORT = '465';
      process.env.SMTP_USER = 'studio@gmail.com';
      process.env.SMTP_PASS = 'abcd1234efgh5678';
      process.env.MAIL_FROM = 'Diksha Studio <studio@gmail.com>';
      const t465 = createSmtpTransport(getMailConfig());
      assert.equal(t465.options.secure, true);
      assert.equal(t465.options.connectionTimeout, 10000);

      process.env.SMTP_PORT = '587';
      const t587 = createSmtpTransport(getMailConfig());
      assert.equal(t587.options.secure, false, 'Port 587 must use STARTTLS (secure=false)');

      let capturedMail = null;
      const sendRes = await sendTransactionalEmail(
        { to: 'client@example.com', subject: 'नमस्ते — Verify Email', text: 'Body', html: '<p>Body</p>' },
        { createTransport: () => ({ sendMail: async (m) => { capturedMail = m; return { messageId: 'nm-1' }; } }) }
      );
      assert.equal(sendRes.ok, true);
      assert.equal(capturedMail.subject, 'नमस्ते — Verify Email');
      process.env = prevM;
    }

    // Section 18: Admin clear all upcoming scheduled sessions for a client
    {
      const prevEnv18 = { ...process.env };
      process.env.ADMIN_EMAIL = 'coach@example.com';
      process.env.ADMIN_PASSWORD = 'StrongAdminPassword!123';
      process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const s18Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diksha-clear-sess-'));
      const app18 = await createApp({ dataDir: s18Dir, disableScheduler: true });
      await new Promise((r) => app18.server.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${app18.server.address().port}`;
      try {
        const adminLogin = await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'coach@example.com', password: 'StrongAdminPassword!123' }),
        });
        assert.equal(adminLogin.status, 200);
        const admCookies = extractCookies(adminLogin.headers.getSetCookie());

        const reg = await fetch(`${base}/api/auth/signup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quickSignup: true,
            name: 'Clear Session Client',
            email: 'clear.client@example.com',
            password: 'TestPassword123!',
          }),
        });
        assert.equal(reg.status, 201);
        const regJson = await reg.json();
        const clientId = regJson.user.id;

        const beforeList = await (
          await fetch(`${base}/api/admin/clients`, { headers: { Cookie: cookieHeader(admCookies) } })
        ).json();
        const targetBefore = beforeList.clients.find((c) => c.id === clientId);
        const scheduledBefore = (targetBefore.sessions || []).filter((s) => s.status === 'scheduled');
        assert.ok(scheduledBefore.length > 0, 'Client should have upcoming scheduled sessions');

        const clearRes = await fetch(`${base}/api/admin/clients/${encodeURIComponent(clientId)}/sessions`, {
          method: 'DELETE',
          headers: {
            Cookie: cookieHeader(admCookies),
            'X-CSRF-Token': admCookies.diksha_csrf,
          },
        });
        assert.equal(clearRes.status, 200);
        const clearJson = await clearRes.json();
        assert.equal(clearJson.ok, true);
        assert.ok(clearJson.cleared >= scheduledBefore.length);

        const afterList = await (
          await fetch(`${base}/api/admin/clients`, { headers: { Cookie: cookieHeader(admCookies) } })
        ).json();
        const targetAfter = afterList.clients.find((c) => c.id === clientId);
        const scheduledAfter = (targetAfter.sessions || []).filter(
          (s) => s.status === 'scheduled' && s.startsAt >= new Date().toISOString()
        );
        assert.equal(scheduledAfter.length, 0, 'No future scheduled sessions should remain after clear');
      } finally {
        app18.server.closeAllConnections?.();
        app18.server.close();
        await app18.db.close();
        fs.rmSync(s18Dir, { recursive: true, force: true });
        process.env = prevEnv18;
      }
    }
  }

  console.log('ALL_PHASES_0_TO_7_TESTS_PASSED');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
