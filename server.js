const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const QUOTES_FILE = path.join(DATA_DIR, 'quotes.json');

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
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CONSENT_VERSION = 'DPDP-2023-v1.0';

function loadQuotes() {
  try {
    const raw = fs.readFileSync(QUOTES_FILE, 'utf8');
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length > 0) return arr;
  } catch {
    // fallback below
  }
  return [{ text: 'Discipline is choosing between what you want now and what you want most.', author: 'Diksha Studio' }];
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, original] = String(stored || '').split(':');
  if (!salt || !original) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(original, 'hex'), Buffer.from(derived, 'hex'));
}

function getTodayDayName() {
  return WEEKDAYS[new Date().getDay()];
}

function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildFourDaySplitIncludingToday(preferredTime = '07:00 AM') {
  const todayIdx = new Date().getDay();
  const days = [
    WEEKDAYS[todayIdx],
    WEEKDAYS[(todayIdx + 1) % 7],
    WEEKDAYS[(todayIdx + 3) % 7],
    WEEKDAYS[(todayIdx + 5) % 7],
  ];

  const templates = [
    {
      focus: 'Lower Body Strength + Metabolic Finisher',
      durationMin: 50,
      time: preferredTime,
      clipPreset: 'squat-lunge',
      clipUrl: '',
      notes: 'Keep core braced on goblet squats. Rest 45s between supersets.',
      exercises: [
        { id: 'ex-1', name: 'Goblet Squats', sets: '4 × 12 reps', clipPreset: 'squat-lunge', cue: 'Chest proud, knees track toes, 3-sec descent.' },
        { id: 'ex-2', name: 'Romanian Deadlifts', sets: '3 × 12 reps', clipPreset: 'hinge-row', cue: 'Hinge hips back, soft knees, flat spine.' },
        { id: 'ex-3', name: 'Reverse Lunges', sets: '3 × 10/leg', clipPreset: 'squat-lunge', cue: 'Drive cleanly through the front heel.' },
        { id: 'ex-4', name: 'Plank Shoulder Taps', sets: '3 × 30 sec', clipPreset: 'core-plank', cue: 'Lock pelvis still; zero hip sway.' },
      ],
    },
    {
      focus: 'Upper Body Push/Pull + Posture Sculpt',
      durationMin: 45,
      time: preferredTime,
      clipPreset: 'push-press',
      clipUrl: '',
      notes: 'Controlled eccentric phase; focus on scapular retraction.',
      exercises: [
        { id: 'ex-1', name: 'Incline Push-Ups', sets: '4 × 10 reps', clipPreset: 'push-press', cue: 'Elbows at 45°, full chest reach.' },
        { id: 'ex-2', name: 'Single-Arm Dumbbell Row', sets: '4 × 12/side', clipPreset: 'hinge-row', cue: 'Pull elbow toward hip pocket, pause at top.' },
        { id: 'ex-3', name: 'Overhead Arnold Press', sets: '3 × 12 reps', clipPreset: 'push-press', cue: 'Ribs tucked, smooth overhead lockout.' },
        { id: 'ex-4', name: 'Dead Bug Core Control', sets: '3 × 12 reps', clipPreset: 'core-plank', cue: 'Press lower back gently into mat.' },
      ],
    },
    {
      focus: 'Full-Body Conditioning + Core Burn',
      durationMin: 45,
      time: preferredTime,
      clipPreset: 'hiit-burpee',
      clipUrl: '',
      notes: 'Keep heart rate steady; hydrate every 10 minutes.',
      exercises: [
        { id: 'ex-1', name: 'Kettlebell Swings', sets: '4 × 15 reps', clipPreset: 'hinge-row', cue: 'Snap hips crisply; arms act as ropes.' },
        { id: 'ex-2', name: 'Low-Impact Step Burpees', sets: '3 × 10 reps', clipPreset: 'hiit-burpee', cue: 'Braced plank, crisp stand-up.' },
        { id: 'ex-3', name: 'Mountain Climbers', sets: '3 × 35 sec', clipPreset: 'hiit-burpee', cue: 'Hands stacked under shoulders, steady rhythm.' },
        { id: 'ex-4', name: 'Hollow Hold', sets: '3 × 25 sec', clipPreset: 'core-plank', cue: 'Chin slightly tucked, breathe steadily.' },
      ],
    },
    {
      focus: 'Glute & Core + Active Mobility',
      durationMin: 50,
      time: preferredTime,
      clipPreset: 'core-plank',
      clipUrl: '',
      notes: 'Finish with 8 minutes of hip flexor & thoracic decompression.',
      exercises: [
        { id: 'ex-1', name: 'Hip Thrusts', sets: '4 × 15 reps', clipPreset: 'hinge-row', cue: 'Pause 2 sec at peak contraction.' },
        { id: 'ex-2', name: 'Sumo Squat Pulses', sets: '3 × 15 reps', clipPreset: 'squat-lunge', cue: 'Wide stance, upright torso.' },
        { id: 'ex-3', name: 'Side Plank Reach-Throughs', sets: '3 × 10/side', clipPreset: 'core-plank', cue: 'Lift bottom hip high.' },
        { id: 'ex-4', name: 'Thoracic Flow & Stretch', sets: '2 × 4 min', clipPreset: 'core-plank', cue: 'Slow nasal inhales, long exhales.' },
      ],
    },
  ];

  return days.map((day, idx) => ({
    day,
    ...templates[idx % templates.length],
  }));
}

