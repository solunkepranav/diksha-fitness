import { $, $$, WEEKDAYS, api, escapeHtml, showToast, state } from './core.js?v=7';
import { renderWeightChart } from './weight-chart.js?v=7';

let adminWired = false;

async function downloadBinaryEndpoint(url, fallbackFilename, triggerBtn) {
  const prevText = triggerBtn ? triggerBtn.textContent : '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = 'Exporting...';
  }
  try {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let errMsg = '';
      try {
        const err = JSON.parse(text);
        errMsg = err.error || err.message || '';
      } catch {
        errMsg = text;
      }
      throw new Error(errMsg || `Export failed (${res.status})`);
    }
    const disp = res.headers.get('content-disposition') || '';
    const utfMatch = disp.match(/filename\*=UTF-8''([^;\r\n]+)/i);
    const quotedMatch = disp.match(/filename="([^"]+)"/i);
    const plainMatch = disp.match(/filename=([^;\r\n]+)/i);
    const filename = utfMatch
      ? decodeURIComponent(utfMatch[1].trim())
      : quotedMatch
        ? quotedMatch[1].trim()
        : plainMatch
          ? plainMatch[1].trim()
          : fallbackFilename;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);
    showToast('EXPORT READY', `Downloaded ${filename}`);
  } catch (err) {
    showToast('EXPORT FAILED', err.message);
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = prevText;
    }
  }
}

function adminExportClientExcel(clientId, btn) {
  return downloadBinaryEndpoint(
    `/api/admin/clients/${encodeURIComponent(clientId)}/excel`,
    `Client_${clientId}.xlsx`,
    btn
  );
}

async function loadAdminReminderLog(clientId) {
  const list = $('#ad-reminder-log-list');
  if (!list) return;
  try {
    const data = await api(`/api/admin/clients/${encodeURIComponent(clientId)}/reminders`);
    const rows = data.reminders || [];
    list.innerHTML = rows.length
      ? rows
          .map(
            (r) => `
          <div class="med-kv">
            <span>${escapeHtml(r.kind)} · ${escapeHtml(r.channel.toUpperCase())} · ${escapeHtml(r.sent_at.slice(0, 16).replace('T', ' '))}</span>
            <strong>${escapeHtml(r.title)}</strong>
          </div>`
          )
          .join('')
      : '<div class="med-kv"><span>STATUS</span><strong>No reminders sent to this client yet.</strong></div>';
  } catch {
    list.innerHTML = '';
  }
}

