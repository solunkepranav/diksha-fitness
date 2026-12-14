const { randomToken, sha256 } = require('../../lib/crypto');
const { getUserLocalDate, addDaysToDateStr, localDateTimeToUtcIso, getUserLocalWeekday, normalizeTimezone } = require('../../lib/time');
const { awardXp, recalculateLeaderboards } = require('../../lib/gamification');
const { writeAuditLog } = require('./usersRepo');

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DEFAULT_CLIPS = [
  { id: 'clip-squat-lunge', title: 'Lower Body Goblet & Lunge Form', presetKey: 'squat-lunge', cues: 'Chest proud, knees track toes, 3-sec descent.' },
  { id: 'clip-hinge-row', title: 'Hip Hinge, RDL & Row Mechanics', presetKey: 'hinge-row', cues: 'Hinge hips back, soft knees, flat spine.' },
  { id: 'clip-push-press', title: 'Upper Push & Overhead Lockout', presetKey: 'push-press', cues: 'Ribs tucked, controlled eccentric.' },
  { id: 'clip-core-plank', title: 'Core Brace, Plank & Mobility', presetKey: 'core-plank', cues: 'Lock pelvis still; breathe calmly.' },
  { id: 'clip-hiit-burpee', title: 'Low-Impact Conditioning Flow', presetKey: 'hiit-burpee', cues: 'Steady pace, braced plank.' },
];

async function ensureDefaultClips(db) {
  const nowIso = new Date().toISOString();
  for (const c of DEFAULT_CLIPS) {
    await db.run(
      `INSERT INTO clips (id, title, preset_key, video_url, thumbnail_url, duration_sec, cues, is_rest_day, created_at)
       VALUES (?, ?, ?, '', '', 45, ?, 0, ?)
       ON CONFLICT (id) DO NOTHING`,
      [c.id, c.title, c.presetKey, c.cues, nowIso]
    );
  }
}

