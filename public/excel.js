(() => {
  'use strict';

  function sanitizeFilename(name) {
    return String(name || 'Client')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Client';
  }

  function buildClientSheetsData(client) {
    const m = client.medical || {};
    const g = client.goals || {};
    const gam = client.gamification || {};
    const startW = Number(g.startingWeight || 0);
    const currW = Number(g.currentWeight || 0);
    const targetW = Number(g.targetWeight || 0);
    const totalToLose = Math.max(0.1, startW - targetW);
    const lost = Number((startW - currW).toFixed(1));
    const remaining = Number(Math.max(0, currW - targetW).toFixed(1));
    const progressPct = startW > targetW
      ? Math.min(100, Math.max(0, Math.round(((startW - currW) / totalToLose) * 100)))
      : 0;

    // 1. Profile_Consent
    const profileConsent = [
      ['FIELD', 'VALUE'],
      ['Client ID', client.id || ''],
      ['Full Name', m.name || ''],
      ['Email', client.email || ''],
      ['Telephone', m.telephone || ''],
      ['Date of Birth', m.dob || ''],
      ['Age', Number(m.age) || ''],
      ['Height', m.height || ''],
      ['Residential Address', m.address || ''],
      ['Emergency Contact', m.emergencyContact || ''],
      ['Emergency Relationship', m.relationship || ''],
      ['Emergency Phone', m.phone || ''],
      ['Joined Date', client.joinedAt || ''],
      ['Timezone', client.timezone || 'Asia/Kolkata'],
      ['Health Data Consent At (UTC)', client.consentAt || ''],
      ['Consent Version', client.consentVersion || 'DPDP-2023-v1.0'],
      ['Public Case Study Consent', client.consentPublic ? 'Yes' : 'No'],
    ];

    // 2. Medical_History
    const medicalHistory = [
      ['MEDICAL HISTORY REVIEW QUESTION', 'RESPONSE', 'DETAILS / EXPLANATION'],
      ['Trainer Clearance Flag (needs_clearance)', client.needsClearance ? 'YES — CLEARANCE RECOMMENDED' : 'No', (client.medicalFlags || []).join(', ') || 'None'],
      ['Form Date', m.date || '', ''],
      ['Physician & Specialty', m.physician || '', m.specialty || ''],
      ['Physician Address & Phone', m.physicianAddress || '', m.physicianPhone || ''],
      ['Currently under a doctor’s care?', m.underDoctorsCare || 'No', m.underDoctorsCareExplain || ''],
      ['Last physical examination', m.lastPhysicalExam || '', ''],
      ['Exercise stress test?', m.exerciseStressTest || 'No', m.stressTestResult || 'N/A'],
      ['Regular medications?', m.regularMedications || 'No', m.regularMedicationsList || ''],
      ['Recently hospitalized?', m.recentlyHospitalized || 'No', m.recentlyHospitalizedExplain || ''],
      ['Do you smoke?', m.smoke || 'No', ''],
      ['Are you pregnant?', m.pregnant || 'No', ''],
      ['Drink alcohol > 3 times/week?', m.alcoholOver3PerWeek || 'No', ''],
      ['Is your stress level high?', m.highStressLevel || 'No', ''],
      ['Moderately active most days?', m.moderatelyActive || 'No', ''],
      ['High blood pressure?', m.highBloodPressure || 'No', ''],
      ['High cholesterol?', m.highCholesterol || 'No', ''],
      ['Diabetes?', m.diabetes || 'No', ''],
      ['Family history prior to age 55?', m.familyHistoryPrior55 || 'No', ''],
      ['Family heart attack prior to age 55?', m.familyHeartAttack || 'No', ''],
      ['Family stroke prior to age 55?', m.familyStroke || 'No', ''],
      ['Family high blood pressure prior to age 55?', m.familyHighBP || 'No', ''],
    ];

    // 3. Goals_Status
    const goalsStatus = [
      ['METRIC', 'VALUE'],
      ['Primary Goal', g.primaryGoal || ''],
      ['Starting Weight (kg)', startW],
      ['Current Weight (kg)', currW],
      ['Target Weight (kg)', targetW],
      ['Total Weight Change (kg)', lost],
      ['Remaining to Target (kg)', remaining],
      ['Goal Completion (%)', progressPct],
      ['Weekly Sessions Target', Number(g.weeklySessionsTarget || 4)],
      ['Preferred Reminder Time', g.preferredTime || '07:00 AM'],
      ['Coach Notes', client.trainerNotes || ''],
    ];

    // 4. Measurements_Log
    const measurementsLog = [['DATE', 'WEIGHT_KG', 'CHANGE_FROM_START_KG', 'NOTE']];
    for (const entry of client.weightLog || []) {
      const w = Number(entry.weight);
      measurementsLog.push([entry.date, w, Number((w - startW).toFixed(1)), entry.note || '']);
    }

    // 5. Weekly_Sessions
    const weeklySessions = [['DAY', 'TIME', 'WORKOUT_FOCUS', 'DURATION_MIN', 'NOTES']];
    for (const s of client.weeklySchedule || []) {
      weeklySessions.push([s.day || '', s.time || '', s.focus || '', Number(s.durationMin || 45), s.notes || '']);
    }

    // 6. Workout_Clips
    const workoutClips = [['DAY', 'EXERCISE', 'SETS_REPS', 'CLIP_PRESET', 'CUSTOM_CLIP_URL', 'FORM_CUE']];
    for (const s of client.weeklySchedule || []) {
      for (const ex of s.exercises || []) {
        workoutClips.push([s.day || '', ex.name || '', ex.sets || '', ex.clipPreset || '', ex.clipUrl || s.clipUrl || '', ex.cue || '']);
      }
    }

    // 7. Daily_Checklist
    const dailyChecklist = [['ITEM', 'CATEGORY', 'STATUS', 'XP_REWARD']];
    for (const c of client.dailyChecklist || []) {
      dailyChecklist.push([c.label, c.category, c.done ? 'Completed' : 'Pending', Number(c.xp || 0)]);
    }

    // 8. Gamification_Badges
    const gamificationBadges = [
      ['SUMMARY_KEY', 'VALUE', 'DETAIL'],
      ['Total XP', Number(gam.xp || 0), ''],
      ['Streak (Days)', Number(gam.streakDays || 0), ''],
      ['Weekly Sessions Completed', Number(gam.weeklySessionsCompleted || 0), ''],
      ['Total Sessions Completed', Number(gam.totalSessionsCompleted || 0), ''],
      ['BADGE_TITLE', 'UNLOCKED', 'DESCRIPTION'],
    ];
    for (const b of client.badges || []) {
      gamificationBadges.push([b.title, b.unlocked ? 'Unlocked' : 'Locked', b.desc]);
    }

    return {
      Profile_Consent: profileConsent,
      Medical_History: medicalHistory,
      Goals_Status: goalsStatus,
      Measurements_Log: measurementsLog,
      Weekly_Sessions: weeklySessions,
      Workout_Clips: workoutClips,
      Daily_Checklist: dailyChecklist,
      Gamification_Badges: gamificationBadges,
    };
  }

  function escapeXml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function downloadSpreadsheetMlFallback(client, sheets, filename) {
    let xml = '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>';
    xml += '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">';
    for (const [sheetName, rows] of Object.entries(sheets)) {
      xml += `<Worksheet ss:Name="${escapeXml(sheetName.slice(0, 31))}"><Table>`;
      for (const row of rows) {
        xml += '<Row>';
        for (const cell of row) {
          const type = typeof cell === 'number' && Number.isFinite(cell) ? 'Number' : 'String';
          xml += `<Cell><Data ss:Type="${type}">${escapeXml(cell)}</Data></Cell>`;
        }
        xml += '</Row>';
      }
      xml += '</Table></Worksheet>';
    }
    xml += '</Workbook>';

    const blob = new Blob([xml], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.replace(/\.xlsx$/, '.xls');
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Per .agent/rules/health-data-privacy.md Rule 8: filename ClientName_YYYY-MM-DD.xlsx
  function exportClientToExcel(client) {
    if (!client) return false;
    const sheets = buildClientSheetsData(client);
    const safeName = sanitizeFilename(client.medical?.name || client.email);
    const today = new Date().toISOString().slice(0, 10);
    const filename = `${safeName}_${today}.xlsx`;

    if (typeof XLSX !== 'undefined' && XLSX.utils && XLSX.writeFile) {
      const wb = XLSX.utils.book_new();
      for (const [sheetName, rows] of Object.entries(sheets)) {
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws['!cols'] = [{ wch: 38 }, { wch: 24 }, { wch: 28 }, { wch: 18 }, { wch: 28 }, { wch: 34 }];
        XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
      }
      XLSX.writeFile(wb, filename);
      return filename;
    }

    downloadSpreadsheetMlFallback(client, sheets, filename);
    return filename.replace(/\.xlsx$/, '.xls');
  }

  window.DikshaExcel = {
    exportClientToExcel,
    buildClientSheetsData,
  };
})();