function renderAdminInspector(client) {
  const m = client.medical || {};
  const g = client.goals || {};
  $('#ad-sel-name').textContent = m.name || client.email;
  $('#ad-sel-meta').textContent = `${client.email} · Tel: ${m.telephone || '--'} · Joined: ${client.joinedAt || '--'}`;
  $('#ad-trainer-notes').value = client.trainerNotes || '';

  state.weightChartAdmin = renderWeightChart('ad-client-chart', client);

  const lost = Math.max(0, Number((Number(g.startingWeight || 0) - Number(g.currentWeight || 0)).toFixed(1)));
  $('#ad-sel-stats').innerHTML = [
    ['Primary Goal', g.primaryGoal],
    ['Weight Progress', `${g.startingWeight} → ${g.currentWeight} kg (${lost} kg delta)`],
    ['Target Weight', `${g.targetWeight} kg`],
    ['Weekly Schedule', `${g.weeklySessionsTarget || 4} sessions @ ${g.preferredTime || '07:00 AM'}`],
    ['Gamification', `${client.gamification?.xp || 0} XP · ${client.gamification?.streakDays || 0} day streak`],
    ['Checklist Today', `${(client.dailyChecklist || []).filter((x) => x.done).length} / ${(client.dailyChecklist || []).length} done`],
  ]
    .map(([k, v]) => `<div class="med-kv"><span>${escapeHtml(k)}</span><strong>${escapeHtml(String(v || '--'))}</strong></div>`)
    .join('');

  const flags = client.medicalFlags || [];
  $('#ad-medical-alerts-banner').textContent = flags.length
    ? `MEDICAL ALERTS FLAGGED FOR DIKSHA’S ATTENTION: ${flags.join(' · ')}`
    : 'MEDICAL STATUS: ALL SCREENING CHECKS CLEAR — NO CLINICAL CONTRAINDICATIONS REPORTED.';

  const medEntries = [
    ['Name', m.name],
    ['Form Date', m.date],
    ['Telephone', m.telephone],
    ['Date of Birth', m.dob],
    ['Age (derived)', m.age],
    ['Height', m.height],
    ['Weight (derived)', m.weight],
    ['Address', m.address],
    ['Emergency Contact', m.emergencyContact],
    ['Relationship', m.relationship],
    ['Emergency Phone', m.phone],
    ['Physician', m.physician],
    ['Specialty', m.specialty],
    ['Physician Address', m.physicianAddress],
    ['Physician Phone', m.physicianPhone],
    ['Under Doctor Care?', `${m.underDoctorsCare || 'No'} ${m.underDoctorsCareExplain ? `(${m.underDoctorsCareExplain})` : ''}`],
    ['Last Physical Exam', m.lastPhysicalExam],
    ['Exercise Stress Test', `${m.exerciseStressTest || 'No'} ${m.stressTestResult ? `(${m.stressTestResult})` : ''}`],
    ['Regular Medications', `${m.regularMedications || 'No'} ${m.regularMedicationsList ? `(${m.regularMedicationsList})` : ''}`],
    ['Recently Hospitalized?', `${m.recentlyHospitalized || 'No'} ${m.recentlyHospitalizedExplain ? `(${m.recentlyHospitalizedExplain})` : ''}`],
    ['Smoke?', m.smoke],
    ['Pregnant?', m.pregnant],
    ['Alcohol > 3x/wk?', m.alcoholOver3PerWeek],
    ['High Stress Level?', m.highStressLevel],
    ['Moderately Active?', m.moderatelyActive],
    ['High Blood Pressure?', m.highBloodPressure],
    ['High Cholesterol?', m.highCholesterol],
    ['Diabetes?', m.diabetes],
    ['Family History < 55?', m.familyHistoryPrior55],
    ['Family Heart Attack < 55?', m.familyHeartAttack],
    ['Family Stroke < 55?', m.familyStroke],
    ['Family High BP < 55?', m.familyHighBP],
  ];
  $('#ad-medical-full-grid').innerHTML = medEntries
    .map(([k, v]) => `<div class="med-kv"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v || '—')}</strong></div>`)
    .join('');

  const schedGrid = $('#ad-schedule-editor');
  schedGrid.innerHTML = '';
  (client.recurringPlan || []).forEach((s, idx) => {
    const card = document.createElement('div');
    card.className = 'sched-edit-card';
    card.innerHTML = `
      <span class="mono-kicker dark">RECURRING SLOT ${idx + 1}</span>
      <div class="form-grid-3" style="margin-top:0.6rem;">
        <div class="field">
          <label>Day</label>
          <select data-idx="${idx}" data-field="day">
            ${WEEKDAYS.map((d) => `<option value="${d}" ${s.day === d ? 'selected' : ''}>${d}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Time</label>
          <input type="text" data-idx="${idx}" data-field="time" value="${escapeHtml(s.time)}" />
        </div>
        <div class="field">
          <label>Duration (min)</label>
          <input type="number" data-idx="${idx}" data-field="durationMin" value="${escapeHtml(String(s.durationMin || 45))}" />
        </div>
      </div>
      <div class="field">
        <label>Workout Focus</label>
        <input type="text" data-idx="${idx}" data-field="focus" value="${escapeHtml(s.focus)}" />
      </div>
      <div class="field">
        <label>Built-In Workout Clip Preset</label>
        <select data-idx="${idx}" data-field="clipPreset">
          <option value="squat-lunge" ${s.clipPreset === 'squat-lunge' ? 'selected' : ''}>Squat / Lunge Form</option>
          <option value="hinge-row" ${s.clipPreset === 'hinge-row' ? 'selected' : ''}>Hip Hinge / RDL / Row</option>
          <option value="push-press" ${s.clipPreset === 'push-press' ? 'selected' : ''}>Upper Push / Overhead Press</option>
          <option value="core-plank" ${s.clipPreset === 'core-plank' ? 'selected' : ''}>Core / Plank / Mobility</option>
          <option value="hiit-burpee" ${s.clipPreset === 'hiit-burpee' ? 'selected' : ''}>HIIT Conditioning</option>
        </select>
      </div>
      <div class="field">
        <label>Custom Workout Clip URL (YouTube or .mp4, optional)</label>
        <input type="url" data-idx="${idx}" data-field="clipUrl" value="${escapeHtml(s.clipUrl || '')}" placeholder="https://youtube.com/watch?v=..." />
      </div>
    `;
    schedGrid.appendChild(card);
  });

  loadAdminReminderLog(client.id);
}

async function loadAdminLeaderboard() {
  const tbody = $('#ad-lb-tbody');
  if (!tbody) return;
  try {
    const data = await api('/api/admin/leaderboard');
    tbody.innerHTML = '';
    (data.ranked || []).forEach((r) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${escapeHtml(r.name)}</strong>${r.featuredThisWeek ? ' <span class="flag-pill">CLIENT OF WEEK</span>' : ''}</td>
        <td><strong>${r.consistencyScore}</strong> / 100</td>
        <td>${r.streak} days</td>
        <td>${r.atRisk ? '<span class="flag-pill">AT RISK</span>' : '<span class="flag-pill clear">ACTIVE</span>'}</td>
        <td>
          ${r.consentPublic
            ? '<button type="button" class="btn-table solid cotw-btn">Feature Client of Week</button>'
            : '<span class="mono-label dark">No public consent</span>'}
        </td>
      `;
      const btn = $('.cotw-btn', tr);
      if (btn) {
        btn.addEventListener('click', async () => {
          try {
            await api('/api/admin/client-of-the-week', {
              method: 'POST',
              body: JSON.stringify({ clientId: r.id }),
            });
            loadAdminLeaderboard();
            showToast('FEATURED', `${r.name} set as Client of the Week.`);
          } catch (err) {
            showToast('ERROR', err.message);
          }
        });
      }
      tbody.appendChild(tr);
    });
  } catch {
    tbody.innerHTML = '';
  }
}

