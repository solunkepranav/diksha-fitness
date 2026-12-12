const fs = require('node:fs');
const path = require('node:path');
const { randomToken } = require('../lib/crypto');
const { createClient } = require('./repositories/clientsRepo');
const { createPasswordReset } = require('./repositories/usersRepo');

const LEGACY_SEEDED_IDS = new Set(['client-ananya', 'client-rohan', 'client-meera']);
const LEGACY_SEEDED_EMAILS = new Set([
  'ananya@dikshafit.com',
  'rohan@dikshafit.com',
  'meera@dikshafit.com',
  'diksha@dikshafit.com',
]);

function importLegacyJsonIfPresent(db, dataDir) {
  const legacyPath = path.join(dataDir, 'db.json');
  if (!fs.existsSync(legacyPath)) return { imported: 0, skipped: 0 };

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(legacyPath, 'utf8'));
  } catch {
    return { imported: 0, skipped: 0 };
  }

  let imported = 0;
  let skipped = 0;

  for (const client of parsed.clients || []) {
    const email = String(client.email || '').trim().toLowerCase();
    if (!email || LEGACY_SEEDED_IDS.has(client.id) || LEGACY_SEEDED_EMAILS.has(email) || client.isSample) {
      skipped += 1;
      continue;
    }

    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) {
      skipped += 1;
      continue;
    }

    const med = client.medical || {};
    const goals = client.goals || {};
    const created = createClient(
      db,
      {
        email,
        password: randomToken(24), // Never import legacy passwordHash
        consentAccepted: true,
        consentPublic: false,
        timezone: client.timezone || 'Asia/Kolkata',
        goals: {
          primaryGoal: goals.primaryGoal || 'Fat Loss & Lean Tone',
          startingWeight: Number(goals.startingWeight || 70),
          targetWeight: Number(goals.targetWeight || 65),
          weeklySessionsTarget: Number(goals.weeklySessionsTarget || 4),
          preferredTime: goals.preferredTime || '07:00 AM',
          notes: client.trainerNotes || '',
        },
        medical: {
          ...med,
          name: med.name || email.split('@')[0],
          telephone: med.telephone || '0000000000',
          dob: med.dob || '1995-01-01',
          height: med.height || '165 cm',
          emergencyContact: med.emergencyContact || 'Emergency Contact',
          relationship: med.relationship || 'Family',
          address: med.address || 'Imported record',
          phone: med.phone || '0000000000',
        },
      },
      {
        id: client.id,
        unusablePassword: true,
        mustResetPassword: true, // Force password reset for imported clients
        emailVerified: false,
        consentAt: client.consentAt || new Date().toISOString(),
        joinedAt: client.joinedAt,
        trainerNotes: client.trainerNotes || '',
        durationMonths: goals.durationMonths || 1,
        initialCurrentWeight: Number(goals.currentWeight || goals.startingWeight || 70),
      }
    );

    // Import extra historical measurements beyond initial
    const existingLogs = client.weightLog || [];
    for (let i = 1; i < existingLogs.length; i++) {
      const entry = existingLogs[i];
      db.prepare(
        `INSERT INTO measurements (id, client_id, recorded_date, weight_kg, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        `meas-${randomToken(6)}`,
        created.id,
        entry.date || new Date().toISOString().slice(0, 10),
        Number(entry.weight),
        entry.note || 'Imported check-in',
        new Date().toISOString()
      );
    }

    createPasswordReset(db, created.id, 72);
    imported += 1;
  }

  fs.renameSync(legacyPath, `${legacyPath}.migrated`);
  return { imported, skipped };
}

module.exports = {
  importLegacyJsonIfPresent,
};
