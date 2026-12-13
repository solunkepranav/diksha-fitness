const { encryptJson, decryptJson, hashPassword, randomToken } = require('../../lib/crypto');
const { computeAgeFromDob, getUserLocalDate, normalizeTimezone } = require('../../lib/time');
const {
  rebuildGamification,
  levelFor,
  validateAlias,
  weeklyProgress,
  computeStreak,
  computeSafetyFlags,
  evaluateBadges,
  recalculateLeaderboards,
  leaveLeaderboard,
} = require('../../lib/gamification');
const { buildWaMeLink } = require('../../lib/channels/whatsapp');
const { writeAuditLog, createEmailVerification } = require('./usersRepo');
const { buildDefaultRecurringPlan, generateUpcomingSessions } = require('./sessionsRepo');

const CONSENT_VERSION = 'DPDP-2023-v1.0';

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

  return { needsClearance, clearanceFlags: flags };
}

async function appendMedicalVersion(db, clientId, medical, createdBy) {
  const latest = await db.get(
    'SELECT COALESCE(MAX(version_num), 0) AS max_v FROM medical_history_versions WHERE client_id = ?',
    [clientId]
  );
  const nextVersion = Number(latest?.max_v || 0) + 1;
  const { enc, iv, tag } = encryptJson(medical);
  const { needsClearance, clearanceFlags } = evaluateMedicalClearance(medical);
  const flagsJson = JSON.stringify(clearanceFlags);
  const nowIso = new Date().toISOString();

  await db.run(
    `INSERT INTO medical_history_versions (
       id, client_id, version_num, medical_enc, medical_iv, medical_tag,
       needs_clearance, clearance_flags_json, created_by, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      `mhv-${randomToken(8)}`,
      clientId,
      nextVersion,
      enc,
      iv,
      tag,
      needsClearance ? 1 : 0,
      flagsJson,
      createdBy,
      nowIso,
    ]
  );

  return { enc, iv, tag, needsClearance, clearanceFlags, flagsJson, versionNum: nextVersion };
}

async function createClient(db, payload, options = {}) {
  const email = String(payload.email).trim().toLowerCase();
  const existing = await db.get('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email]);
  if (existing) {
    const err = new Error('An account with this email already exists.');
    err.status = 409;
    throw err;
  }

  const isQuick = Boolean(payload.quickSignup);
  const goals = payload.goals || {};
  const tz = normalizeTimezone(payload.timezone);
  const nowIso = new Date().toISOString();
  const todayLocal = getUserLocalDate(tz);
  const userId = options.id || `client-${randomToken(6)}`;
  const startW = Number(goals.startingWeight || 70);
  const targetW = Number(goals.targetWeight || 65);
  const weeklyTarget = Number(goals.weeklySessionsTarget || 4);
  const preferredTime = goals.preferredTime || '07:00 AM';
  const recurringPlan = options.recurringPlan || buildDefaultRecurringPlan(preferredTime, tz);
  const passwordHash = options.unusablePassword
    ? hashPassword(randomToken(32))
    : options.preHashedPassword || hashPassword(payload.password);

  const medicalObj = isQuick
    ? {
        name: String(payload.name || '').trim(),
        date: todayLocal,
        onboardingStep: 2,
      }
    : {
        ...payload.medical,
        date: payload.medical.date || todayLocal,
        onboardingStep: 5,
      };
  const consentAtVal = options.consentAt !== undefined ? options.consentAt : isQuick ? '' : nowIso;

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO users (
         id, role, email, password_hash, name, timezone, email_verified, must_reset_password, is_sample, created_at, updated_at
       ) VALUES (?, 'client', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        email,
        passwordHash,
        medicalObj.name,
        tz,
        options.emailVerified ? 1 : 0,
        options.mustResetPassword ? 1 : 0,
        options.isSample ? 1 : 0,
        options.joinedAt ? `${options.joinedAt}T00:00:00.000Z` : nowIso,
        nowIso,
      ]
    );

    const { enc, iv, tag, needsClearance, flagsJson } = await appendMedicalVersion(tx, userId, medicalObj, userId);

    await tx.run(
      `INSERT INTO client_profiles (
         user_id, telephone, dob, height_cm, emergency_contact, emergency_relationship, address, emergency_phone,
         physician_name, physician_specialty, physician_address, physician_phone,
         medical_enc, medical_iv, medical_tag, needs_clearance, clearance_flags_json,
         consent_at, consent_version, consent_public, public_quote,
         primary_goal, starting_weight_kg, target_weight_kg, weekly_sessions_target, preferred_time,
         recurring_plan_json, trainer_notes, duration_months
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        medicalObj.telephone || '',
        medicalObj.dob || '',
        medicalObj.height || '',
        medicalObj.emergencyContact || '',
        medicalObj.relationship || '',
        medicalObj.address || '',
        medicalObj.phone || '',
        medicalObj.physician || '',
        medicalObj.specialty || '',
        medicalObj.physicianAddress || '',
        medicalObj.physicianPhone || '',
        enc,
        iv,
        tag,
        needsClearance ? 1 : 0,
        flagsJson,
        consentAtVal,
        CONSENT_VERSION,
        payload.consentPublic ? 1 : 0,
        options.publicQuote || null,
        goals.primaryGoal || 'Fat Loss & Lean Tone',
        startW,
        targetW,
        weeklyTarget,
        preferredTime,
        JSON.stringify(recurringPlan),
        options.trainerNotes || goals.notes || '',
        Number(options.durationMonths || 1),
      ]
    );

    const initialWeight = Number(options.initialCurrentWeight ?? startW);
    await tx.run(
      `INSERT INTO measurements (id, client_id, recorded_date, weight_kg, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [`meas-${randomToken(6)}`, userId, todayLocal, initialWeight, 'Initial intake measurement', nowIso]
    );

    await tx.run(
      `INSERT INTO reminder_preferences
         (client_id, channel, push_enabled, email_enabled, morning_time, pre_session_enabled, rest_day_nudge, streak_nudge)
       VALUES (?, 'push', 1, 0, ?, 0, 0, 0)`,
      [userId, '07:00']
    );

    if (consentAtVal) {
      await tx.run(
        `INSERT INTO xp_events (id, client_id, amount, reason, ref_id, event_date, created_at)
         VALUES (?, ?, 100, 'profile_complete', ?, ?, ?)
         ON CONFLICT (client_id, reason, ref_id) DO NOTHING`,
        [`xpe-${randomToken(6)}`, userId, `profile:${userId}`, todayLocal, nowIso]
      );
    }

    await generateUpcomingSessions(tx, userId, recurringPlan, tz, 8);
    await rebuildGamification(tx, userId);

    if (!options.emailVerified) {
      await createEmailVerification(tx, userId);
    }
  });

  return getClientFull(db, userId);
}

async function getClientFull(db, clientId) {
  const row = await db.get(
    `SELECT u.id, u.role, u.email, u.name, u.timezone, u.email_verified, u.must_reset_password, u.is_sample, u.created_at,
            p.*
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     WHERE u.id = ? AND u.role = 'client'`,
    [clientId]
  );

  if (!row) return null;

  const medical = decryptJson(row.medical_enc, row.medical_iv, row.medical_tag);
  const derivedAge = computeAgeFromDob(row.dob);
  const measurements = await db.all(
    'SELECT id, recorded_date, weight_kg, waist_cm, chest_cm, hip_cm, arm_cm, note, created_at FROM measurements WHERE client_id = ? ORDER BY recorded_date ASC, created_at ASC',
    [clientId]
  );
  const latestMeas = measurements[measurements.length - 1];
  const currentWeight = latestMeas ? Number(latestMeas.weight_kg) : Number(row.starting_weight_kg);

  const todayLocal = getUserLocalDate(row.timezone || 'Asia/Kolkata');
  const checklistItems = await db.all(
    `SELECT ci.id, ci.label, ci.category, ci.xp_amount,
            CASE WHEN cl.done_at IS NOT NULL THEN 1 ELSE 0 END AS done,
            cl.done_at
     FROM checklist_items ci
     LEFT JOIN checklist_logs cl
       ON cl.item_id = ci.id AND cl.client_id = ? AND cl.log_date = ?
     WHERE (ci.client_id IS NULL OR ci.client_id = ?)
       AND ci.active = 1
       AND ci.deleted_at IS NULL
     ORDER BY ci.sort_order ASC, ci.id ASC`,
    [clientId, todayLocal, clientId]
  );

  const rawSessions = await db.all(
    `SELECT s.*, c.preset_key AS clip_preset, c.video_url AS clip_video_url, c.title AS clip_title, c.cues AS clip_cues
     FROM sessions s
     LEFT JOIN clips c ON c.id = s.clip_id
     WHERE s.client_id = ?
     ORDER BY s.starts_at ASC`,
    [clientId]
  );

  const sessions = rawSessions.map((s) => ({
    id: s.id,
    clientId: s.client_id,
    startsAt: s.starts_at,
    localDate: getUserLocalDate(row.timezone || 'Asia/Kolkata', new Date(s.starts_at)),
    durationMin: s.duration_min,
    title: s.title,
    plan: JSON.parse(s.plan_json || '{}'),
    mode: s.mode,
    location: s.location,
    clipId: s.clip_id,
    clipPreset: s.clip_preset || 'squat-lunge',
    clipUrl: s.clip_video_url || '',
    status: s.status,
    verifiedByTrainer: Boolean(s.verified_by_trainer),
    completedAt: s.completed_at,
    trainerNote: s.trainer_note,
    rescheduledToId: s.rescheduled_to_id,
  }));

  const lvl = levelFor(row.xp_total);
  const clearanceFlags = JSON.parse(row.clearance_flags_json || '[]');
  const recurringPlan = JSON.parse(row.recurring_plan_json || '[]');

  const wp = weeklyProgress(sessions, row.timezone || 'Asia/Kolkata', new Date(), row.weekly_sessions_target);
  const activityRows = await db.all(
    'SELECT activity_date, had_checklist, had_session, had_clip, used_rest_token FROM daily_activity WHERE client_id = ? ORDER BY activity_date ASC',
    [clientId]
  );
  const streakInfo = computeStreak(activityRows, todayLocal, row.timezone || 'Asia/Kolkata');
  const safetyFlags = computeSafetyFlags({
    measurements,
    lastActiveDate: streakInfo.lastActiveDate,
    joinedAt: row.created_at.slice(0, 10),
    timezone: row.timezone || 'Asia/Kolkata',
  });

  const remPrefs = (await db.get('SELECT * FROM reminder_preferences WHERE client_id = ?', [clientId])) || {};
  const pushCountRow = await db.get('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE client_id = ?', [clientId]);
  const recentReminders = await db.all(
    "SELECT id, kind, channel, sent_at, title, body, status FROM reminder_log WHERE client_id = ? AND status IN ('sent', 'delivered', 'read') ORDER BY sent_at DESC LIMIT 5",
    [clientId]
  );
  const trainerWhatsapp = process.env.TRAINER_WHATSAPP || '';
  const { badges } = await evaluateBadges(db, clientId);

  return {
    id: row.id,
    role: row.role,
    email: row.email,
    timezone: row.timezone,
    emailVerified: Boolean(row.email_verified),
    isSample: Boolean(row.is_sample),
    createdAt: row.created_at,
    joinedAt: row.created_at.slice(0, 10),
    healthCheckComplete: Boolean(row.consent_at && row.dob && row.emergency_contact),
    onboardingStep: Number(medical.onboardingStep || (row.consent_at ? 5 : 2)),
    consentAt: row.consent_at,
    consentVersion: row.consent_version,
    consentPublic: Boolean(row.consent_public),
    publicQuote: row.public_quote || '',
    trainerNotes: row.trainer_notes,
    needsClearance: Boolean(row.needs_clearance),
    medicalFlags: clearanceFlags,
    safetyFlags,
    medical: {
      ...medical,
      age: derivedAge != null ? String(derivedAge) : '',
      weight: `${currentWeight} kg`,
    },
    goals: {
      primaryGoal: row.primary_goal,
      startingWeight: Number(row.starting_weight_kg),
      currentWeight,
      targetWeight: Number(row.target_weight_kg),
      weeklySessionsTarget: Number(row.weekly_sessions_target),
      preferredTime: row.preferred_time,
      durationMonths: Number(row.duration_months || 1),
    },
    recurringPlan,
    sessions,
    weightLog: measurements.map((m) => ({
      id: m.id,
      date: m.recorded_date,
      weight: Number(m.weight_kg),
      waistCm: m.waist_cm,
      chestCm: m.chest_cm,
      hipCm: m.hip_cm,
      armCm: m.arm_cm,
      note: m.note,
    })),
    dailyChecklist: checklistItems.map((c) => ({
      id: c.id,
      label: c.label,
      category: c.category,
      xp: Number(c.xp_amount),
      done: Boolean(c.done),
      doneAt: c.done_at || null,
    })),
    gamification: {
      xp: Number(row.xp_total),
      level: lvl.level,
      levelName: lvl.name,
      minXp: lvl.minXp,
      nextMinXp: lvl.nextMinXp,
      streakDays: streakInfo.streakCurrent,
      streakBest: streakInfo.streakBest,
      lastActiveDate: streakInfo.lastActiveDate,
      restTokenAvailable: streakInfo.restTokenAvailable,
      restTokenUsedThisWeek: streakInfo.restTokenUsedThisWeek,
      heatmapDays: streakInfo.heatmapDays,
      weeklySessionsCompleted: wp.completed,
      weeklySessionsPlanned: wp.planned,
      weeklyWeekStart: wp.weekStart,
      totalSessionsCompleted: sessions.filter((s) => s.status === 'completed').length,
      hideWeightNumbers: Boolean(row.hide_weight_numbers),
      leaderboardOptIn: Boolean(row.leaderboard_opt_in),
      displayAlias: row.display_alias || null,
      league: row.league,
    },
    badges,
    recentReminders,
    reminderPreferences: {
      channel: remPrefs.channel || (remPrefs.push_enabled !== 0 ? 'push' : remPrefs.email_enabled ? 'email' : 'none'),
      pushEnabled: remPrefs.push_enabled !== 0,
      emailEnabled: Boolean(remPrefs.email_enabled),
      morningTime: remPrefs.morning_time || '07:00',
      preSessionEnabled: Boolean(remPrefs.pre_session_enabled),
      preSessionMin: Number(remPrefs.pre_session_min || 60),
      restDayNudge: Boolean(remPrefs.rest_day_nudge),
      streakNudge: Boolean(remPrefs.streak_nudge),
      quietStart: remPrefs.quiet_start || '22:00',
      quietEnd: remPrefs.quiet_end || '06:00',
      hasPushSubscription: Number(pushCountRow?.cnt || 0) > 0,
      whatsappOptInAt: remPrefs.whatsapp_opt_in_at || null,
      whatsappOptOutAt: remPrefs.whatsapp_opt_out_at || null,
      whatsappNumber: remPrefs.whatsapp_number || medical.phone || '',
    },
    trainerWhatsAppLink: buildWaMeLink(trainerWhatsapp, 'Hi Diksha, checking in about my training schedule.'),
  };
}

async function listAllClients(db) {
  const rows = await db.all("SELECT id FROM users WHERE role = 'client' ORDER BY created_at DESC");
  const out = [];
  for (const r of rows) {
    const c = await getClientFull(db, r.id);
    if (c) out.push(c);
  }
  return out;
}

async function updateClientSelf(db, clientId, patch) {
  const current = await getClientFull(db, clientId);
  if (!current) return null;

  if (patch.displayAlias !== undefined) {
    const check = validateAlias(patch.displayAlias);
    if (!check.ok) {
      const err = new Error(check.error);
      err.status = 400;
      throw err;
    }
    patch.displayAlias = check.value;
    if (patch.displayAlias) {
      const conflict = await db.get(
        'SELECT user_id FROM client_profiles WHERE LOWER(display_alias) = LOWER(?) AND user_id != ?',
        [patch.displayAlias, clientId]
      );
      if (conflict) {
        const err = new Error('That display alias is already taken.');
        err.status = 409;
        throw err;
      }
    }
  }

  await db.transaction(async (tx) => {
    if (patch.timezone) {
      await tx.run('UPDATE users SET timezone = ?, updated_at = ? WHERE id = ?', [
        normalizeTimezone(patch.timezone),
        new Date().toISOString(),
        clientId,
      ]);
    }

    if (patch.medical && Object.keys(patch.medical).length > 0) {
      const mergedMedical = { ...current.medical, ...patch.medical };
      delete mergedMedical.age;
      delete mergedMedical.weight;
      const { enc, iv, tag, needsClearance, flagsJson } = await appendMedicalVersion(tx, clientId, mergedMedical, clientId);
      await tx.run(
        `UPDATE client_profiles
         SET medical_enc = ?, medical_iv = ?, medical_tag = ?, needs_clearance = ?, clearance_flags_json = ?,
             dob = COALESCE(?, dob), height_cm = COALESCE(?, height_cm), telephone = COALESCE(?, telephone)
         WHERE user_id = ?`,
        [
          enc,
          iv,
          tag,
          needsClearance ? 1 : 0,
          flagsJson,
          patch.medical.dob || null,
          patch.medical.height || null,
          patch.medical.telephone || null,
          clientId,
        ]
      );
      if (patch.medical.name) {
        await tx.run('UPDATE users SET name = ?, updated_at = ? WHERE id = ?', [
          patch.medical.name,
          new Date().toISOString(),
          clientId,
        ]);
      }
    }

    const updates = [];
    const params = [];
    if (typeof patch.consentPublic === 'boolean') {
      updates.push('consent_public = ?');
      params.push(patch.consentPublic ? 1 : 0);
    }
    if (typeof patch.publicQuote === 'string') {
      updates.push('public_quote = ?');
      params.push(patch.publicQuote);
    }
    if (typeof patch.hideWeightNumbers === 'boolean') {
      updates.push('hide_weight_numbers = ?');
      params.push(patch.hideWeightNumbers ? 1 : 0);
    }
    if (typeof patch.leaderboardOptIn === 'boolean') {
      updates.push('leaderboard_opt_in = ?');
      params.push(patch.leaderboardOptIn ? 1 : 0);
    }
    if (patch.displayAlias !== undefined) {
      updates.push('display_alias = ?');
      params.push(patch.displayAlias);
    }

    if (updates.length > 0) {
      params.push(clientId);
      await tx.run(`UPDATE client_profiles SET ${updates.join(', ')} WHERE user_id = ?`, params);
    }

    if (patch.leaderboardOptIn === false) {
      await leaveLeaderboard(tx, clientId);
    }
  });

  if (patch.leaderboardOptIn === true || patch.displayAlias !== undefined) {
    await recalculateLeaderboards(db);
  }

  return getClientFull(db, clientId);
}

async function updateClientOnboarding(db, clientId, patch) {
  const current = await getClientFull(db, clientId);
  if (!current) return null;
  if (current.healthCheckComplete) {
    const err = new Error('Onboarding is already completed.');
    err.status = 403;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const tz = normalizeTimezone(patch.timezone || current.timezone);
  const todayLocal = getUserLocalDate(tz);

  await db.transaction(async (tx) => {
    const mergedMedical = {
      ...current.medical,
      ...(patch.medical || {}),
      onboardingStep: Number(patch.onboardingStep || current.onboardingStep || 2),
    };
    delete mergedMedical.age;
    delete mergedMedical.weight;

    const { enc, iv, tag, needsClearance, flagsJson } = await appendMedicalVersion(tx, clientId, mergedMedical, clientId);

    const sets = [
      'medical_enc = ?',
      'medical_iv = ?',
      'medical_tag = ?',
      'needs_clearance = ?',
      'clearance_flags_json = ?',
    ];
    const params = [enc, iv, tag, needsClearance ? 1 : 0, flagsJson];

    const medColumnMap = {
      telephone: 'telephone',
      dob: 'dob',
      height: 'height_cm',
      emergencyContact: 'emergency_contact',
      relationship: 'emergency_relationship',
      address: 'address',
      phone: 'emergency_phone',
      physician: 'physician_name',
      specialty: 'physician_specialty',
      physicianAddress: 'physician_address',
      physicianPhone: 'physician_phone',
    };
    for (const [key, col] of Object.entries(medColumnMap)) {
      if (mergedMedical[key] !== undefined) {
        sets.push(`${col} = ?`);
        params.push(String(mergedMedical[key] || ''));
      }
    }

    if (mergedMedical.name) {
      await tx.run('UPDATE users SET name = ?, updated_at = ? WHERE id = ?', [
        mergedMedical.name,
        nowIso,
        clientId,
      ]);
    }

    let rebuildSessions = false;
    if (patch.goals) {
      if (patch.goals.primaryGoal !== undefined) {
        sets.push('primary_goal = ?');
        params.push(patch.goals.primaryGoal);
      }
      if (patch.goals.startingWeight !== undefined) {
        const sw = Number(patch.goals.startingWeight);
        sets.push('starting_weight_kg = ?');
        params.push(sw);
        const measCount = Number((await tx.get('SELECT COUNT(*) AS cnt FROM measurements WHERE client_id = ?', [clientId]))?.cnt || 0);
        if (measCount <= 1) {
          await tx.run(
            "UPDATE measurements SET weight_kg = ? WHERE client_id = ? AND note = 'Initial intake measurement'",
            [sw, clientId]
          );
        }
      }
      if (patch.goals.targetWeight !== undefined) {
        sets.push('target_weight_kg = ?');
        params.push(Number(patch.goals.targetWeight));
      }
      if (patch.goals.weeklySessionsTarget !== undefined) {
        sets.push('weekly_sessions_target = ?');
        params.push(Number(patch.goals.weeklySessionsTarget));
        rebuildSessions = true;
      }
      if (patch.goals.preferredTime !== undefined) {
        sets.push('preferred_time = ?');
        params.push(patch.goals.preferredTime);
        rebuildSessions = true;
      }
      if (Array.isArray(patch.goals.preferredDays) && patch.goals.preferredDays.length > 0) {
        rebuildSessions = true;
      }
    }

    if (typeof patch.consentPublic === 'boolean') {
      sets.push('consent_public = ?');
      params.push(patch.consentPublic ? 1 : 0);
    }

    if (patch.consentAccepted === true) {
      if (!mergedMedical.dob || !mergedMedical.height || !mergedMedical.telephone || !mergedMedical.emergencyContact || !mergedMedical.phone) {
        const err = new Error('Please finish the About You step (phone, DOB, height, emergency contact) before submitting consent.');
        err.status = 400;
        throw err;
      }
      sets.push('consent_at = ?');
      params.push(nowIso);
    }

    if (rebuildSessions) {
      const prefTime = patch.goals?.preferredTime || current.goals.preferredTime || '07:00 AM';
      const prefDays = patch.goals?.preferredDays || (current.recurringPlan || []).map((p) => p.day).filter(Boolean);
      const newPlan = buildDefaultRecurringPlan(prefTime, tz, prefDays.length ? prefDays : null);
      sets.push('recurring_plan_json = ?');
      params.push(JSON.stringify(newPlan));
      await tx.run("DELETE FROM sessions WHERE client_id = ? AND status = 'scheduled' AND starts_at > ?", [clientId, nowIso]);
      await generateUpcomingSessions(tx, clientId, newPlan, tz, 8);
    }

    params.push(clientId);
    await tx.run(`UPDATE client_profiles SET ${sets.join(', ')} WHERE user_id = ?`, params);

    if (patch.consentAccepted === true) {
      await tx.run(
        `INSERT INTO xp_events (id, client_id, amount, reason, ref_id, event_date, created_at)
         VALUES (?, ?, 100, 'profile_complete', ?, ?, ?)
         ON CONFLICT (client_id, reason, ref_id) DO NOTHING`,
        [`xpe-${randomToken(6)}`, clientId, `profile:${clientId}`, todayLocal, nowIso]
      );
      await rebuildGamification(tx, clientId);
    }
  });

  return getClientFull(db, clientId);
}

async function updateClientAdmin(db, clientId, patch, adminId, ip) {
  const existing = await getClientFull(db, clientId);
  if (!existing) return null;

  await db.transaction(async (tx) => {
    const sets = [];
    const args = [];
    if (typeof patch.trainerNotes === 'string') {
      sets.push('trainer_notes = ?');
      args.push(patch.trainerNotes);
    }
    if (patch.goals) {
      if (patch.goals.primaryGoal !== undefined) {
        sets.push('primary_goal = ?');
        args.push(patch.goals.primaryGoal);
      }
      if (patch.goals.startingWeight !== undefined) {
        sets.push('starting_weight_kg = ?');
        args.push(Number(patch.goals.startingWeight));
      }
      if (patch.goals.targetWeight !== undefined) {
        sets.push('target_weight_kg = ?');
        args.push(Number(patch.goals.targetWeight));
      }
      if (patch.goals.weeklySessionsTarget !== undefined) {
        sets.push('weekly_sessions_target = ?');
        args.push(Number(patch.goals.weeklySessionsTarget));
      }
      if (patch.goals.preferredTime !== undefined) {
        sets.push('preferred_time = ?');
        args.push(patch.goals.preferredTime);
      }
    }
    if (Array.isArray(patch.recurringPlan)) {
      sets.push('recurring_plan_json = ?');
      args.push(JSON.stringify(patch.recurringPlan));
    }

    if (sets.length > 0) {
      args.push(clientId);
      await tx.run(`UPDATE client_profiles SET ${sets.join(', ')} WHERE user_id = ?`, args);
    }

    if (Array.isArray(patch.recurringPlan)) {
      const nowIso = new Date().toISOString();
      await tx.run("DELETE FROM sessions WHERE client_id = ? AND status = 'scheduled' AND starts_at > ?", [
        clientId,
        nowIso,
      ]);
      await generateUpcomingSessions(tx, clientId, patch.recurringPlan, existing.timezone, 8);
    }

    await writeAuditLog(tx, {
      actorId: adminId,
      actorRole: 'admin',
      action: 'ADMIN_UPDATE_PLAN',
      targetClientId: clientId,
      meta: { updatedFields: Object.keys(patch) },
      ip,
    });
  });

  return getClientFull(db, clientId);
}

async function deleteClientAccount(db, clientId, actorId, actorRole, ip) {
  return db.transaction(async (tx) => {
    await tx.run('UPDATE client_profiles SET consent_public = 0, public_quote = NULL WHERE user_id = ?', [clientId]);
    await tx.run('DELETE FROM leaderboard_snapshots WHERE client_id = ?', [clientId]);
    const info = await tx.run("DELETE FROM users WHERE id = ? AND role = 'client'", [clientId]);
    if (info.changes === 0) return false;

    await writeAuditLog(tx, {
      actorId,
      actorRole,
      action: 'ACCOUNT_DELETE',
      targetClientId: clientId,
      meta: { erasedPublicShowcase: true },
      ip,
    });
    return true;
  });
}

async function getPublicShowcase(db) {
  const includeSamples = process.env.SEED_DEMO === '1' ? 1 : 0;
  const rows = await db.all(
    `SELECT u.id, u.name, u.is_sample,
            p.duration_months, p.starting_weight_kg, p.target_weight_kg, p.public_quote, p.featured_week_at,
            (SELECT m.weight_kg FROM measurements m WHERE m.client_id = u.id ORDER BY m.recorded_date DESC, m.created_at DESC LIMIT 1) AS ending_weight
     FROM users u
     JOIN client_profiles p ON p.user_id = u.id
     WHERE u.role = 'client' AND p.consent_public = 1
       AND (? = 1 OR u.is_sample = 0)
     ORDER BY CASE WHEN p.featured_week_at IS NOT NULL THEN 0 ELSE 1 END, p.featured_week_at DESC, u.created_at ASC`,
    [includeSamples]
  );

  return rows.map((r) => {
    const parts = String(r.name || 'Client').trim().split(/\s+/);
    const firstInitial = parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : parts[0];
    return {
      firstNameInitial: firstInitial,
      durationMonths: Number(r.duration_months || 1),
      startingWeight: Number(r.starting_weight_kg),
      endingWeight: Number(r.ending_weight ?? r.starting_weight_kg),
      targetWeight: Number(r.target_weight_kg ?? r.ending_weight ?? r.starting_weight_kg),
      quote: r.public_quote || 'Consistent four-session weeks make the target feel inevitable.',
      sample: Boolean(r.is_sample),
      clientOfTheWeek: Boolean(r.featured_week_at),
    };
  });
}

module.exports = {
  CONSENT_VERSION,
  evaluateMedicalClearance,
  createClient,
  getClientFull,
  listAllClients,
  updateClientSelf,
  updateClientOnboarding,
  updateClientAdmin,
  deleteClientAccount,
  getPublicShowcase,
};