async function loadAdminVerificationQueue() {
  const box = $('#ad-verification-queue');
  if (!box) return;
  try {
    const data = await api('/api/admin/sessions/verification-queue');
    const items = data.sessions || [];
    if (!items.length) {
      box.innerHTML = '<div class="med-kv"><span>QUEUE</span><strong>No pending or today sessions right now.</strong></div>';
      return;
    }
    box.innerHTML = '';
    items.forEach((s) => {
      const div = document.createElement('div');
      div.className = 'med-kv';
      div.innerHTML = `
        <span>${escapeHtml(s.client_name)} · ${escapeHtml(s.status.toUpperCase())}</span>
        <strong>${escapeHtml(s.title)}</strong>
        <div style="margin-top:0.5rem;">
          <button type="button" class="btn-table solid verify-btn">Verify Completed (+100 XP)</button>
        </div>
      `;
      $('.verify-btn', div).addEventListener('click', async () => {
        try {
          await api(`/api/admin/sessions/${encodeURIComponent(s.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'completed' }),
          });
          const list = await api('/api/admin/clients');
          state.adminClients = list.clients || [];
          renderAdminDashboard();
          showToast('VERIFIED', `Marked ${s.client_name}’s session completed.`);
        } catch (err) {
          showToast('ERROR', err.message);
        }
      });
      box.appendChild(div);
    });
  } catch {
    box.innerHTML = '';
  }
}

export function renderAdminDashboard() {
  if (state.role !== 'admin') return;
  const clients = state.adminClients || [];
  const query = ($('#ad-search-input')?.value || '').trim().toLowerCase();
  const filtered = clients.filter((c) => {
    const hay = `${c.medical?.name || ''} ${c.email || ''} ${c.goals?.primaryGoal || ''}`.toLowerCase();
    return !query || hay.includes(query);
  });

  const totalLost = clients.reduce((sum, c) => {
    const s = Number(c.goals?.startingWeight || 0);
    const cur = Number(c.goals?.currentWeight || 0);
    return sum + Math.max(0, s - cur);
  }, 0);
  const flaggedCount = clients.filter((c) => (c.medicalFlags || []).length > 0).length;

  $('#ad-total-clients').textContent = String(clients.length);
  $('#ad-total-lost').textContent = `${totalLost.toFixed(1)} kg`;
  $('#ad-total-flags').textContent = String(flaggedCount);

  if (!state.selectedAdminClientId && clients[0]) {
    state.selectedAdminClientId = clients[0].id;
  }

  const tbody = $('#ad-roster-tbody');
  tbody.innerHTML = '';
  const mobileCards = $('#ad-mobile-cards');
  if (mobileCards) mobileCards.innerHTML = '';

  filtered.forEach((c) => {
    const g = c.goals || {};
    const flags = c.medicalFlags || [];
    const safety = c.safetyFlags || [];
    const startW = Number(g.startingWeight || 70);
    const currW = Number(g.currentWeight || startW);
    const targetW = Number(g.targetWeight || 65);
    const pct = startW > targetW
      ? Math.min(100, Math.max(0, Math.round(((startW - currW) / Math.max(0.1, startW - targetW)) * 100)))
      : 0;

    const tr = document.createElement('tr');
    if (c.id === state.selectedAdminClientId) tr.classList.add('selected-row');
    tr.innerHTML = `
      <td><input type="checkbox" class="ad-row-check" value="${escapeHtml(c.id)}" aria-label="Select ${escapeHtml(c.medical?.name || c.email)}" /></td>
      <td>
        <strong>${escapeHtml(c.medical?.name || 'Unnamed')}</strong><br />
        <span class="mono-label dark">${escapeHtml(c.email)}</span>
      </td>
      <td>${escapeHtml(g.primaryGoal || '--')}</td>
      <td><strong>${startW} → ${currW} kg</strong><br /><span class="mono-label dark">Target ${targetW} kg</span></td>
      <td>${c.gamification?.weeklySessionsCompleted || 0} / ${g.weeklySessionsTarget || 4} (${escapeHtml(g.preferredTime || '07:00 AM')})</td>
      <td>
        ${c.needsClearance ? '<span class="flag-pill">NEEDS CLEARANCE</span> ' : ''}
        ${safety.map((sf) => `<span class="flag-pill">${escapeHtml(sf)}</span>`).join(' ')}
        ${flags.length ? `<span class="flag-pill clear">${flags.length} MED</span>` : '<span class="flag-pill clear">CLEAR</span>'}
      </td>
      <td>
        <div class="row-actions">
          <button type="button" class="btn-table inspect-btn">Inspect</button>
          <button type="button" class="btn-table solid excel-btn">Export .xlsx</button>
        </div>
      </td>
    `;
    $('.inspect-btn', tr).addEventListener('click', () => {
      state.selectedAdminClientId = c.id;
      renderAdminDashboard();
      $('#ad-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('.excel-btn', tr).addEventListener('click', async (ev) => {
      await adminExportClientExcel(c.id, ev.currentTarget);
    });
    tbody.appendChild(tr);

    if (mobileCards) {
      const card = document.createElement('div');
      card.className = `admin-client-card ${c.id === state.selectedAdminClientId ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="admin-card-top">
          <div>
            <strong>${escapeHtml(c.medical?.name || 'Unnamed')}</strong>
            <span class="admin-card-sub">${pct}% goal · ${c.gamification?.streakDays || 0}d streak</span>
          </div>
          <button type="button" class="btn-table solid card-xlsx-btn">.xlsx</button>
        </div>
        <div class="admin-card-flags">
          ${c.needsClearance ? '<span class="flag-pill">CLEARANCE</span>' : ''}
          ${flags.length ? `<span class="flag-pill clear">${flags.length} flags</span>` : '<span class="flag-pill clear">Clear</span>'}
        </div>
      `;
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('.card-xlsx-btn')) return;
        state.selectedAdminClientId = c.id;
        renderAdminDashboard();
        $('#ad-inspector')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      $('.card-xlsx-btn', card)?.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await adminExportClientExcel(c.id, ev.currentTarget);
      });
      mobileCards.appendChild(card);
    }
  });

  const selected = clients.find((c) => c.id === state.selectedAdminClientId) || clients[0];
  if (selected) renderAdminInspector(selected);
  loadAdminVerificationQueue();
  loadAdminLeaderboard();
}

export function initAdminApp() {
  if (adminWired) return;
  adminWired = true;

  $('#ad-gen-checkin-code-btn')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/checkin-codes/regenerate', {
        method: 'POST',
        body: JSON.stringify({ ttlMinutes: 120 }),
      });
      const badge = $('#ad-checkin-code-display');
      if (badge) {
        badge.textContent = `CODE: ${res.code}`;
        badge.classList.remove('hidden');
      }
      showToast('GYM CHECK-IN CODE', `Active for 2 hours: ${res.code}`);
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#ad-send-nudge-btn')?.addEventListener('click', async () => {
    if (!state.selectedAdminClientId) return;
    try {
      const kind = $('#ad-nudge-kind').value;
      const out = await api(`/api/admin/clients/${state.selectedAdminClientId}/nudge`, {
        method: 'POST',
        body: JSON.stringify({ kind }),
      });
      await loadAdminReminderLog(state.selectedAdminClientId);
      showToast('NUDGE SENT', out.sent ? `Delivered via ${out.channel}.` : `Skipped (${out.skipped || 'already sent'}).`);
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#ad-search-input')?.addEventListener('input', () => renderAdminDashboard());

  $('#ad-export-client-excel')?.addEventListener('click', async (ev) => {
    if (state.selectedAdminClientId) {
      await adminExportClientExcel(state.selectedAdminClientId, ev.currentTarget);
    }
  });

  $('#ad-select-all')?.addEventListener('change', (e) => {
    $$('.ad-row-check').forEach((cb) => { cb.checked = Boolean(e.target.checked); });
  });

  $('#ad-export-selected-zip')?.addEventListener('click', async (ev) => {
    const checkedIds = $$('.ad-row-check:checked').map((cb) => cb.value);
    const url = checkedIds.length
      ? `/api/admin/export/all?ids=${encodeURIComponent(checkedIds.join(','))}`
      : '/api/admin/export/all';
    await downloadBinaryEndpoint(url, 'Diksha_Clients.zip', ev.currentTarget);
  });

  $('#ad-save-notes-btn')?.addEventListener('click', async () => {
    const selected = state.adminClients.find((c) => c.id === state.selectedAdminClientId);
    if (!selected) return;
    try {
      const trainerNotes = $('#ad-trainer-notes').value;
      const res = await api(`/api/admin/clients/${selected.id}/plan`, {
        method: 'PUT',
        body: JSON.stringify({ trainerNotes }),
      });
      const idx = state.adminClients.findIndex((c) => c.id === selected.id);
      if (idx >= 0) state.adminClients[idx] = res.client;
      showToast('NOTES SAVED', `Updated coaching notes for ${selected.medical?.name}.`);
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#ad-save-schedule-btn')?.addEventListener('click', async () => {
    const selected = state.adminClients.find((c) => c.id === state.selectedAdminClientId);
    if (!selected) return;
    const cloned = JSON.parse(JSON.stringify(selected.recurringPlan || []));
    $$('#ad-schedule-editor [data-idx]').forEach((el) => {
      const idx = Number(el.dataset.idx);
      const field = el.dataset.field;
      if (!cloned[idx]) return;
      cloned[idx][field] = field === 'durationMin' ? Number(el.value) : el.value;
    });
    try {
      const res = await api(`/api/admin/clients/${selected.id}/plan`, {
        method: 'PUT',
        body: JSON.stringify({ recurringPlan: cloned }),
      });
      const idx = state.adminClients.findIndex((c) => c.id === selected.id);
      if (idx >= 0) state.adminClients[idx] = res.client;
      renderAdminDashboard();
      showToast('PLAN & SESSIONS UPDATED', `Regenerated 8 weeks of sessions for ${selected.medical?.name}.`);
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });
}