function computeBadges(client) {
  const start = Number(client.goals?.startingWeight || client.medical?.weight || 0);
  const current = Number(client.goals?.currentWeight || client.medical?.weight || 0);
  const target = Number(client.goals?.targetWeight || current);
  const lost = Math.max(0, Number((start - current).toFixed(1)));
  const sessionsDone = Number(client.gamification?.totalSessionsCompleted || 0);
  const weeklyDone = Number(client.gamification?.weeklySessionsCompleted || 0);
  const weeklyTarget = Number(client.goals?.weeklySessionsTarget || 4);
  const streak = Number(client.gamification?.streakDays || 0);
  const checklist = client.dailyChecklist || [];
  const allChecked = checklist.length > 0 && checklist.every((item) => item.done);

  return [
    { id: 'day-one', title: 'Day One Cleared', desc: 'Submitted Medical History & Baseline Profile', unlocked: true, threshold: 'Profile Ready' },
    { id: 'first-sweat', title: 'First Session', desc: 'Completed first coached session with Diksha', unlocked: sessionsDone >= 1, threshold: '1+ Session' },
    { id: 'week-warrior', title: `${weeklyTarget}/${weeklyTarget} Weekly Lock`, desc: 'Completed all scheduled sessions in a week', unlocked: weeklyDone >= weeklyTarget, threshold: `${weeklyTarget} Weekly Sessions` },
    { id: 'loss-5', title: '-5 kg Milestone', desc: 'Progress milestone unlocked through steady consistency', unlocked: lost >= 5, threshold: '5 kg Delta' },
    { id: 'loss-10', title: '-10 kg Milestone', desc: 'Double-digit body composition milestone', unlocked: lost >= 10, threshold: '10 kg Delta' },
    { id: 'loss-15', title: '-15 kg Titan', desc: '15+ kg milestone achieved with discipline', unlocked: lost >= 15, threshold: '15 kg Delta' },
    { id: 'streak-14', title: '14-Day Rhythm', desc: 'Two straight weeks of tracked adherence', unlocked: streak >= 14, threshold: '14 Day Streak' },
    { id: 'checklist-sweep', title: 'Clean Sweep', desc: '100% completion on daily checklist', unlocked: allChecked, threshold: 'All Habits Done' },
    { id: 'target-hit', title: 'Goal Reached', desc: `Reached personal target weight of ${target} kg`, unlocked: start > target && current <= target, threshold: `${target} kg Target` },
  ];
}