function buildDefaultRecurringPlan(preferredTime = '07:00 AM', timezone = 'Asia/Kolkata', preferredDays = null) {
  const validDays = Array.isArray(preferredDays)
    ? preferredDays.filter((d) => WEEKDAYS.includes(d))
    : [];
  const todayDay = getUserLocalWeekday(timezone);
  const todayIdx = Math.max(0, WEEKDAYS.indexOf(todayDay));
  const days = validDays.length > 0
    ? validDays
    : [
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
      mode: 'gym',
      location: 'Diksha Studio',
      notes: 'Keep core braced on goblet squats. Rest 45s between supersets.',
      exercises: [
        { id: 'ex-1', name: 'Goblet Squats', sets: '4 × 12 reps', clipPreset: 'squat-lunge', clipUrl: 'https://www.youtube.com/watch?v=lRYBbchqxtI', cue: 'Chest proud, knees track toes, 3-sec descent.' },
        { id: 'ex-2', name: 'Romanian Deadlifts', sets: '3 × 12 reps', clipPreset: 'hinge-row', clipUrl: 'https://www.youtube.com/watch?v=hu3jRvTc_po', cue: 'Hinge hips back, soft knees, flat spine.' },
        { id: 'ex-3', name: 'Reverse Lunges', sets: '3 × 10/leg', clipPreset: 'squat-lunge', clipUrl: 'https://www.youtube.com/watch?v=TI2U-RfbALY', cue: 'Drive cleanly through the front heel.' },
        { id: 'ex-4', name: 'Plank Shoulder Taps', sets: '3 × 30 sec', clipPreset: 'core-plank', clipUrl: 'https://www.youtube.com/watch?v=eyeuugrpLYA', cue: 'Lock pelvis still; zero hip sway.' },
      ],
    },
    {
      focus: 'Upper Body Push/Pull + Posture Sculpt',
      durationMin: 45,
      time: preferredTime,
      clipPreset: 'push-press',
      clipUrl: '',
      mode: 'gym',
      location: 'Diksha Studio',
      notes: 'Controlled eccentric phase; focus on scapular retraction.',
      exercises: [
        { id: 'ex-1', name: 'Incline Push-Ups', sets: '4 × 10 reps', clipPreset: 'push-press', clipUrl: 'https://www.youtube.com/watch?v=NEdo_I3OuVk', cue: 'Elbows at 45°, full chest reach.' },
        { id: 'ex-2', name: 'Single-Arm Dumbbell Row', sets: '4 × 12/side', clipPreset: 'hinge-row', clipUrl: 'https://www.youtube.com/watch?v=i9BJwVCK5VQ', cue: 'Pull elbow toward hip pocket, pause at top.' },
        { id: 'ex-3', name: 'Overhead Arnold Press', sets: '3 × 12 reps', clipPreset: 'push-press', clipUrl: 'https://www.youtube.com/watch?v=AjB-UXErljM', cue: 'Ribs tucked, smooth overhead lockout.' },
        { id: 'ex-4', name: 'Dead Bug Core Control', sets: '3 × 12 reps', clipPreset: 'core-plank', clipUrl: 'https://www.youtube.com/watch?v=o4GKiEoYClI', cue: 'Press lower back gently into mat.' },
      ],
    },
    {
      focus: 'Full-Body Conditioning + Core Burn',
      durationMin: 45,
      time: preferredTime,
      clipPreset: 'hiit-burpee',
      clipUrl: '',
      mode: 'gym',
      location: 'Diksha Studio',
      notes: 'Keep heart rate steady; hydrate every 10 minutes.',
      exercises: [
        { id: 'ex-1', name: 'Kettlebell Swings', sets: '4 × 15 reps', clipPreset: 'hinge-row', clipUrl: 'https://www.youtube.com/watch?v=bDCeXbMJVNs', cue: 'Snap hips crisply; arms act as ropes.' },
        { id: 'ex-2', name: 'Low-Impact Step Burpees', sets: '3 × 10 reps', clipPreset: 'hiit-burpee', clipUrl: 'https://www.youtube.com/watch?v=2ePtlnzct3I', cue: 'Braced plank, crisp stand-up.' },
        { id: 'ex-3', name: 'Mountain Climbers', sets: '3 × 35 sec', clipPreset: 'hiit-burpee', clipUrl: 'https://www.youtube.com/watch?v=7W4JEfEKuC4', cue: 'Hands stacked under shoulders, steady rhythm.' },
        { id: 'ex-4', name: 'Hollow Hold', sets: '3 × 25 sec', clipPreset: 'core-plank', clipUrl: 'https://www.youtube.com/watch?v=KgkU7yAEW90', cue: 'Chin slightly tucked, breathe steadily.' },
      ],
    },
    {
      focus: 'Glute & Core + Active Mobility',
      durationMin: 50,
      time: preferredTime,
      clipPreset: 'core-plank',
      clipUrl: '',
      mode: 'gym',
      location: 'Diksha Studio',
      notes: 'Finish with 8 minutes of hip flexor & thoracic decompression.',
      exercises: [
        { id: 'ex-1', name: 'Hip Thrusts', sets: '4 × 15 reps', clipPreset: 'hinge-row', clipUrl: 'https://www.youtube.com/watch?v=7oZ_S73UdXU', cue: 'Pause 2 sec at peak contraction.' },
        { id: 'ex-2', name: 'Sumo Squat Pulses', sets: '3 × 15 reps', clipPreset: 'squat-lunge', clipUrl: 'https://www.youtube.com/watch?v=7efNOmA0ClA', cue: 'Wide stance, upright torso.' },
        { id: 'ex-3', name: 'Side Plank Reach-Throughs', sets: '3 × 10/side', clipPreset: 'core-plank', clipUrl: 'https://www.youtube.com/watch?v=-ruAdV34H54', cue: 'Lift bottom hip high.' },
        { id: 'ex-4', name: 'Thoracic Flow & Stretch', sets: '2 × 4 min', clipPreset: 'core-plank', clipUrl: 'https://www.youtube.com/watch?v=hhvHpsxKjXw', cue: 'Slow nasal inhales, long exhales.' },
      ],
    },
  ];

  return days.map((day, idx) => ({
    day,
    ...templates[idx % templates.length],
  }));
}

