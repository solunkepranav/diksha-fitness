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

function appendMedicalVersion(db, clientId, medical, createdBy) {
  const latest = db
    .prepare('SELECT COALESCE(MAX(version_num), 0) AS max_v FROM medical_history_versions WHERE client_id = ?')
    .get(clientId);
  const nextVersion = Number(latest?.max_v || 0) + 1;
  const { enc, iv, tag } = encryptJson(medical);
  const { needsClearance, clearanceFlags } = evaluateMedicalClearance(medical);
  const flagsJson = JSON.stringify(clearanceFlags);
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO medical_history_versions (
       id, client_id, version_num, medical_enc, medical_iv, medical_tag,
       needs_clearance, clearance_flags_json, created_by, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `mhv-${randomToken(8)}`,
    clientId,
    nextVersion,
    enc,
    iv,
    tag,
    needsClearance ? 1 : 0,
    flagsJson,
    createdBy,
    nowIso
  );

  return { enc, iv, tag, needsClearance, clearanceFlags, flagsJson, versionNum: nextVersion };
}

function createClient(db, payload, options = {}) {
  const email = String(payload.email).trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    const err = new Error('An account with this email already exists.');
    err.status = 409;
    throw err;
  }

  const tz = normalizeTimezone(payload.timezone);
  const nowIso = new Date().toISOString();
  const todayLocal = getUserLocalDate(tz);
  const userId = options.id || `client-${randomToken(6)}`;
  const startW = Number(payload.goals.startingWeight);
  const targetW = Number(payload.goals.targetWeight);
  const weeklyTarget = Number(payload.goals.weeklySessionsTarget || 4);
  const preferredTime = payload.goals.preferredTime || '07:00 AM';
  const recurringPlan = options.recurringPlan || buildDefaultRecurringPlan(preferredTime, tz);
  const passwordHash = options.unusablePassword
    ? hashPassword(randomToken(32))
    : hashPassword(payload.password);

  const medicalObj = {
    ...payload.medical,
    date: payload.medical.date || todayLocal,
  };

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (
         id, role, email, password_hash, name, timezone, email_verified, must_reset_password, is_sample, created_at, updated_at
       ) VALUES (?, 'client', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      userId,
      email,
      passwordHash,
      medicalObj.name,
      tz,
      options.emailVerified ? 1 : 0,
      options.mustResetPassword ? 1 : 0,
      options.isSample ? 1 : 0,
      options.joinedAt ? `${options.joinedAt}T00:00:00.000Z` : nowIso,
      nowIso
    );

    const { enc, iv, tag, needsClearance, flagsJson } = appendMedicalVersion(db, userId, medicalObj, userId);

    db.prepare(
      `INSERT INTO client_profiles (
         user_id, telephone, dob, height_cm, emergency_contact, emergency_relationship, address, emergency_phone,
         physician_name, physician_specialty, physician_address, physician_phone,
         medical_enc, medical_iv, medical_tag, needs_clearance, clearance_flags_json,
         consent_at, consent_version, consent_public, public_quote,
         primary_goal, starting_weight_kg, target_weight_kg, weekly_sessions_target, preferred_time,
         recurring_plan_json, trainer_notes, duration_months
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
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
      options.consentAt || nowIso,
      CONSENT_VERSION,
      payload.consentPublic ? 1 : 0,
      options.publicQuote || null,
      payload.goals.primaryGoal || 'Fat Loss & Lean Tone',
      startW,
      targetW,
      weeklyTarget,
      preferredTime,
      JSON.stringify(recurringPlan),
      options.trainerNotes || payload.goals.notes || '',
      Number(options.durationMonths || 1)
    );

    // Seed initial measurement row so currentWeight is always derived from measurements
    const initialWeight = Number(options.initialCurrentWeight ?? startW);
    db.prepare(
      `INSERT INTO measurements (id, client_id, recorded_date, weight_kg, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(`meas-${randomToken(6)}`, userId, todayLocal, initialWeight, 'Initial intake measurement', nowIso);

    db.prepare('INSERT INTO reminder_preferences (client_id, morning_time) VALUES (?, ?)').run(userId, '07:00');

    // Deterministic baseline XP event
    db.prepare(
      `INSERT INTO xp_events (id, client_id, amount, reason, ref_id, event_date, created_at)
       VALUES (?, ?, 100, 'profile_complete', ?, ?, ?)`
    ).run(`xpe-${randomToken(6)}`, userId, `profile:${userId}`, todayLocal, nowIso);

    generateUpcomingSessions(db, userId, recurringPlan, tz, 8);
    rebuildGamification(db, userId);

    if (!options.emailVerified) {
      createEmailVerification(db, userId);
    }
  });

  tx();
  return getClientFull(db, userId);
}

