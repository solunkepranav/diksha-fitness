const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const { getClientFull, listAllClients } = require('../../db/repositories/clientsRepo');
const { getUserLocalDate } = require('../time');

function sanitizeFilename(name) {
  return String(name || 'Client')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '') || 'Client';
}

function toExcelDate(dateStr) {
  if (!dateStr) return '';
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(dateStr);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function styleWorksheet(ws) {
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const border = {
    top: { style: 'thin', color: { argb: 'FFD4D4D4' } },
    left: { style: 'thin', color: { argb: 'FFD4D4D4' } },
    bottom: { style: 'thin', color: { argb: 'FFD4D4D4' } },
    right: { style: 'thin', color: { argb: 'FFD4D4D4' } },
  };

  ws.eachRow((row, rowNum) => {
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = border;
      if (rowNum === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF000000' } };
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      } else {
        if (!cell.font) cell.font = { color: { argb: 'FF000000' }, size: 10 };
        if (cell.value instanceof Date) {
          cell.numFmt = 'yyyy-mm-dd';
        }
      }
    });
    if (rowNum === 1) row.height = 24;
  });

  ws.columns.forEach((col) => {
    let maxLen = 12;
    col.eachCell({ includeEmpty: true }, (cell) => {
      const v = cell.value instanceof Date ? 'YYYY-MM-DD' : String(cell.value ?? '');
      if (v.length > maxLen) maxLen = v.length;
    });
    col.width = Math.min(54, maxLen + 4);
  });
}