async function generateUpcomingSessions(db, clientId, recurringPlan, timezone = 'Asia/Kolkata', weeks = 8) {
  await ensureDefaultClips(db);
  const tz = normalizeTimezone(timezone);
  const todayLocal = getUserLocalDate(tz);
  const nowIso = new Date().toISOString();
  const planByDay = new Map();
  for (const item of recurringPlan || []) {
    if (item && item.day) planByDay.set(item.day, item);
  }

  const totalDays = weeks * 7;
  for (let offset = 0; offset < totalDays; offset++) {
    const dateStr = addDaysToDateStr(todayLocal, offset);
    const weekday = getUserLocalWeekday(tz, new Date(`${dateStr}T12:00:00Z`));
    const tmpl = planByDay.get(weekday);
    if (!tmpl) continue;

    const startsAt = localDateTimeToUtcIso(dateStr, tmpl.time || '07:00 AM', tz);
    if (new Date(startsAt).getTime() <= Date.now()) continue;
    const clipId = tmpl.clipId || `clip-${tmpl.clipPreset || 'squat-lunge'}`;
    await db.run(
      `INSERT INTO sessions (
         id, client_id, starts_at, duration_min, title, plan_json, mode, location, clip_id, status, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)
       ON CONFLICT (client_id, starts_at) DO NOTHING`,
      [
        `sess-${randomToken(7)}`,
        clientId,
        startsAt,
        Number(tmpl.durationMin || 45),
        tmpl.focus || 'Training Session',
        JSON.stringify({ exercises: tmpl.exercises || [], clipUrl: tmpl.clipUrl || '', notes: tmpl.notes || '' }),
        tmpl.mode || 'gym',
        tmpl.location || 'Diksha Studio',
        clipId,
        nowIso,
      ]
    );
  }
}

async function topUpUpcomingSessions(db, weeks = 8) {
  const clients = await db.all(
    `SELECT u.id, u.timezone, p.recurring_plan_json
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     WHERE u.role = 'client'`
  );
  let toppedUp = 0;
  for (const c of clients) {
    let plan = [];
    try {
      plan = JSON.parse(c.recurring_plan_json || '[]');
    } catch {
      plan = [];
    }
    if (!Array.isArray(plan) || plan.length === 0) continue;
    await generateUpcomingSessions(db, c.id, plan, c.timezone || 'Asia/Kolkata', weeks);
    toppedUp += 1;
  }
  return toppedUp;
}