function getClientFull(db, clientId) {
  const row = db
    .prepare(
      `SELECT u.id, u.role, u.email, u.name, u.timezone, u.email_verified, u.must_reset_password, u.is_sample, u.created_at,
              p.*
       FROM users u
       JOIN client_profiles p ON p.user_id = u.id
       WHERE u.id = ? AND u.role = 'client'`
    )
    .get(clientId);

  if (!row) return null;

  const medical = decryptJson(row.medical_enc, row.medical_iv, row.medical_tag);
  const derivedAge = computeAgeFromDob(row.dob);
  const measurements = db
    .prepare('SELECT id, recorded_date, weight_kg, waist_cm, chest_cm, hip_cm, arm_cm, note, created_at FROM measurements WHERE client_id = ? ORDER BY recorded_date ASC, created_at ASC')
    .all(clientId);
  const latestMeas = measurements[measurements.length - 1];
  const currentWeight = latestMeas ? Number(latestMeas.weight_kg) : Number(row.starting_weight_kg);

  // Checklist items + today's logs (resets daily by client's timezone!)
  const todayLocal = getUserLocalDate(row.timezone || 'Asia/Kolkata');
  const checklistItems = db
    .prepare(
      `SELECT ci.id, ci.label, ci.category, ci.xp_amount,
              CASE WHEN cl.done_at IS NOT NULL THEN 1 ELSE 0 END AS done,
              cl.done_at
       FROM checklist_items ci
       LEFT JOIN checklist_logs cl
         ON cl.item_id = ci.id AND cl.client_id = ? AND cl.log_date = ?
       WHERE (ci.client_id IS NULL OR ci.client_id = ?)
         AND ci.active = 1
         AND ci.deleted_at IS NULL
       ORDER BY ci.sort_order ASC, ci.id ASC`
    )
    .all(clientId, todayLocal, clientId);

  // Dated sessions (upcoming + recent)
  const sessions = db
    .prepare(
      `SELECT s.*, c.preset_key AS clip_preset, c.video_url AS clip_video_url, c.title AS clip_title, c.cues AS clip_cues
       FROM sessions s
       LEFT JOIN clips c ON c.id = s.clip_id
       WHERE s.client_id = ?
       ORDER BY s.starts_at ASC`
    )
    .all(clientId)
    .map((s) => ({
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

  // Weekly progress derived directly from real dated sessions in current Mon-Sun week
  const wp = weeklyProgress(sessions, row.timezone || 'Asia/Kolkata', new Date(), row.weekly_sessions_target);
  const activityRows = db
    .prepare('SELECT activity_date, had_checklist, had_session, had_clip, used_rest_token FROM daily_activity WHERE client_id = ? ORDER BY activity_date ASC')
    .all(clientId);
  const streakInfo = computeStreak(activityRows, todayLocal, row.timezone || 'Asia/Kolkata');
  const safetyFlags = computeSafetyFlags({
    measurements,
    lastActiveDate: streakInfo.lastActiveDate,
    joinedAt: row.created_at.slice(0, 10),
    timezone: row.timezone || 'Asia/Kolkata',
  });

  const remPrefs = db.prepare('SELECT * FROM reminder_preferences WHERE client_id = ?').get(clientId) || {};
  const pushCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE client_id = ?').get(clientId);
  const trainerWhatsapp = process.env.TRAINER_WHATSAPP || '';
  const { badges } = evaluateBadges(db, clientId);

  return {
    id: row.id,
    role: row.role,
    email: row.email,
    timezone: row.timezone,
    emailVerified: Boolean(row.email_verified),
    isSample: Boolean(row.is_sample),
    joinedAt: row.created_at.slice(0, 10),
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
    reminderPreferences: {
      pushEnabled: remPrefs.push_enabled !== 0,
      emailEnabled: remPrefs.email_enabled !== 0,
      morningTime: remPrefs.morning_time || '07:00',
      preSessionMin: Number(remPrefs.pre_session_min || 60),
      restDayNudge: Boolean(remPrefs.rest_day_nudge),
      streakNudge: Boolean(remPrefs.streak_nudge),
      quietStart: remPrefs.quiet_start || '22:00',
      quietEnd: remPrefs.quiet_end || '06:00',
      hasPushSubscription: Number(pushCountRow?.cnt || 0) > 0,
    },
    trainerWhatsAppLink: buildWaMeLink(trainerWhatsapp, `Hi Diksha, checking in about my training schedule.`),
  };
}

function isInCurrentIsoWeek(dateStr, todayLocal) {
  const toMonday = (ds) => {
    const [y, m, d] = ds.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const day = dt.getUTCDay() || 7;
    dt.setUTCDate(dt.getUTCDate() - (day - 1));
    return dt.toISOString().slice(0, 10);
  };
  return toMonday(dateStr) === toMonday(todayLocal);
}

function listAllClients(db) {
  const rows = db.prepare("SELECT id FROM users WHERE role = 'client' ORDER BY created_at DESC").all();
  return rows.map((r) => getClientFull(db, r.id)).filter(Boolean);
}

function updateClientSelf(db, clientId, patch) {
  const current = getClientFull(db, clientId);
  if (!current) return null;

  if (patch.displayAlias !== undefined) {
    const check = validateAlias(patch.displayAlias);
    if (!check.ok) {
      const err = new Error(check.error);
      err.status = 400;
      throw err;
    }
    patch.displayAlias = check.value;
  }

  const tx = db.transaction(() => {
    if (patch.timezone) {
      db.prepare('UPDATE users SET timezone = ?, updated_at = ? WHERE id = ?').run(
        normalizeTimezone(patch.timezone),
        new Date().toISOString(),
        clientId
      );
    }

    if (patch.medical && Object.keys(patch.medical).length > 0) {
      const mergedMedical = { ...current.medical, ...patch.medical };
      delete mergedMedical.age;
      delete mergedMedical.weight;
      const { enc, iv, tag, needsClearance, flagsJson } = appendMedicalVersion(db, clientId, mergedMedical, clientId);
      db.prepare(
        `UPDATE client_profiles
         SET medical_enc = ?, medical_iv = ?, medical_tag = ?, needs_clearance = ?, clearance_flags_json = ?,
             dob = COALESCE(?, dob), height_cm = COALESCE(?, height_cm), telephone = COALESCE(?, telephone)
         WHERE user_id = ?`
      ).run(
        enc,
        iv,
        tag,
        needsClearance ? 1 : 0,
        flagsJson,
        patch.medical.dob || null,
        patch.medical.height || null,
        patch.medical.telephone || null,
        clientId
      );
      if (patch.medical.name) {
        db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(
          patch.medical.name,
          new Date().toISOString(),
          clientId
        );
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
      db.prepare(`UPDATE client_profiles SET ${updates.join(', ')} WHERE user_id = ?`).run(...params);
    }

    if (patch.leaderboardOptIn === false) {
      leaveLeaderboard(db, clientId);
    }
  });

  try {
    tx();
  } catch (err) {
    if (String(err.message).includes('UNIQUE constraint failed: client_profiles.display_alias')) {
      const e = new Error('That display alias is already taken.');
      e.status = 409;
      throw e;
    }
    throw err;
  }

  if (patch.leaderboardOptIn === true || patch.displayAlias !== undefined) {
    recalculateLeaderboards(db);
  }

  return getClientFull(db, clientId);
}

function updateClientAdmin(db, clientId, patch, adminId, ip) {
  const existing = getClientFull(db, clientId);
  if (!existing) return null;

  const tx = db.transaction(() => {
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
      db.prepare(`UPDATE client_profiles SET ${sets.join(', ')} WHERE user_id = ?`).run(...args);
    }

    if (Array.isArray(patch.recurringPlan)) {
      const nowIso = new Date().toISOString();
      db.prepare("DELETE FROM sessions WHERE client_id = ? AND status = 'scheduled' AND starts_at > ?").run(
        clientId,
        nowIso
      );
      generateUpcomingSessions(db, clientId, patch.recurringPlan, existing.timezone, 8);
    }

    writeAuditLog(db, {
      actorId: adminId,
      actorRole: 'admin',
      action: 'ADMIN_UPDATE_PLAN',
      targetClientId: clientId,
      meta: { updatedFields: Object.keys(patch) },
      ip,
    });
  });

  tx();
  return getClientFull(db, clientId);
}

function deleteClientAccount(db, clientId, actorId, actorRole, ip) {
  const tx = db.transaction(() => {
    // Immediately scrub public quote & consent before cascade delete
    db.prepare('UPDATE client_profiles SET consent_public = 0, public_quote = NULL WHERE user_id = ?').run(clientId);
    db.prepare('DELETE FROM leaderboard_snapshots WHERE client_id = ?').run(clientId);
    const info = db.prepare("DELETE FROM users WHERE id = ? AND role = 'client'").run(clientId);
    if (info.changes === 0) return false;

    writeAuditLog(db, {
      actorId,
      actorRole,
      action: 'ACCOUNT_DELETE',
      targetClientId: clientId,
      meta: { erasedPublicShowcase: true },
      ip,
    });
    return true;
  });

  return tx();
}

function getPublicShowcase(db) {
  const includeSamples = process.env.SEED_DEMO === '1';
  const rows = db
    .prepare(
      `SELECT u.id, u.name, u.is_sample,
              p.duration_months, p.starting_weight_kg, p.public_quote, p.featured_week_at,
              (SELECT m.weight_kg FROM measurements m WHERE m.client_id = u.id ORDER BY m.recorded_date DESC, m.created_at DESC LIMIT 1) AS ending_weight
       FROM users u
       JOIN client_profiles p ON p.user_id = u.id
       WHERE u.role = 'client' AND p.consent_public = 1
         AND (? = 1 OR u.is_sample = 0)
       ORDER BY (p.featured_week_at IS NOT NULL) DESC, p.featured_week_at DESC, u.created_at ASC`
    )
    .all(includeSamples ? 1 : 0);

  // Never return weightLog or medical details
  return rows.map((r) => {
    const parts = String(r.name || 'Client').trim().split(/\s+/);
    const firstInitial = parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : parts[0];
    return {
      firstNameInitial: firstInitial,
      durationMonths: Number(r.duration_months || 1),
      startingWeight: Number(r.starting_weight_kg),
      endingWeight: Number(r.ending_weight ?? r.starting_weight_kg),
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
  updateClientAdmin,
  deleteClientAccount,
  getPublicShowcase,
};