// Per .agent/rules/health-data-privacy.md Rule 6:
// Pregnancy=yes, heart-attack/stroke family history, high BP, diabetes, doctor's care=yes, or abnormal stress test -> needs_clearance = true
function evaluateMedicalClearance(medical = {}) {
  const flags = [];
  if (medical.underDoctorsCare === 'Yes') flags.push('Under Doctor Care');
  if (medical.stressTestResult === 'Abnormal') flags.push('Abnormal Stress Test');
  if (medical.regularMedications === 'Yes') flags.push('Regular Medications');
  if (medical.recentlyHospitalized === 'Yes') flags.push('Recent Hospitalization');
  if (medical.pregnant === 'Yes') flags.push('Pregnant');
  if (medical.highBloodPressure === 'Yes') flags.push('High Blood Pressure');
  if (medical.highCholesterol === 'Yes') flags.push('High Cholesterol');
  if (medical.diabetes === 'Yes') flags.push('Diabetes');
  if (medical.familyHeartAttack === 'Yes' || medical.familyStroke === 'Yes') flags.push('Family Cardiac/Stroke History <55');

  const needsClearance =
    medical.pregnant === 'Yes' ||
    medical.familyHeartAttack === 'Yes' ||
    medical.familyStroke === 'Yes' ||
    medical.highBloodPressure === 'Yes' ||
    medical.diabetes === 'Yes' ||
    medical.underDoctorsCare === 'Yes' ||
    medical.stressTestResult === 'Abnormal';

  return { flags, needsClearance };
}

