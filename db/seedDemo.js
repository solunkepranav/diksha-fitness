const { randomToken, hashPassword } = require('../lib/crypto');
const { getUserLocalDate } = require('../lib/time');
const { createClient } = require('./repositories/clientsRepo');

function seedDemoDataIfEnabled(db) {
  if (process.env.SEED_DEMO !== '1') return false;

  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM users WHERE is_sample = 1').get();
  if (Number(existing?.cnt || 0) > 0) return false;

  const demoAdminPass = process.env.ADMIN_PASSWORD || 'dikshaDemo#2026!';
  const demoAdminEmail = (process.env.ADMIN_EMAIL || 'diksha@dikshafit.com').toLowerCase();
  const hasAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin'").get();
  if (!hasAdmin) {
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, role, email, password_hash, name, timezone, email_verified, must_reset_password, is_sample, created_at, updated_at)
       VALUES ('admin-diksha', 'admin', ?, ?, 'Diksha Verma', 'Asia/Kolkata', 1, 0, 1, ?, ?)`
    ).run(demoAdminEmail, hashPassword(demoAdminPass), nowIso, nowIso);
  }

  const demoClientPass = process.env.DEMO_CLIENT_PASSWORD || 'clientDemo#2026!';
  const todayLocal = getUserLocalDate('Asia/Kolkata');

  const ananya = createClient(
    db,
    {
      email: 'ananya@dikshafit.com',
      password: demoClientPass,
      consentAccepted: true,
      consentPublic: true,
      timezone: 'Asia/Kolkata',
      goals: {
        primaryGoal: 'Fat Loss & Lean Tone',
        startingWeight: 85,
        targetWeight: 65,
        weeklySessionsTarget: 4,
        preferredTime: '07:00 AM',
      },
      medical: {
        name: 'Ananya Sharma',
        date: '2026-07-12',
        telephone: '+91 98204 51120',
        dob: '1995-04-18',
        height: '164 cm',
        emergencyContact: 'Rajesh Sharma',
        relationship: 'Spouse',
        address: '402, Hillview Residency, Pune',
        phone: '+91 98204 51199',
        physician: 'Dr. Kavita Deshmukh',
        specialty: 'General Medicine',
        physicianAddress: 'Sahyadri Clinic, Pune',
        physicianPhone: '+91 20 2553 8810',
        underDoctorsCare: 'No',
        lastPhysicalExam: '2026-06-20',
        exerciseStressTest: 'No',
        regularMedications: 'No',
        recentlyHospitalized: 'No',
        smoke: 'No',
        pregnant: 'No',
        alcoholOver3PerWeek: 'No',
        highStressLevel: 'No',
        moderatelyActive: 'Yes',
        highBloodPressure: 'No',
        highCholesterol: 'No',
        diabetes: 'No',
        familyHistoryPrior55: 'No',
        familyHeartAttack: 'No',
        familyStroke: 'No',
        familyHighBP: 'No',
      },
    },
    {
      id: 'client-ananya',
      isSample: true,
      emailVerified: true,
      joinedAt: '2026-07-12',
      durationMonths: 5,
      initialCurrentWeight: 85,
      publicQuote: 'Four structured sessions a week made 85 kg to 69 kg feel calm and repeatable.',
      trainerNotes: 'Sample transformation profile: 85 kg down to 69 kg over 5 months; target 65 kg.',
    }
  );

  // Add historical measurements so derived currentWeight is 69 kg
  const hist = [
    { date: '2026-08-12', weight: 81.4, note: 'Month 1 — 4/4 sessions' },
    { date: '2026-09-12', weight: 77.8, note: 'Month 2 — strength up' },
    { date: '2026-10-12', weight: 74.5, note: 'Month 3 — consistent rhythm' },
    { date: '2026-11-12', weight: 71.2, note: 'Month 4 — finishers' },
    { date: todayLocal, weight: 69.0, note: 'Month 5 — 69 kg check-in' },
  ];
  for (const h of hist) {
    db.prepare(
      `INSERT INTO measurements (id, client_id, recorded_date, weight_kg, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(`meas-${randomToken(6)}`, ananya.id, h.date, h.weight, h.note, new Date().toISOString());
  }

  createClient(
    db,
    {
      email: 'rohan@dikshafit.com',
      password: demoClientPass,
      consentAccepted: true,
      consentPublic: false,
      timezone: 'Asia/Kolkata',
      goals: {
        primaryGoal: 'Body Recomposition & Stamina',
        startingWeight: 94,
        targetWeight: 80,
        weeklySessionsTarget: 4,
        preferredTime: '06:30 PM',
      },
      medical: {
        name: 'Rohan Kulkarni',
        date: '2026-09-01',
        telephone: '+91 97650 11234',
        dob: '1988-11-03',
        height: '176 cm',
        emergencyContact: 'Sneha Kulkarni',
        relationship: 'Sister',
        address: '18, Baner Road, Pune',
        phone: '+91 97650 11299',
        physician: 'Dr. Arvind Joshi',
        specialty: 'Cardiology',
        physicianAddress: 'Deenanath Clinic, Pune',
        physicianPhone: '+91 20 2544 1020',
        underDoctorsCare: 'Yes',
        underDoctorsCareExplain: 'Annual BP review; cleared for moderate resistance training.',
        lastPhysicalExam: '2026-08-15',
        exerciseStressTest: 'Yes',
        stressTestResult: 'Normal',
        regularMedications: 'Yes',
        regularMedicationsList: 'Telmisartan 20mg daily',
        recentlyHospitalized: 'No',
        smoke: 'No',
        pregnant: 'No',
        alcoholOver3PerWeek: 'No',
        highStressLevel: 'Yes',
        moderatelyActive: 'No',
        highBloodPressure: 'Yes',
        highCholesterol: 'No',
        diabetes: 'No',
        familyHistoryPrior55: 'Yes',
        familyHeartAttack: 'No',
        familyStroke: 'No',
        familyHighBP: 'Yes',
      },
    },
    {
      id: 'client-rohan',
      isSample: true,
      emailVerified: true,
      joinedAt: '2026-09-01',
      durationMonths: 3,
      initialCurrentWeight: 88,
      trainerNotes: 'Sample client with medical clearance flag (controlled BP).',
    }
  );

  return true;
}

module.exports = {
  seedDemoDataIfEnabled,
};