async function adminCreateOneOffSession(db, clientId, data, adminId, ip) {
  await ensureDefaultClips(db);
  const id = `sess-${randomToken(7)}`;
  const nowIso = new Date().toISOString();
  const clipId = data.clipId || 'clip-squat-lunge';
  const clipRow = await db.get('SELECT * FROM clips WHERE id = ?', [clipId]);
  const clipUrl = data.clipUrl || clipRow?.video_url || '';
  await db.run(
    `INSERT INTO sessions (
       id, client_id, starts_at, duration_min, title, plan_json, mode, location, clip_id, status, trainer_note, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
    [
      id,
      clientId,
      data.startsAt,
      Number(data.durationMin || 45),
      data.title || 'One-off Session',
      JSON.stringify({ exercises: [], clipUrl, notes: data.notes || '' }),
      data.mode || 'gym',
      data.location || 'Diksha Studio',
      clipRow ? clipRow.id : 'clip-squat-lunge',
      data.trainerNote || '',
      nowIso,
    ]
  );
  await writeAuditLog(db, {
    actorId: adminId,
    actorRole: 'admin',
    action: 'ADMIN_CREATE_SESSION',
    targetClientId: clientId,
    meta: { sessionId: id, startsAt: data.startsAt },
    ip,
  });
  return db.get('SELECT * FROM sessions WHERE id = ?', [id]);
}

async function markPastSessionsMissed(db, nowDate = new Date()) {
  const cutoffMs = nowDate.getTime();
  const scheduled = await db.all("SELECT id, starts_at, duration_min FROM sessions WHERE status = 'scheduled'");
  let changed = 0;
  for (const s of scheduled) {
    const endMs = new Date(s.starts_at).getTime() + Number(s.duration_min || 45) * 60 * 1000;
    if (endMs < cutoffMs) {
      const info = await db.run("UPDATE sessions SET status = 'missed' WHERE id = ? AND status = 'scheduled'", [s.id]);
      changed += info.changes;
    }
  }
  return changed;
}

async function awardSessionVerifiedXp(db, clientId, sessionId) {
  const user = await db.get('SELECT timezone FROM users WHERE id = ?', [clientId]);
  const eventDate = getUserLocalDate(user?.timezone || 'Asia/Kolkata');

  await db.run(
    `INSERT INTO daily_activity (client_id, activity_date, had_session)
     VALUES (?, ?, 1)
     ON CONFLICT(client_id, activity_date) DO UPDATE SET had_session = 1`,
    [clientId, eventDate]
  );

  const res = await awardXp(db, clientId, {
    amount: 100,
    reason: 'session_verified',
    refId: `session:${sessionId}`,
    eventDate,
  });
  await recalculateLeaderboards(db);
  return res;
}

async function regenerateCheckinCode(db, { sessionId = null, adminId = null, ttlMinutes = 120 }) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000).toISOString();
  const id = `chkcode-${randomToken(6)}`;

  await db.run(
    `INSERT INTO gym_checkin_codes (
       id, session_id, code_hash, valid_from, expires_at, max_attempts, failed_attempts, locked_until, regenerated_by, created_at
     ) VALUES (?, ?, ?, ?, ?, 5, 0, NULL, ?, ?)`,
    [id, sessionId, sha256(code), now.toISOString(), expiresAt, adminId, now.toISOString()]
  );

  return { id, code, expiresAt };
}

async function clientCompleteSession(db, clientId, sessionId, checkinCode = '') {
  const sess = await db.get('SELECT * FROM sessions WHERE id = ? AND client_id = ?', [sessionId, clientId]);
  if (!sess) {
    const err = new Error('Session not found.');
    err.status = 404;
    throw err;
  }
  if (sess.status === 'completed') return { session: sess, awarded: 0, levelUp: null, newlyUnlocked: [] };

  const prof = await db.get('SELECT consent_at, dob, emergency_contact FROM client_profiles WHERE user_id = ?', [clientId]);
  if (!prof || !prof.consent_at || !prof.dob || !prof.emergency_contact) {
    const err = new Error('Please finish your health check before confirming a session.');
    err.status = 403;
    throw err;
  }

  const nowIso = new Date().toISOString();
  if (checkinCode) {
    const codeRow = await db.get(
      `SELECT * FROM gym_checkin_codes
       WHERE (session_id = ? OR session_id IS NULL) AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`,
      [sessionId, nowIso]
    );

    if (!codeRow) {
      const err = new Error('No active gym check-in code available.');
      err.status = 400;
      throw err;
    }
    if (codeRow.locked_until && new Date(codeRow.locked_until).getTime() > Date.now()) {
      const err = new Error('Check-in code attempts temporarily locked.');
      err.status = 429;
      throw err;
    }
    if (sha256(String(checkinCode).trim()) !== codeRow.code_hash) {
      const fails = Number(codeRow.failed_attempts) + 1;
      const locked = fails >= Number(codeRow.max_attempts) ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await db.run('UPDATE gym_checkin_codes SET failed_attempts = ?, locked_until = ? WHERE id = ?', [
        fails,
        locked,
        codeRow.id,
      ]);
      const err = new Error('Invalid gym check-in code.');
      err.status = 400;
      throw err;
    }

    let xpRes = { awarded: 0, levelUp: null, newlyUnlocked: [] };
    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE sessions SET status = 'completed', checkin_code_used = ?, completed_at = ? WHERE id = ?`,
        [codeRow.id, nowIso, sessionId]
      );
      xpRes = await awardSessionVerifiedXp(tx, clientId, sessionId);
    });
    return { session: await db.get('SELECT * FROM sessions WHERE id = ?', [sessionId]), ...xpRes };
  }

  await db.run("UPDATE sessions SET status = 'pending_verification' WHERE id = ?", [sessionId]);
  return {
    session: await db.get('SELECT * FROM sessions WHERE id = ?', [sessionId]),
    awarded: 0,
    levelUp: null,
    newlyUnlocked: [],
  };
}