function createInitialDb() {
  const today = getTodayISO();
  const ananyaSessions = buildFourDaySplitIncludingToday('07:00 AM');
  const rohanSessions = buildFourDaySplitIncludingToday('06:30 PM');
  const meeraSessions = buildFourDaySplitIncludingToday('08:30 AM');

  const ananya = {
    id: 'client-ananya',
    role: 'client',
    email: 'ananya@dikshafit.com',
    passwordHash: hashPassword('client123'),
    joinedAt: '2026-07-12',
    consentAt: '2026-07-12T06:30:00.000Z',
    consentVersion: CONSENT_VERSION,
    consentPublic: true,
    timezone: 'Asia/Kolkata',
    trainerNotes: 'Consented case study: 85 kg down to 69 kg over 5 months with 4 weekly sessions. Target 65 kg.',
    medical: {
      name: 'Ananya Sharma',
      date: '2026-07-12',
      telephone: '+91 98204 51120',
      dob: '1995-04-18',
      age: '31',
      height: '164 cm',
      weight: '69 kg',
      emergencyContact: 'Rajesh Sharma',
      relationship: 'Spouse',
      address: '402, Hillview Residency, Pune',
      phone: '+91 98204 51199',
      physician: 'Dr. Kavita Deshmukh',
      specialty: 'General Medicine',
      physicianAddress: 'Sahyadri Clinic, FC Road, Pune',
      physicianPhone: '+91 20 2553 8810',
      underDoctorsCare: 'No',
      underDoctorsCareExplain: '',
      lastPhysicalExam: '2026-06-20',
      exerciseStressTest: 'No',
      stressTestResult: '',
      regularMedications: 'No',
      regularMedicationsList: '',
      recentlyHospitalized: 'No',
      recentlyHospitalizedExplain: '',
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
    goals: {
      primaryGoal: 'Fat Loss & Lean Tone',
      startingWeight: 85,
      currentWeight: 69,
      targetWeight: 65,
      weeklySessionsTarget: 4,
      preferredTime: '07:00 AM',
      reminderEnabled: true,
      durationMonths: 5,
    },
    weeklySchedule: ananyaSessions,
    weightLog: [
      { date: '2026-07-12', weight: 85.0, note: 'Baseline intake' },
      { date: '2026-08-12', weight: 81.4, note: 'Month 1 — 4/4 sessions hit' },
      { date: '2026-09-12', weight: 77.8, note: 'Month 2 — strength up' },
      { date: '2026-10-12', weight: 74.5, note: 'Month 3 — -10 kg unlocked' },
      { date: '2026-11-12', weight: 71.2, note: 'Month 4 — metabolic finishers' },
      { date: today, weight: 69.0, note: 'Month 5 — steady 4/week cadence' },
    ],
    dailyChecklist: [
      { id: 'chk-1', label: 'Complete today’s scheduled workout session & watch clips', category: 'Session', done: false, xp: 60 },
      { id: 'chk-2', label: 'Hit 3.0 L water intake', category: 'Hydration', done: true, xp: 20 },
      { id: 'chk-3', label: '8,500+ daily steps outside gym', category: 'NEAT', done: true, xp: 25 },
      { id: 'chk-4', label: '90g+ protein across meals', category: 'Nutrition', done: false, xp: 30 },
      { id: 'chk-5', label: '10 min post-session mobility & stretch', category: 'Recovery', done: false, xp: 20 },
    ],
    gamification: {
      xp: 1840,
      streakDays: 19,
      weeklySessionsCompleted: 3,
      totalSessionsCompleted: 78,
      lastSessionDate: '2026-12-10',
    },
  };
  ananya.badges = computeBadges(ananya);

  const rohan = {
    id: 'client-rohan',
    role: 'client',
    email: 'rohan@dikshafit.com',
    passwordHash: hashPassword('client123'),
    joinedAt: '2026-09-01',
    consentAt: '2026-09-01T10:15:00.000Z',
    consentVersion: CONSENT_VERSION,
    consentPublic: false,
    timezone: 'Asia/Kolkata',
    trainerNotes: 'Mild controlled BP — obtain physician clearance note; monitor breathing on heavy compound lifts.',
    medical: {
      name: 'Rohan Kulkarni',
      date: '2026-09-01',
      telephone: '+91 97650 11234',
      dob: '1988-11-03',
      age: '38',
      height: '176 cm',
      weight: '88 kg',
      emergencyContact: 'Sneha Kulkarni',
      relationship: 'Sister',
      address: '18, Baner Road, Pune',
      phone: '+91 97650 11299',
      physician: 'Dr. Arvind Joshi',
      specialty: 'Cardiology',
      physicianAddress: 'Deenanath Clinic, Pune',
      physicianPhone: '+91 20 2544 1020',
      underDoctorsCare: 'Yes',
      underDoctorsCareExplain: 'Annual blood pressure checkup; cleared for moderate resistance training.',
      lastPhysicalExam: '2026-08-15',
      exerciseStressTest: 'Yes',
      stressTestResult: 'Normal',
      regularMedications: 'Yes',
      regularMedicationsList: 'Telmisartan 20mg once daily for mild hypertension.',
      recentlyHospitalized: 'No',
      recentlyHospitalizedExplain: '',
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
    goals: {
      primaryGoal: 'Body Recomposition & Stamina',
      startingWeight: 94,
      currentWeight: 88,
      targetWeight: 80,
      weeklySessionsTarget: 4,
      preferredTime: '06:30 PM',
      reminderEnabled: true,
      durationMonths: 3,
    },
    weeklySchedule: rohanSessions,
    weightLog: [
      { date: '2026-09-01', weight: 94.0, note: 'Baseline intake' },
      { date: '2026-10-01', weight: 91.8, note: 'Month 1 — steady zone 2 + weights' },
      { date: '2026-11-01', weight: 89.5, note: 'Month 2 — BP stabilized' },
      { date: today, weight: 88.0, note: 'Month 3 — steady progress' },
    ],
    dailyChecklist: [
      { id: 'chk-1', label: 'Complete today’s scheduled workout session & watch clips', category: 'Session', done: false, xp: 60 },
      { id: 'chk-2', label: 'Hit 3.0 L water intake', category: 'Hydration', done: false, xp: 20 },
      { id: 'chk-3', label: '8,500+ daily steps outside gym', category: 'NEAT', done: true, xp: 25 },
      { id: 'chk-4', label: '110g+ protein across meals', category: 'Nutrition', done: false, xp: 30 },
    ],
    gamification: {
      xp: 980,
      streakDays: 9,
      weeklySessionsCompleted: 2,
      totalSessionsCompleted: 36,
      lastSessionDate: '2026-12-09',
    },
  };
  rohan.badges = computeBadges(rohan);

  const meera = {
    id: 'client-meera',
    role: 'client',
    email: 'meera@dikshafit.com',
    passwordHash: hashPassword('client123'),
    joinedAt: '2026-10-15',
    consentAt: '2026-10-15T08:00:00.000Z',
    consentVersion: CONSENT_VERSION,
    consentPublic: false,
    timezone: 'Asia/Kolkata',
    trainerNotes: 'Building core stability & upper-body strength. Great consistency.',
    medical: {
      name: 'Meera Nair',
      date: '2026-10-15',
      telephone: '+91 99201 77432',
      dob: '1998-02-22',
      age: '28',
      height: '160 cm',
      weight: '61 kg',
      emergencyContact: 'Lakshmi Nair',
      relationship: 'Mother',
      address: '22, Koregaon Park, Pune',
      phone: '+91 99201 77400',
      physician: 'Dr. Ritu Rao',
      specialty: 'Family Medicine',
      physicianAddress: 'KP Health Hub, Pune',
      physicianPhone: '+91 20 2612 4401',
      underDoctorsCare: 'No',
      underDoctorsCareExplain: '',
      lastPhysicalExam: '2026-09-28',
      exerciseStressTest: "Don't Know",
      stressTestResult: '',
      regularMedications: 'No',
      regularMedicationsList: '',
      recentlyHospitalized: 'No',
      recentlyHospitalizedExplain: '',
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
    goals: {
      primaryGoal: 'Strength & Athletic Conditioning',
      startingWeight: 66,
      currentWeight: 61,
      targetWeight: 58,
      weeklySessionsTarget: 4,
      preferredTime: '08:30 AM',
      reminderEnabled: true,
      durationMonths: 2,
    },
    weeklySchedule: meeraSessions,
    weightLog: [
      { date: '2026-10-15', weight: 66.0, note: 'Baseline intake' },
      { date: '2026-11-15', weight: 63.1, note: 'Month 1 — steady lifts' },
      { date: today, weight: 61.0, note: 'Month 2 — 5 kg delta' },
    ],
    dailyChecklist: [
      { id: 'chk-1', label: 'Complete today’s scheduled workout session & watch clips', category: 'Session', done: true, xp: 60 },
      { id: 'chk-2', label: 'Hit 3.0 L water intake', category: 'Hydration', done: true, xp: 20 },
      { id: 'chk-3', label: '8,500+ daily steps outside gym', category: 'NEAT', done: true, xp: 25 },
      { id: 'chk-4', label: '85g+ protein across meals', category: 'Nutrition', done: true, xp: 30 },
    ],
    gamification: {
      xp: 1210,
      streakDays: 15,
      weeklySessionsCompleted: 4,
      totalSessionsCompleted: 28,
      lastSessionDate: today,
    },
  };
  meera.badges = computeBadges(meera);

  return {
    admin: {
      id: 'admin-diksha',
      role: 'admin',
      name: 'Diksha Verma',
      title: 'Head Physical & Transformation Coach',
      email: 'diksha@dikshafit.com',
      passwordHash: hashPassword('diksha123'),
    },
    clients: [ananya, rohan, meera],
    leads: [],
    sessions: {},
  };
}

function loadDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    const seeded = createInitialDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.sessions) parsed.sessions = {};
    if (!parsed.clients) parsed.clients = [];
    if (!parsed.leads) parsed.leads = [];
    return parsed;
  } catch {
    const seeded = createInitialDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
}

function saveDb(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function sanitizeClient(client) {
  const { passwordHash, ...safe } = client;
  const { flags, needsClearance } = evaluateMedicalClearance(client.medical);
  return {
    ...safe,
    medicalFlags: flags,
    needsClearance,
    badges: computeBadges(client),
  };
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function authenticate(req, db) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !db.sessions[token]) return null;
  return { token, session: db.sessions[token] };
}

function getDailyQuote() {
  const quotes = loadQuotes();
  const now = new Date();
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const diff = now - startOfYear;
  const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));
  const quote = quotes[dayOfYear % quotes.length];
  return {
    date: getTodayISO(),
    dayOfYear,
    totalQuotes: quotes.length,
    ...quote,
  };
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname.startsWith('/api/')) {
    const db = loadDb();

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, today: getTodayISO(), day: getTodayDayName() });
      }

      if (req.method === 'GET' && pathname === '/api/quote') {
        return sendJson(res, 200, getDailyQuote());
      }

      // Public portfolio only exposes transformations with consentPublic === true
      if (req.method === 'GET' && pathname === '/api/public/showcase') {
        const consented = db.clients
          .filter((c) => c.consentPublic === true)
          .map((c) => ({
            name: c.medical?.name ? `${c.medical.name.split(' ')[0]} ${c.medical.name.split(' ')[1]?.[0] || ''}.` : 'Client',
            primaryGoal: c.goals?.primaryGoal,
            durationMonths: c.goals?.durationMonths || 5,
            weeklySessionsTarget: c.goals?.weeklySessionsTarget || 4,
            startingWeight: c.goals?.startingWeight,
            currentWeight: c.goals?.currentWeight,
            targetWeight: c.goals?.targetWeight,
            weightLog: c.weightLog,
          }));
        return sendJson(res, 200, { transformations: consented, quote: getDailyQuote() });
      }

      if (req.method === 'POST' && pathname === '/api/leads') {
        const body = await readBody(req);
        const name = String(body.name || '').trim();
        const phone = String(body.phone || '').trim();
        const goal = String(body.goal || '').trim();
        if (!name || !phone) {
          return sendJson(res, 400, { error: 'Name and phone/WhatsApp are required.' });
        }
        db.leads.push({
          id: `lead-${crypto.randomBytes(4).toString('hex')}`,
          name,
          phone,
          goal,
          createdAt: new Date().toISOString(),
        });
        saveDb(db);
        return sendJson(res, 201, { ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/auth/login') {
        const { email, password } = await readBody(req);
        const normalizedEmail = String(email || '').trim().toLowerCase();

        if (normalizedEmail === db.admin.email.toLowerCase()) {
          if (!verifyPassword(String(password || ''), db.admin.passwordHash)) {
            return sendJson(res, 401, { error: 'Invalid credentials' });
          }
          const token = crypto.randomBytes(24).toString('hex');
          db.sessions[token] = { userId: db.admin.id, role: 'admin', createdAt: Date.now() };
          saveDb(db);
          return sendJson(res, 200, {
            token,
            role: 'admin',
            user: { id: db.admin.id, role: 'admin', name: db.admin.name, title: db.admin.title, email: db.admin.email },
          });
        }

        const client = db.clients.find((c) => c.email.toLowerCase() === normalizedEmail);
        if (!client || !verifyPassword(String(password || ''), client.passwordHash)) {
          return sendJson(res, 401, { error: 'Invalid email or password' });
        }

        const token = crypto.randomBytes(24).toString('hex');
        db.sessions[token] = { userId: client.id, role: 'client', createdAt: Date.now() };
        saveDb(db);
        return sendJson(res, 200, { token, role: 'client', user: sanitizeClient(client) });
      }

      if (req.method === 'POST' && pathname === '/api/auth/signup') {
        const body = await readBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!email || password.length < 4) {
          return sendJson(res, 400, { error: 'Valid email and password (min 4 chars) are required.' });
        }
        if (body.consentAccepted !== true) {
          return sendJson(res, 400, { error: 'Explicit health-data privacy consent is required before submitting medical history.' });
        }
        if (email === db.admin.email.toLowerCase() || db.clients.some((c) => c.email.toLowerCase() === email)) {
          return sendJson(res, 409, { error: 'An account with this email already exists.' });
        }

        const medical = body.medical || {};
        if (!medical.name) {
          return sendJson(res, 400, { error: 'Full Name is required in the Medical History Review Form.' });
        }

        const startWeight = Number(body.goals?.startingWeight || parseFloat(medical.weight) || 70);
        const currentWeight = Number(body.goals?.currentWeight || parseFloat(medical.weight) || startWeight);
        const targetWeight = Number(body.goals?.targetWeight || Math.max(45, startWeight - 8));
        const weeklySessionsTarget = Number(body.goals?.weeklySessionsTarget || 4);
        const preferredTime = body.goals?.preferredTime || '07:00 AM';

        const today = getTodayISO();
        const newClient = {
          id: `client-${crypto.randomBytes(6).toString('hex')}`,
          role: 'client', // Sign-up always creates role='client'
          email,
          passwordHash: hashPassword(password),
          joinedAt: today,
          consentAt: new Date().toISOString(),
          consentVersion: CONSENT_VERSION,
          consentPublic: Boolean(body.consentPublic),
          timezone: body.timezone || 'Asia/Kolkata',
          trainerNotes: body.goals?.notes || 'New client intake submitted. Medical review completed.',
          medical: {
            ...medical,
            date: medical.date || today,
            weight: medical.weight || `${currentWeight} kg`,
          },
          goals: {
            primaryGoal: body.goals?.primaryGoal || 'Fat Loss & Conditioning',
            startingWeight: startWeight,
            currentWeight,
            targetWeight,
            weeklySessionsTarget,
            preferredTime,
            reminderEnabled: true,
            durationMonths: 1,
          },
          weeklySchedule: buildFourDaySplitIncludingToday(preferredTime),
          weightLog: [{ date: today, weight: currentWeight, note: 'Initial Medical Intake Baseline' }],
          dailyChecklist: [
            { id: 'chk-1', label: 'Complete today’s scheduled workout session & watch clips', category: 'Session', done: false, xp: 60 },
            { id: 'chk-2', label: 'Hit 3.0 L water intake', category: 'Hydration', done: false, xp: 20 },
            { id: 'chk-3', label: '8,500+ daily steps outside gym', category: 'NEAT', done: false, xp: 25 },
            { id: 'chk-4', label: 'Hit daily protein target', category: 'Nutrition', done: false, xp: 30 },
            { id: 'chk-5', label: '10 min post-session mobility & stretch', category: 'Recovery', done: false, xp: 20 },
          ],
          gamification: {
            xp: 100,
            streakDays: 1,
            weeklySessionsCompleted: 0,
            totalSessionsCompleted: 0,
            lastSessionDate: '',
          },
        };
        newClient.badges = computeBadges(newClient);

        db.clients.push(newClient);
        const token = crypto.randomBytes(24).toString('hex');
        db.sessions[token] = { userId: newClient.id, role: 'client', createdAt: Date.now() };
        saveDb(db);

        return sendJson(res, 201, { token, role: 'client', user: sanitizeClient(newClient) });
      }

      if (req.method === 'GET' && pathname === '/api/me') {
        const auth = authenticate(req, db);
        if (!auth) return sendJson(res, 401, { error: 'Unauthorized' });
        if (auth.session.role === 'admin') {
          return sendJson(res, 200, {
            role: 'admin',
            user: { id: db.admin.id, role: 'admin', name: db.admin.name, title: db.admin.title, email: db.admin.email },
          });
        }
        const client = db.clients.find((c) => c.id === auth.session.userId);
        if (!client) return sendJson(res, 404, { error: 'Client not found' });
        return sendJson(res, 200, { role: 'client', user: sanitizeClient(client) });
      }

      if (req.method === 'POST' && pathname === '/api/auth/logout') {
        const auth = authenticate(req, db);
        if (auth) {
          delete db.sessions[auth.token];
          saveDb(db);
        }
        return sendJson(res, 200, { ok: true });
      }

      // Admin-only routes
      if (req.method === 'GET' && pathname === '/api/admin/clients') {
        const auth = authenticate(req, db);
        if (!auth || auth.session.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin access required' });
        }
        return sendJson(res, 200, { clients: db.clients.map(sanitizeClient), leads: db.leads || [] });
      }

      const adminExcelMatch = pathname.match(/^\/api\/admin\/clients\/([^/]+)\/excel$/);
      if (adminExcelMatch && req.method === 'GET') {
        const auth = authenticate(req, db);
        if (!auth || auth.session.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin-only Excel export endpoint' });
        }
        const clientId = decodeURIComponent(adminExcelMatch[1]);
        const client = db.clients.find((c) => c.id === clientId);
        if (!client) return sendJson(res, 404, { error: 'Client not found' });
        return sendJson(res, 200, { client: sanitizeClient(client), exportedAt: new Date().toISOString() });
      }

      const clientMatch = pathname.match(/^\/api\/clients\/([^/]+)(?:\/(.*))?$/);
      if (clientMatch) {
        const auth = authenticate(req, db);
        if (!auth) return sendJson(res, 401, { error: 'Unauthorized' });
        const clientId = decodeURIComponent(clientMatch[1]);
        const subRoute = clientMatch[2] || '';
        const clientIdx = db.clients.findIndex((c) => c.id === clientId);
        if (clientIdx === -1) return sendJson(res, 404, { error: 'Client not found' });
        const client = db.clients[clientIdx];

        const isAllowed = auth.session.role === 'admin' || auth.session.userId === client.id;
        if (!isAllowed) return sendJson(res, 403, { error: 'Forbidden' });

        if (req.method === 'GET' && subRoute === '') {
          return sendJson(res, 200, { client: sanitizeClient(client) });
        }

        if (req.method === 'GET' && subRoute === 'export-json') {
          return sendJson(res, 200, { exportedAt: new Date().toISOString(), client: sanitizeClient(client) });
        }

        if (req.method === 'DELETE' && subRoute === '') {
          db.clients.splice(clientIdx, 1);
          for (const [tok, sess] of Object.entries(db.sessions)) {
            if (sess.userId === clientId) delete db.sessions[tok];
          }
          saveDb(db);
          return sendJson(res, 200, { deleted: true });
        }

        if (req.method === 'PUT' && subRoute === '') {
          const body = await readBody(req);
          if (body.medical) client.medical = { ...client.medical, ...body.medical };
          if (body.goals) client.goals = { ...client.goals, ...body.goals };
          if (typeof body.consentPublic === 'boolean') client.consentPublic = body.consentPublic;
          if (typeof body.trainerNotes === 'string' && auth.session.role === 'admin') {
            client.trainerNotes = body.trainerNotes;
          }
          client.badges = computeBadges(client);
          saveDb(db);
          return sendJson(res, 200, { client: sanitizeClient(client) });
        }

        if (req.method === 'POST' && subRoute === 'weight') {
          const { weight, note } = await readBody(req);
          const numeric = Number(weight);
          if (!Number.isFinite(numeric) || numeric < 25 || numeric > 300) {
            return sendJson(res, 400, { error: 'Enter a valid weight in kg (25–300).' });
          }
          const today = getTodayISO();
          client.goals.currentWeight = Number(numeric.toFixed(1));
          client.medical.weight = `${client.goals.currentWeight} kg`;
          client.weightLog.push({
            date: today,
            weight: client.goals.currentWeight,
            note: String(note || 'Check-in update'),
          });
          client.gamification.xp += 35;
          client.badges = computeBadges(client);
          saveDb(db);
          return sendJson(res, 200, { client: sanitizeClient(client) });
        }

        if (req.method === 'POST' && subRoute === 'checklist/toggle') {
          const { itemId } = await readBody(req);
          const item = (client.dailyChecklist || []).find((i) => i.id === itemId);
          if (!item) return sendJson(res, 404, { error: 'Checklist item not found' });
          item.done = !item.done;
          client.gamification.xp = Math.max(0, client.gamification.xp + (item.done ? item.xp : -item.xp));
          client.badges = computeBadges(client);
          saveDb(db);
          return sendJson(res, 200, { client: sanitizeClient(client) });
        }

        if (req.method === 'POST' && subRoute === 'sessions/complete') {
          const today = getTodayISO();
          if (client.gamification.lastSessionDate !== today) {
            client.gamification.lastSessionDate = today;
            client.gamification.totalSessionsCompleted += 1;
            const target = Number(client.goals.weeklySessionsTarget || 4);
            client.gamification.weeklySessionsCompleted = Math.min(target, client.gamification.weeklySessionsCompleted + 1);
            client.gamification.streakDays += 1;
            client.gamification.xp += 80;
          }
          const sessionChk = (client.dailyChecklist || []).find((c) => c.category === 'Session');
          if (sessionChk) sessionChk.done = true;
          client.badges = computeBadges(client);
          saveDb(db);
          return sendJson(res, 200, { client: sanitizeClient(client) });
        }

        if (req.method === 'PUT' && subRoute === 'plan') {
          if (auth.session.role !== 'admin') {
            return sendJson(res, 403, { error: 'Only Diksha (Admin) can update training plans.' });
          }
          const { weeklySchedule, trainerNotes, goals } = await readBody(req);
          if (Array.isArray(weeklySchedule)) client.weeklySchedule = weeklySchedule;
          if (typeof trainerNotes === 'string') client.trainerNotes = trainerNotes;
          if (goals && typeof goals === 'object') client.goals = { ...client.goals, ...goals };
          client.badges = computeBadges(client);
          saveDb(db);
          return sendJson(res, 200, { client: sanitizeClient(client) });
        }
      }

      return sendJson(res, 404, { error: 'API route not found' });
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Internal server error' });
    }
  }

  let relPath = pathname === '/' ? '/index.html' : pathname;
  relPath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(PUBLIC_DIR, relPath);

  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(filePath).pipe(res);
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Diksha Fitness Platform running at http://localhost:${PORT}`);
  });
}

module.exports = {
  server,
  computeBadges,
  evaluateMedicalClearance,
  buildFourDaySplitIncludingToday,
};
