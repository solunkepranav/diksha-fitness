import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { server, computeBadges, evaluateMedicalClearance, buildFourDaySplitIncludingToday } = require('../server.js');

async function runTests() {
  // 1. Quotes >= 120
  const quotes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'quotes.json'), 'utf8'));
  assert.ok(Array.isArray(quotes) && quotes.length >= 120, `Expected >=120 quotes, got ${quotes.length}`);

  // 2. Medical clearance flag rules
  assert.equal(evaluateMedicalClearance({ highBloodPressure: 'Yes' }).needsClearance, true);
  assert.equal(evaluateMedicalClearance({ pregnant: 'Yes' }).needsClearance, true);
  assert.equal(evaluateMedicalClearance({ diabetes: 'Yes' }).needsClearance, true);
  assert.equal(evaluateMedicalClearance({ underDoctorsCare: 'Yes' }).needsClearance, true);
  assert.equal(evaluateMedicalClearance({ stressTestResult: 'Abnormal' }).needsClearance, true);
  assert.equal(evaluateMedicalClearance({ familyHeartAttack: 'Yes' }).needsClearance, true);
  assert.equal(evaluateMedicalClearance({ familyStroke: 'Yes' }).needsClearance, true);
  assert.equal(evaluateMedicalClearance({ highBloodPressure: 'No', diabetes: 'No' }).needsClearance, false);

  // 3. Gamification badges + 4-day split
  const split = buildFourDaySplitIncludingToday('07:00 AM');
  assert.equal(split.length, 4);
  const badges = computeBadges({
    goals: { startingWeight: 85, currentWeight: 69, targetWeight: 65, weeklySessionsTarget: 4 },
    gamification: { totalSessionsCompleted: 20, weeklySessionsCompleted: 4, streakDays: 14 },
    dailyChecklist: [{ done: true }],
  });
  const unlockedIds = badges.filter((b) => b.unlocked).map((b) => b.id);
  assert.ok(unlockedIds.includes('loss-15'), 'Expected -15 kg milestone unlocked');
  assert.ok(unlockedIds.includes('week-warrior'), 'Expected 4/4 weekly lock unlocked');
  assert.ok(unlockedIds.includes('checklist-sweep'), 'Expected checklist sweep unlocked');

  // 4. Start ephemeral server on random port for HTTP + RLS + DPDP + Admin Excel checks
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const req = async (p, opts = {}) => {
      const r = await fetch(base + p, {
        ...opts,
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      });
      const d = await r.json().catch(() => ({}));
      return { status: r.status, headers: r.headers, data: d };
    };

    // Quote API
    const qRes = await req('/api/quote');
    assert.equal(qRes.status, 200);
    assert.ok(qRes.data.totalQuotes >= 120);

    // Public showcase respects consentPublic
    const pubRes = await req('/api/public/showcase');
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.data.transformations.length, 1);

    // Signup without consent must fail 400
    const noConsent = await req('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: 'noconsent@example.com',
        password: 'password123',
        consentAccepted: false,
        medical: { name: 'No Consent' },
      }),
    });
    assert.equal(noConsent.status, 400);

    // Signup with consent succeeds + triggers needsClearance when high BP
    const tempEmail = `verify_${Date.now()}@example.com`;
    const signup = await req('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: tempEmail,
        password: 'password123',
        consentAccepted: true,
        consentPublic: false,
        goals: { primaryGoal: 'Strength', startingWeight: 78, targetWeight: 68, weeklySessionsTarget: 4, preferredTime: '07:00 AM' },
        medical: {
          name: 'Verify Client',
          telephone: '9999999999',
          dob: '1994-03-10',
          age: '32',
          height: '165 cm',
          weight: '78 kg',
          emergencyContact: 'Parent',
          relationship: 'Mother',
          address: 'Pune',
          phone: '8888888888',
          highBloodPressure: 'Yes',
        },
      }),
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.data.user.needsClearance, true);
    const clientToken = signup.data.token;
    const clientId = signup.data.user.id;

    // Client RLS: cannot read Ananya's record
    const rlsOther = await req('/api/clients/client-ananya', {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.equal(rlsOther.status, 403);

    // Non-admin requesting admin Excel export -> 403 Forbidden
    const nonAdminExcel = await req(`/api/admin/clients/${clientId}/excel`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.equal(nonAdminExcel.status, 403);

    // Admin login & admin Excel endpoint -> 200 + Cache-Control: no-store
    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'diksha@dikshafit.com', password: 'diksha123' }),
    });
    assert.equal(adminLogin.status, 200);
    const adminExcel = await req(`/api/admin/clients/${clientId}/excel`, {
      headers: { Authorization: `Bearer ${adminLogin.data.token}` },
    });
    assert.equal(adminExcel.status, 200);
    assert.equal(adminExcel.headers.get('cache-control'), 'no-store');

    // Verify Excel 8-sheet builder from public/excel.js
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'excel.js'), 'utf8'), sandbox);
    const sheets = sandbox.window.DikshaExcel.buildClientSheetsData(adminExcel.data.client);
    const expectedSheets = [
      'Profile_Consent',
      'Medical_History',
      'Goals_Status',
      'Measurements_Log',
      'Weekly_Sessions',
      'Workout_Clips',
      'Daily_Checklist',
      'Gamification_Badges',
    ];
    assert.deepEqual(Object.keys(sheets), expectedSheets);
    for (const s of expectedSheets) {
      assert.ok(sheets[s].length >= 2, `Sheet ${s} should have rows`);
    }

    // DPDP Download My Data (JSON) + Delete My Account
    const jsonExport = await req(`/api/clients/${clientId}/export-json`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.equal(jsonExport.status, 200);
    const delRes = await req(`/api/clients/${clientId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.deleted, true);

    console.log('ALL_SECURITY_PRIVACY_EXCEL_TESTS_PASSED');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