async function buildClientWorkbookBuffer(db, clientId) {
  const client = await getClientFull(db, clientId);
  if (!client) return null;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Diksha Studio';
  wb.created = new Date();

  const m = client.medical || {};
  const g = client.goals || {};
  const gam = client.gamification || {};
  const startW = Number(g.startingWeight || 0);
  const currW = Number(g.currentWeight || startW);
  const targetW = Number(g.targetWeight || currW);
  const span = Math.abs(startW - targetW);
  const dir = startW >= targetW ? 1 : -1;
  const delta = Math.max(0, (currW - startW) * -dir);
  const pctToGoal = span > 0 ? Math.min(100, Math.max(0, Math.round((delta / span) * 100))) : 0;

  const tz = client.timezone || 'Asia/Kolkata';
  const todayLocal = getUserLocalDate(tz);
  const monthPrefix = todayLocal.slice(0, 7);
  const sessionsTotal = (client.sessions || []).filter((s) => s.status === 'completed').length;
  const sessionsThisMonth = (client.sessions || []).filter(
    (s) => s.status === 'completed' && String(s.localDate || '').startsWith(monthPrefix)
  ).length;
  const earnedBadges = (client.badges || []).filter((b) => b.earned);
  const flagsList = [
    ...(client.needsClearance ? ['Needs Clearance'] : []),
    ...(client.safetyFlags || []),
    ...(client.medicalFlags || []),
  ];

  // 1. Summary
  const wsSummary = wb.addWorksheet('Summary');
  wsSummary.addRow(['Field', 'Value']);
  wsSummary.addRow(['Client Name', m.name || client.email]);
  wsSummary.addRow(['Age', m.age ? Number(m.age) : '']);
  wsSummary.addRow(['Telephone', m.telephone || '']);
  wsSummary.addRow(['Email', client.email]);
  wsSummary.addRow(['Height', m.height || '']);
  wsSummary.addRow(['Starting Weight (kg)', startW]);
  wsSummary.addRow(['Current Weight (kg)', currW]);
  wsSummary.addRow(['Target Weight (kg)', targetW]);
  wsSummary.addRow(['Goal Progress (%)', pctToGoal]);
  wsSummary.addRow(['Sessions Completed (Total)', sessionsTotal]);
  wsSummary.addRow(['Sessions Completed (This Month)', sessionsThisMonth]);
  wsSummary.addRow(['Current Streak (Days)', Number(gam.streakDays || 0)]);
  wsSummary.addRow(['Best Streak (Days)', Number(gam.streakBest || 0)]);
  wsSummary.addRow(['Level', Number(gam.level || 1)]);
  wsSummary.addRow(['Level Name', gam.levelName || 'Starter']);
  wsSummary.addRow(['Total XP', Number(gam.xp || 0)]);
  wsSummary.addRow(['Badges Earned', earnedBadges.length]);
  wsSummary.addRow(['Flags', flagsList.length ? flagsList.join(', ') : 'None']);
  wsSummary.addRow(['Export Date', toExcelDate(todayLocal)]);
  styleWorksheet(wsSummary);

  // 2. Medical History
  const wsMed = wb.addWorksheet('Medical History');
  wsMed.addRow(['Question / Field', 'Answer', 'Details', 'Updated On']);
  const updatedOn = toExcelDate(m.date || client.joinedAt);
  const medRows = [
    ['Date of Birth', m.dob ? toExcelDate(m.dob) : '', '', updatedOn],
    ['Emergency Contact', m.emergencyContact || '', m.relationship || '', updatedOn],
    ['Emergency Phone', m.phone || '', m.address || '', updatedOn],
    ['Physician', m.physician || '', m.specialty || '', updatedOn],
    ['Physician Contact', m.physicianPhone || '', m.physicianAddress || '', updatedOn],
    ['Currently under a doctor’s care?', m.underDoctorsCare || 'No', m.underDoctorsCareExplain || '', updatedOn, true],
    ['Last physical examination', m.lastPhysicalExam || '', '', updatedOn],
    ['Exercise stress test?', m.exerciseStressTest || 'No', m.stressTestResult || '', updatedOn, m.stressTestResult === 'Abnormal'],
    ['Regular medications?', m.regularMedications || 'No', m.regularMedicationsList || '', updatedOn, true],
    ['Recently hospitalized?', m.recentlyHospitalized || 'No', m.recentlyHospitalizedExplain || '', updatedOn, true],
    ['Do you smoke?', m.smoke || 'No', '', updatedOn, true],
    ['Are you pregnant?', m.pregnant || 'No', '', updatedOn, true],
    ['Alcohol > 3 times/week?', m.alcoholOver3PerWeek || 'No', '', updatedOn, true],
    ['High stress level?', m.highStressLevel || 'No', '', updatedOn, false],
    ['Moderately active most days?', m.moderatelyActive || 'No', '', updatedOn, false],
    ['High blood pressure?', m.highBloodPressure || 'No', '', updatedOn, true],
    ['High cholesterol?', m.highCholesterol || 'No', '', updatedOn, true],
    ['Diabetes?', m.diabetes || 'No', '', updatedOn, true],
    ['Family history prior to age 55?', m.familyHistoryPrior55 || 'No', '', updatedOn, true],
    ['Family heart attack prior to 55?', m.familyHeartAttack || 'No', '', updatedOn, true],
    ['Family stroke prior to 55?', m.familyStroke || 'No', '', updatedOn, true],
    ['Family high blood pressure prior to 55?', m.familyHighBP || 'No', '', updatedOn, true],
  ];
  for (const [q, a, d, u, riskCheck] of medRows) {
    const r = wsMed.addRow([q, a, d, u]);
    if (riskCheck && (a === 'Yes' || d === 'Abnormal')) {
      r.getCell(2).font = { bold: true, color: { argb: 'FF000000' }, size: 10 };
    }
  }
  styleWorksheet(wsMed);

  // 3. Goals
  const wsGoals = wb.addWorksheet('Goals');
  wsGoals.addRow(['Goal Attribute', 'Value']);
  wsGoals.addRow(['Primary Goal', g.primaryGoal || '']);
  wsGoals.addRow(['Starting Weight (kg)', startW]);
  wsGoals.addRow(['Current Weight (kg)', currW]);
  wsGoals.addRow(['Target Weight (kg)', targetW]);
  wsGoals.addRow(['Sessions Per Week', Number(g.weeklySessionsTarget || 4)]);
  wsGoals.addRow(['Preferred Session Time', g.preferredTime || '07:00 AM']);
  wsGoals.addRow(['Joined Date', toExcelDate(client.joinedAt)]);
  wsGoals.addRow(['Consent At', client.consentAt || '']);
  wsGoals.addRow(['Consent Version', client.consentVersion || '']);
  styleWorksheet(wsGoals);

  // 4. Measurements
  const wsMeas = wb.addWorksheet('Measurements');
  wsMeas.addRow(['Date', 'Weight (kg)', 'Waist (cm)', 'Hips (cm)', 'Chest (cm)', 'Arm (cm)', 'Note']);
  for (const w of client.weightLog || []) {
    wsMeas.addRow([
      toExcelDate(w.date),
      Number(w.weight),
      w.waistCm != null ? Number(w.waistCm) : '',
      w.hipCm != null ? Number(w.hipCm) : '',
      w.chestCm != null ? Number(w.chestCm) : '',
      w.armCm != null ? Number(w.armCm) : '',
      w.note || '',
    ]);
  }
  styleWorksheet(wsMeas);

  // 5. Sessions
  const wsSess = wb.addWorksheet('Sessions');
  wsSess.addRow(['Date', 'Time', 'Title', 'Mode', 'Status', 'Completed At', 'Trainer Note']);
  for (const s of client.sessions || []) {
    const timeStr = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(s.startsAt));
    wsSess.addRow([
      toExcelDate(s.localDate),
      timeStr,
      s.title,
      s.mode,
      s.status,
      s.completedAt ? toExcelDate(s.completedAt.slice(0, 10)) : '',
      s.trainerNote || '',
    ]);
  }
  styleWorksheet(wsSess);

  // 6. Checklist (date x item matrix with checkmark and completion %)
  const wsChk = wb.addWorksheet('Checklist');
  const items = await db.all(
    'SELECT id, label FROM checklist_items WHERE (client_id IS NULL OR client_id = ?) AND deleted_at IS NULL ORDER BY sort_order ASC',
    [clientId]
  );
  wsChk.addRow(['Date', ...items.map((i) => i.label), 'Completion %']);

  const logs = await db.all(
    'SELECT item_id, log_date FROM checklist_logs WHERE client_id = ? ORDER BY log_date ASC',
    [clientId]
  );
  const byDate = new Map();
  for (const l of logs) {
    if (!byDate.has(l.log_date)) byDate.set(l.log_date, new Set());
    byDate.get(l.log_date).add(l.item_id);
  }
  if (byDate.size === 0) {
    wsChk.addRow([toExcelDate(todayLocal), ...items.map(() => ''), 0]);
  } else {
    for (const [dateStr, doneSet] of byDate.entries()) {
      const marks = items.map((i) => (doneSet.has(i.id) ? '✓' : ''));
      const pct = items.length ? Math.round((doneSet.size / items.length) * 100) : 0;
      wsChk.addRow([toExcelDate(dateStr), ...marks, pct]);
    }
  }
  styleWorksheet(wsChk);

  // 7. Gamification (XP events + Badges with earned dates)
  const wsGam = wb.addWorksheet('Gamification');
  wsGam.addRow(['Type', 'Date / Earned On', 'Title / Reason', 'Details / Ref', 'Value / Tier']);
  const xpRows = await db.all(
    'SELECT event_date, reason, ref_id, amount FROM xp_events WHERE client_id = ? ORDER BY created_at ASC',
    [clientId]
  );
  for (const x of xpRows) {
    wsGam.addRow(['XP Event', toExcelDate(x.event_date), x.reason, x.ref_id, Number(x.amount)]);
  }
  for (const b of client.badges || []) {
    wsGam.addRow([
      b.earned ? 'Badge Earned' : 'Badge Locked',
      b.earnedAt ? toExcelDate(b.earnedAt.slice(0, 10)) : '',
      b.name,
      `${b.category} (${b.progressCurrent}/${b.progressTarget})`,
      Number(b.tier),
    ]);
  }
  styleWorksheet(wsGam);

  // 8. Trainer Notes
  const wsNotes = wb.addWorksheet('Trainer Notes');
  wsNotes.addRow(['Section', 'Content', 'Date']);
  wsNotes.addRow(['Coaching Notes', client.trainerNotes || '', toExcelDate(todayLocal)]);
  const medVersions = await db.all(
    'SELECT version_num, needs_clearance, clearance_flags_json, created_at FROM medical_history_versions WHERE client_id = ? ORDER BY version_num ASC',
    [clientId]
  );
  for (const mv of medVersions) {
    wsNotes.addRow([
      `Medical Version ${mv.version_num}`,
      `Needs Clearance: ${mv.needs_clearance ? 'Yes' : 'No'} | Flags: ${mv.clearance_flags_json}`,
      toExcelDate(mv.created_at.slice(0, 10)),
    ]);
  }
  styleWorksheet(wsNotes);

  const rawBuffer = await wb.xlsx.writeBuffer();
  const buffer = Buffer.from(rawBuffer);
  const safeName = sanitizeFilename(m.name || client.email);
  return {
    buffer,
    filename: `${safeName}_${todayLocal}.xlsx`,
  };
}

async function buildClientsZipBuffer(db, clientIds = null) {
  const zip = new JSZip();
  const all = await listAllClients(db);
  const targets = Array.isArray(clientIds) && clientIds.length
    ? all.filter((c) => clientIds.includes(c.id))
    : all;

  for (const c of targets) {
    const out = await buildClientWorkbookBuffer(db, c.id);
    if (out) {
      zip.file(out.filename, out.buffer);
    }
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const today = new Date().toISOString().slice(0, 10);
  return {
    buffer,
    filename: `Diksha_Clients_${today}.zip`,
    count: targets.length,
  };
}

module.exports = {
  buildClientWorkbookBuffer,
  buildClientsZipBuffer,
};