async function getPendingSessionsForAdmin(db) {
  const todayLocal = getUserLocalDate('Asia/Kolkata');
  return db.all(
    `SELECT s.*, u.name AS client_name, u.email AS client_email, u.timezone AS client_timezone
     FROM sessions s
     JOIN users u ON u.id = s.client_id
     WHERE s.status = 'pending_verification'
        OR (s.status = 'scheduled' AND SUBSTR(s.starts_at, 1, 10) = ?)
     ORDER BY s.starts_at ASC`,
    [todayLocal]
  );
}

async function adminPatchSession(db, sessionId, patch, adminId, ip) {
  const sess = await db.get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
  if (!sess) {
    const err = new Error('Session not found.');
    err.status = 404;
    throw err;
  }
  if (patch.status === 'completed') {
    const prof = await db.get('SELECT consent_at, dob, emergency_contact FROM client_profiles WHERE user_id = ?', [sess.client_id]);
    if (!prof || !prof.consent_at || !prof.dob || !prof.emergency_contact) {
      const err = new Error('Cannot verify session: client has not completed their health check.');
      err.status = 403;
      throw err;
    }
  }

  await db.transaction(async (tx) => {
    if (patch.startsAt && patch.startsAt !== sess.starts_at) {
      const newId = `sess-${randomToken(7)}`;
      const nowIso = new Date().toISOString();
      await tx.run(
        `INSERT INTO sessions (
           id, client_id, starts_at, duration_min, title, plan_json, mode, location, clip_id, status, trainer_note, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
        [
          newId,
          sess.client_id,
          patch.startsAt,
          patch.durationMin ?? sess.duration_min,
          patch.title ?? sess.title,
          sess.plan_json,
          patch.mode ?? sess.mode,
          patch.location ?? sess.location,
          sess.clip_id,
          patch.trainerNote ?? sess.trainer_note,
          nowIso,
        ]
      );
      await tx.run("UPDATE sessions SET status = 'rescheduled', rescheduled_to_id = ? WHERE id = ?", [
        newId,
        sessionId,
      ]);
    } else {
      const updates = [];
      const args = [];
      if (patch.durationMin !== undefined) { updates.push('duration_min = ?'); args.push(patch.durationMin); }
      if (patch.title !== undefined) { updates.push('title = ?'); args.push(patch.title); }
      if (patch.mode !== undefined) { updates.push('mode = ?'); args.push(patch.mode); }
      if (patch.location !== undefined) { updates.push('location = ?'); args.push(patch.location); }
      if (patch.trainerNote !== undefined) { updates.push('trainer_note = ?'); args.push(patch.trainerNote); }
      if (patch.status !== undefined) {
        updates.push('status = ?');
        args.push(patch.status);
        if (patch.status === 'completed') {
          updates.push('verified_by_trainer = 1');
          updates.push('completed_at = ?');
          args.push(new Date().toISOString());
        }
      }
      if (updates.length > 0) {
        args.push(sessionId);
        await tx.run(`UPDATE sessions SET ${updates.join(', ')} WHERE id = ?`, args);
      }
      if (patch.status === 'completed') {
        await awardSessionVerifiedXp(tx, sess.client_id, sessionId);
        await writeAuditLog(tx, {
          actorId: adminId,
          actorRole: 'admin',
          action: 'ADMIN_VERIFY_SESSION',
          targetClientId: sess.client_id,
          meta: { sessionId },
          ip,
        });
      }
    }
  });

  return db.get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
}

module.exports = {
  DEFAULT_CLIPS,
  ensureDefaultClips,
  buildDefaultRecurringPlan,
  generateUpcomingSessions,
  topUpUpcomingSessions,
  adminCreateOneOffSession,
  markPastSessionsMissed,
  awardSessionVerifiedXp,
  regenerateCheckinCode,
  clientCompleteSession,
  adminPatchSession,
  getPendingSessionsForAdmin,
};
