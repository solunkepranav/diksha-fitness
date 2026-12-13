import {
  $,
  $$,
  WEEKDAYS,
  api,
  closeModalDomOnly,
  closeModalWithHistory,
  escapeHtml,
  openModalWithHistory,
  registerModalCloser,
  showToast,
  state,
} from './core.js?v=10';
import { renderWeightChart } from './weight-chart.js?v=10';

let adminWired = false;
let adminLeads = [];
let adminLeadFilter = 'all';
let adminLeadSearch = '';
let adminLeadTemplates = {};
let adminLeadSiteUrl = window.location.origin;
let adminNotifStatus = { anyConfigured: true };
let pendingDeleteLeadId = null;

function formatRelativeTime(iso) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) {
    const m = Math.floor(diffSec / 60);
    return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`;
  }
  if (diffSec < 86400) {
    const h = Math.floor(diffSec / 3600);
    return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  }
  const d = Math.floor(diffSec / 86400);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}

function formatExactIST(iso) {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return String(iso || '');
  }
}

function getLeadLangPref() {
  try {
    return localStorage.getItem('diksha_lead_wa_lang') || 'en';
  } catch {
    return 'en';
  }
}

function setLeadLangPref(lang) {
  try {
    localStorage.setItem('diksha_lead_wa_lang', lang);
  } catch {}
}

function buildLeadMessage(tplKind, lang, lead) {
  const key = tplKind === 'first_contact' ? `first_contact_${lang || 'en'}` : tplKind;
  const tpl = adminLeadTemplates[key] || adminLeadTemplates.first_contact_en || '';
  return tpl
    .replace(/\{name\}/g, String(lead.name || ''))
    .replace(/\{site_url\}/g, String(adminLeadSiteUrl || window.location.origin));
}

function buildLeadWaUrl(lead, msg) {
  const digits = String(lead.phone_normalized || lead.phone || '').replace(/[^\d]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`;
}

export function setAdminTab(tabName) {
  const valid = ['clients', 'leads', 'settings'].includes(tabName) ? tabName : 'clients';
  $$('[data-ad-tab]').forEach((btn) => {
    const active = btn.dataset.adTab === valid;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $('#ad-panel-clients')?.classList.toggle('hidden', valid !== 'clients');
  $('#ad-panel-leads')?.classList.toggle('hidden', valid !== 'leads');
  $('#ad-panel-settings')?.classList.toggle('hidden', valid !== 'settings');
}

function updateLeadAlertBanners() {
  const showWarn = adminNotifStatus && adminNotifStatus.anyConfigured === false;
  $('#ad-leads-alert-banner')?.classList.toggle('hidden', !showWarn);
  $('#ad-settings-alert-banner')?.classList.toggle('hidden', !showWarn);

  const badge = $('#ad-leads-badge');
  const newCount = adminLeads.filter((l) => (l.status || 'new') === 'new').length;
  if (badge) {
    badge.textContent = String(newCount);
    badge.classList.toggle('hidden', newCount <= 0);
  }

  const summary = $('#ad-notif-status-summary');
  if (summary) {
    const parts = [];
    parts.push(`Email: ${adminNotifStatus?.emailConfigured ? 'Configured' : 'Not configured'}`);
    parts.push(`Web Push: ${adminNotifStatus?.pushConfigured ? 'Active on device' : 'Not subscribed'}`);
    summary.textContent = parts.join(' · ');
  }
}

export async function loadAdminLeads() {
  try {
    const data = await api('/api/admin/leads');
    adminLeads = data.leads || [];
    adminLeadTemplates = data.templates || {};
    adminLeadSiteUrl = data.siteUrl || window.location.origin;
    adminNotifStatus = data.notificationStatus || { anyConfigured: false };
    updateLeadAlertBanners();
    renderAdminLeads();
    renderAdminSettingsTemplates();
  } catch (err) {
    showToast('ERROR', err.message);
  }
}

function renderAdminSettingsTemplates() {
  if ($('#tpl-first-en')) $('#tpl-first-en').value = adminLeadTemplates.first_contact_en || '';
  if ($('#tpl-first-hi')) $('#tpl-first-hi').value = adminLeadTemplates.first_contact_hi || '';
  if ($('#tpl-first-mr')) $('#tpl-first-mr').value = adminLeadTemplates.first_contact_mr || '';
  if ($('#tpl-no-answer')) $('#tpl-no-answer').value = adminLeadTemplates.no_answer || '';
  if ($('#tpl-invite-join')) $('#tpl-invite-join').value = adminLeadTemplates.invite_join || '';
}

async function markLeadAutoContacted(leadId) {
  try {
    const res = await api(`/api/admin/leads/${encodeURIComponent(leadId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ autoContacted: true }),
    });
    const idx = adminLeads.findIndex((l) => l.id === leadId);
    if (idx >= 0 && res.lead) adminLeads[idx] = res.lead;
    updateLeadAlertBanners();
    renderAdminLeads();
  } catch {}
}

export function renderAdminLeads() {
  const list = $('#ad-leads-list');
  if (!list) return;
  const q = adminLeadSearch.trim().toLowerCase();
  const filtered = adminLeads.filter((l) => {
    const st = l.status || 'new';
    if (adminLeadFilter !== 'all' && st !== adminLeadFilter) return false;
    if (!q) return true;
    const hay = `${l.name || ''} ${l.phone_normalized || l.phone || ''} ${l.notes || ''}`.toLowerCase();
    return hay.includes(q);
  });

  if (!filtered.length) {
    list.innerHTML = '<p class="muted-text">No callback leads match this filter.</p>';
    return;
  }

  const savedLang = getLeadLangPref();
  list.innerHTML = '';

  for (const lead of filtered) {
    const phoneE164 = lead.phone_normalized || lead.phone || '';
    const status = lead.status || 'new';
    const relTime = formatRelativeTime(lead.created_at);
    const exactTime = formatExactIST(lead.created_at);

    const card = document.createElement('article');
    card.className = 'lead-card';
    card.dataset.leadId = lead.id;

    const firstMsg = buildLeadMessage('first_contact', savedLang, lead);
    const inviteMsg = buildLeadMessage('invite_join', savedLang, lead);

    card.innerHTML = `
      <div class="lead-card-head">
        <div>
          <h4 class="lead-card-name">${escapeHtml(lead.name)}</h4>
          <div class="lead-card-phone">${escapeHtml(phoneE164)}</div>
          <button type="button" class="lead-time-btn" data-exact="${escapeHtml(exactTime)}" data-rel="${escapeHtml(relTime)}">${escapeHtml(relTime)}</button>
        </div>
        <span class="lead-status-chip ${status === 'new' ? 'is-new' : ''}">${escapeHtml(status.replace('_', ' '))}</span>
      </div>
      <div class="lead-tpl-bar">
        <select class="lead-tpl-select" aria-label="WhatsApp template">
          <option value="first_contact">First contact</option>
          <option value="no_answer">No answer follow-up</option>
          <option value="invite_join">Invite to join</option>
        </select>
        <select class="lead-lang-select" aria-label="Message language">
          <option value="en" ${savedLang === 'en' ? 'selected' : ''}>English</option>
          <option value="hi" ${savedLang === 'hi' ? 'selected' : ''}>Hindi</option>
          <option value="mr" ${savedLang === 'mr' ? 'selected' : ''}>Marathi</option>
        </select>
      </div>
      <div class="lead-actions-grid">
        <a class="lead-action-btn primary lead-call-btn" href="tel:${escapeHtml(phoneE164)}">Call</a>
        <a class="lead-action-btn primary lead-wa-btn" href="${escapeHtml(buildLeadWaUrl(lead, firstMsg))}" target="_blank" rel="noopener">WhatsApp</a>
        <button type="button" class="lead-action-btn lead-copy-btn">Copy number</button>
        <button type="button" class="lead-action-btn lead-invite-btn">Invite to join</button>
      </div>
      <div class="lead-controls-row">
        <select class="lead-status-select" aria-label="Lead status">
          <option value="new" ${status === 'new' ? 'selected' : ''}>New</option>
          <option value="contacted" ${status === 'contacted' ? 'selected' : ''}>Contacted</option>
          <option value="booked" ${status === 'booked' ? 'selected' : ''}>Booked</option>
          <option value="not_interested" ${status === 'not_interested' ? 'selected' : ''}>Not interested</option>
        </select>
        <input type="text" class="lead-note-input" placeholder="Private note..." value="${escapeHtml(lead.notes || '')}" />
        <button type="button" class="btn-solid-sm lead-note-save-btn">Save</button>
        <button type="button" class="lead-action-btn lead-delete-btn">Delete</button>
      </div>
    `;

    const timeBtn = $('.lead-time-btn', card);
    timeBtn?.addEventListener('click', () => {
      const showingExact = timeBtn.dataset.showing === 'exact';
      timeBtn.textContent = showingExact ? timeBtn.dataset.rel : `${timeBtn.dataset.exact} (IST)`;
      timeBtn.dataset.showing = showingExact ? 'rel' : 'exact';
    });

    const tplSelect = $('.lead-tpl-select', card);
    const langSelect = $('.lead-lang-select', card);
    const waBtn = $('.lead-wa-btn', card);
    const refreshWaHref = () => {
      const lang = langSelect.value;
      setLeadLangPref(lang);
      const msg = buildLeadMessage(tplSelect.value, lang, lead);
      waBtn.href = buildLeadWaUrl(lead, msg);
    };
    tplSelect?.addEventListener('change', refreshWaHref);
    langSelect?.addEventListener('change', refreshWaHref);

    $('.lead-call-btn', card)?.addEventListener('click', () => {
      markLeadAutoContacted(lead.id);
    });
    waBtn?.addEventListener('click', () => {
      markLeadAutoContacted(lead.id);
    });

    $('.lead-copy-btn', card)?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(phoneE164);
        showToast('COPIED', phoneE164);
      } catch {
        showToast('PHONE', phoneE164);
      }
    });

    $('.lead-invite-btn', card)?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(inviteMsg);
        showToast('INVITE COPIED', 'Copied invite message with /join link.');
      } catch {
        window.open(buildLeadWaUrl(lead, inviteMsg), '_blank', 'noopener');
      }
    });

    const statusSelect = $('.lead-status-select', card);
    const noteInput = $('.lead-note-input', card);
    const saveLeadPatch = async () => {
      try {
        const res = await api(`/api/admin/leads/${encodeURIComponent(lead.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: statusSelect.value,
            notes: noteInput.value,
            contacted: statusSelect.value === 'contacted' || statusSelect.value === 'booked',
          }),
        });
        const idx = adminLeads.findIndex((l) => l.id === lead.id);
        if (idx >= 0 && res.lead) adminLeads[idx] = res.lead;
        updateLeadAlertBanners();
        renderAdminLeads();
        showToast('LEAD UPDATED', `${lead.name} saved.`);
      } catch (err) {
        showToast('ERROR', err.message);
      }
    };
    statusSelect?.addEventListener('change', saveLeadPatch);
    $('.lead-note-save-btn', card)?.addEventListener('click', saveLeadPatch);

    $('.lead-delete-btn', card)?.addEventListener('click', () => {
      pendingDeleteLeadId = lead.id;
      const desc = $('#ad-lead-delete-desc');
      if (desc) desc.textContent = `Delete callback request from ${lead.name} (${phoneE164})?`;
      openModalWithHistory('ad-lead-delete-modal');
    });

    list.appendChild(card);
  }
}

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

async function loadAdminDeliveryHealth() {
  const grid = $('#ad-delivery-health-grid');
  const weekly = $('#ad-weekly-sent-list');
  const banner = $('#ad-reminders-health-banner');
  if (!grid) return;
  try {
    const h = await api('/api/admin/delivery-health');
    const waEnabled = h.whatsappConfigured !== undefined;
    const reasons = [];
    if (!h.emailConfigured) reasons.push(h.emailReason || 'Email not configured');
    if (!h.pushConfigured) reasons.push('Push VAPID keys not set');
    if (waEnabled && !h.whatsappConfigured) reasons.push('WhatsApp Cloud API not configured');
    const noneReady = !h.emailConfigured && !h.pushConfigured && (!waEnabled || !h.whatsappConfigured);
    if (banner) {
      banner.textContent = noneReady
        ? `Reminders are not being delivered: ${reasons.join('; ')}.`
        : '';
      banner.classList.toggle('hidden', !noneReady);
    }
    const txMailBanner = $('#ad-transactional-mail-banner');
    if (txMailBanner) {
      txMailBanner.classList.toggle('hidden', Boolean(h.transactionalMailConfigured));
    }

    const rows = [];
    if (waEnabled) rows.push(['WhatsApp Cloud API', h.whatsappConfigured ? 'Configured' : 'Not configured']);
    rows.push(['Email (Resend)', h.emailConfigured ? 'Configured' : `Off (${h.emailReason || 'not set'})`]);
    rows.push(['Web Push (VAPID)', h.pushConfigured ? 'Configured' : 'Not configured']);
    rows.push(['Last Successful Send', h.lastSuccessAt ? `${h.lastSuccessAt.slice(0, 16).replace('T', ' ')} (${h.lastSuccessChannel})` : 'None yet']);
    rows.push(['Last Error', h.lastError ? `${h.lastError}` : 'None']);

    grid.innerHTML = rows
      .map(([k, v]) => `<div class="med-kv"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`)
      .join('');

    if (weekly) {
      const counts = h.weeklyCounts || [];
      weekly.innerHTML = counts.length
        ? counts
            .map(
              (c) => `<div class="med-kv"><span>${escapeHtml(c.name)}</span><strong>${Number(c.sent_count || 0)} sent this week</strong></div>`
            )
            .join('')
        : '<div class="med-kv"><span>WEEKLY COUNTS</span><strong>No clients yet.</strong></div>';
    }
  } catch {
    grid.innerHTML = '';
  }
}

let adminClips = [];
async function loadAdminClips() {
  try {
    const data = await api('/api/admin/clips');
    adminClips = data.clips || [];
    const sel = $('#ad-oneoff-clip');
    if (sel) {
      sel.innerHTML = adminClips
        .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.title)}</option>`)
        .join('');
    }
    const list = $('#ad-clips-list');
    if (list) {
      list.innerHTML = adminClips.length
        ? adminClips
            .map(
              (c) => `
            <div class="med-kv">
              <span>${escapeHtml(c.title)} ${c.video_url ? '· Video' : '· No video URL'}</span>
              <button type="button" class="btn-table ad-del-clip-btn" data-clip-id="${escapeHtml(c.id)}">Delete</button>
            </div>`
            )
            .join('')
        : '<div class="med-kv"><span>CLIPS</span><strong>No clips yet.</strong></div>';
      $$('.ad-del-clip-btn', list).forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await api(`/api/admin/clips/${encodeURIComponent(btn.dataset.clipId)}`, { method: 'DELETE' });
            await loadAdminClips();
            showToast('CLIP DELETED', 'Removed from library.');
          } catch (err) {
            showToast('ERROR', err.message);
          }
        });
      });
    }
  } catch {}
}

function getClientNoChannelReason(c) {
  const rp = c.reminderPreferences || {};
  const ch = rp.channel || (rp.pushEnabled ? 'push' : rp.emailEnabled ? 'email' : 'none');
  if (ch === 'none') return 'No reminders chosen';
  if (ch === 'push' && !rp.hasPushSubscription) return 'App notification not enabled';
  if (ch === 'email' && !c.emailVerified) return 'Email unverified';
  if (ch === 'whatsapp' && (!rp.whatsappOptInAt || rp.whatsappOptOutAt)) return 'WhatsApp not opted in';
  return null;
}

function renderNoChannelClients() {
  const clients = state.adminClients || [];
  const broken = clients
    .map((c) => ({ client: c, reason: getClientNoChannelReason(c) }))
    .filter((x) => Boolean(x.reason));

  const badge = $('#ad-no-channel-badge');
  if (badge) {
    badge.textContent = String(broken.length);
    badge.classList.toggle('hidden', broken.length <= 0);
  }
  const panel = $('#ad-no-channel-panel');
  const list = $('#ad-no-channel-list');
  if (!panel || !list) return;
  panel.classList.toggle('hidden', broken.length <= 0);
  if (!broken.length) {
    list.innerHTML = '';
    return;
  }
  list.innerHTML = broken
    .map(({ client, reason }) => {
      const name = client.medical?.name || client.email;
      const digits = String(client.medical?.telephone || '').replace(/[^\d]/g, '');
      const waDigits = digits.length === 10 ? `91${digits}` : digits;
      const msg = `Hi ${name}, please open the Diksha Studio app and turn on reminders (App notification or Email) so you don't miss your sessions.`;
      const waLink = waDigits
        ? `<a class="btn-table solid" href="https://wa.me/${escapeHtml(waDigits)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">WhatsApp</a>`
        : '';
      return `
        <div class="med-kv">
          <span>${escapeHtml(name)} · ${escapeHtml(reason)}</span>
          ${waLink}
        </div>`;
    })
    .join('');
}

async function loadAdminReminderLog(clientId) {
  const list = $('#ad-reminder-log-list');
  const infoEl = $('#ad-client-channel-info');
  const client = state.adminClients.find((c) => c.id === clientId);
  if (infoEl && client) {
    const rp = client.reminderPreferences || {};
    const waEnabled = Boolean(window.__dikshaWaRemindersAvailable);
    const waPart = waEnabled
      ? ` · WhatsApp: ${rp.whatsappOptOutAt ? 'Opted out (STOP)' : rp.whatsappOptInAt ? `Opted in (${rp.whatsappNumber || ''})` : 'Not opted in'}`
      : '';
    infoEl.textContent = `Channel: ${String(rp.channel || 'push').toUpperCase()}${waPart}`;
  }
  if (!list) return;
  try {
    const data = await api(`/api/admin/clients/${encodeURIComponent(clientId)}/reminders`);
    const rows = data.reminders || [];
    list.innerHTML = rows.length
      ? rows
          .map((r) => {
            const st = String(r.status || 'sent').toUpperCase();
            const errSuffix = r.error ? ` — ${r.error}` : '';
            return `
          <div class="med-kv">
            <span>${escapeHtml(r.kind)} · ${escapeHtml(String(r.channel || '').toUpperCase())} · ${escapeHtml(st)} · ${escapeHtml(r.sent_at.slice(0, 16).replace('T', ' '))}</span>
            <strong>${escapeHtml(r.title)}${escapeHtml(errSuffix)}</strong>
          </div>`;
          })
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

  const upcomingList = $('#ad-upcoming-sessions-list');
  const upcomingHead = $('#ad-upcoming-sessions-head');
  const clearUpcomingBtn = $('#ad-clear-upcoming-btn');
  if (upcomingList) {
    const allUpcoming = (client.sessions || []).filter((s) => s.status === 'scheduled');
    const upcoming = allUpcoming.slice(0, 8);
    if (upcomingHead) {
      upcomingHead.textContent = allUpcoming.length
        ? `Showing ${upcoming.length} of ${allUpcoming.length} upcoming scheduled sessions`
        : 'Upcoming scheduled sessions (0)';
    }
    if (clearUpcomingBtn) {
      clearUpcomingBtn.disabled = allUpcoming.length === 0;
    }
    upcomingList.innerHTML = upcoming.length
      ? upcoming
          .map(
            (s) => `
          <div class="med-kv">
            <span>${escapeHtml(s.localDate)} · ${escapeHtml(s.title)}</span>
            <div style="display:flex; gap:0.4rem;">
              <button type="button" class="btn-table ad-move-sess-btn" data-sess-id="${escapeHtml(s.id)}" data-starts="${escapeHtml(s.startsAt)}">+1h</button>
              <button type="button" class="btn-table ad-cancel-sess-btn" data-sess-id="${escapeHtml(s.id)}">Cancel</button>
            </div>
          </div>`
          )
          .join('')
      : '<div class="med-kv"><span>UPCOMING</span><strong>No scheduled sessions.</strong></div>';

    $$('.ad-move-sess-btn', upcomingList).forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const nextIso = new Date(new Date(btn.dataset.starts).getTime() + 3600 * 1000).toISOString();
          await api(`/api/admin/sessions/${encodeURIComponent(btn.dataset.sessId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ startsAt: nextIso }),
          });
          const list = await api('/api/admin/clients');
          state.adminClients = list.clients || [];
          renderAdminDashboard();
          showToast('SESSION MOVED', 'Moved +1 hour and notified client.');
        } catch (err) {
          showToast('ERROR', err.message);
        }
      });
    });

    $$('.ad-cancel-sess-btn', upcomingList).forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/admin/sessions/${encodeURIComponent(btn.dataset.sessId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'cancelled' }),
          });
          const list = await api('/api/admin/clients');
          state.adminClients = list.clients || [];
          renderAdminDashboard();
          showToast('SESSION CANCELLED', 'Cancelled session and notified client.');
        } catch (err) {
          showToast('ERROR', err.message);
        }
      });
    });
  }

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
  renderNoChannelClients();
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
        ${!c.healthCheckComplete ? '<span class="flag-pill">INCOMPLETE HEALTH CHECK</span> ' : ''}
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
          ${!c.healthCheckComplete ? '<span class="flag-pill">INCOMPLETE HEALTH CHECK</span>' : ''}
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
      showToast(
        'NUDGE SENT',
        out.sent
          ? `Delivered via ${out.channel}.`
          : out.inAppSaved
            ? `Saved in-app on Today (${out.skipped || 'push not subscribed'}).`
            : `Skipped (${out.skipped || out.error || 'already sent'}).`
      );
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#ad-send-test-reminder-btn')?.addEventListener('click', async () => {
    if (!state.selectedAdminClientId) return;
    try {
      const out = await api(`/api/admin/clients/${state.selectedAdminClientId}/test-reminder`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await loadAdminReminderLog(state.selectedAdminClientId);
      showToast('TEST REMINDER', out.sent ? `Sent via ${out.channel}.` : `Not delivered (${out.error || out.skipped || 'failed'}).`);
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

  // Admin top tabs (Clients / Leads / Settings)
  $$('[data-ad-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.adTab;
      setAdminTab(tab);
      if (tab === 'leads' || tab === 'settings') {
        loadAdminLeads();
      }
      if (tab === 'settings') {
        loadAdminDeliveryHealth();
        loadAdminClips();
      }
    });
  });

  $('#ad-leads-search')?.addEventListener('input', (e) => {
    adminLeadSearch = e.target.value || '';
    renderAdminLeads();
  });

  $$('#ad-lead-filters [data-lead-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      adminLeadFilter = btn.dataset.leadFilter || 'all';
      $$('#ad-lead-filters [data-lead-filter]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderAdminLeads();
    });
  });

  $('#ad-export-leads-csv')?.addEventListener('click', async (ev) => {
    const today = new Date().toISOString().slice(0, 10);
    await downloadBinaryEndpoint('/api/admin/leads.csv', `diksha-leads-${today}.csv`, ev.currentTarget);
  });

  $('#ad-wa-templates-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/admin/lead-templates', {
        method: 'PUT',
        body: JSON.stringify({
          first_contact_en: $('#tpl-first-en')?.value || '',
          first_contact_hi: $('#tpl-first-hi')?.value || '',
          first_contact_mr: $('#tpl-first-mr')?.value || '',
          no_answer: $('#tpl-no-answer')?.value || '',
          invite_join: $('#tpl-invite-join')?.value || '',
        }),
      });
      adminLeadTemplates = res.templates || adminLeadTemplates;
      renderAdminLeads();
      showToast('TEMPLATES SAVED', 'WhatsApp callback templates updated.');
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#ad-add-oneoff-btn')?.addEventListener('click', async () => {
    if (!state.selectedAdminClientId) return;
    const title = ($('#ad-oneoff-title')?.value || '').trim();
    const dtVal = $('#ad-oneoff-datetime')?.value || '';
    const clipId = $('#ad-oneoff-clip')?.value || undefined;
    if (!title || !dtVal) {
      showToast('MISSING FIELDS', 'Enter a title and date/time.');
      return;
    }
    try {
      await api(`/api/admin/clients/${state.selectedAdminClientId}/sessions`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          startsAt: new Date(dtVal).toISOString(),
          clipId,
          notifyClient: true,
        }),
      });
      const list = await api('/api/admin/clients');
      state.adminClients = list.clients || [];
      renderAdminDashboard();
      showToast('SESSION ADDED', 'One-off session scheduled and client notified.');
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#ad-clear-upcoming-btn')?.addEventListener('click', async () => {
    if (!state.selectedAdminClientId) return;
    const btn = $('#ad-clear-upcoming-btn');
    if (btn) btn.disabled = true;
    try {
      const res = await api(`/api/admin/clients/${encodeURIComponent(state.selectedAdminClientId)}/sessions`, {
        method: 'DELETE',
      });
      const list = await api('/api/admin/clients');
      state.adminClients = list.clients || [];
      renderAdminDashboard();
      showToast('SESSIONS CLEARED', `Cleared ${res.cleared || 0} upcoming scheduled sessions.`);
    } catch (err) {
      showToast('ERROR', err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  $('#ad-clip-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/clips', {
        method: 'POST',
        body: JSON.stringify({
          title: ($('#ad-clip-title')?.value || '').trim(),
          videoUrl: ($('#ad-clip-url')?.value || '').trim(),
          cues: ($('#ad-clip-cues')?.value || '').trim(),
        }),
      });
      e.target.reset();
      await loadAdminClips();
      showToast('CLIP SAVED', 'Workout clip added to library.');
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#ad-enable-push-btn')?.addEventListener('click', async () => {
    try {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        throw new Error('Web Push is not supported on this browser.');
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notification permission denied.');
      const { publicKey } = await api('/api/push/vapid-public-key');
      if (!publicKey) throw new Error('VAPID public key is not configured on the server.');
      const reg = await navigator.serviceWorker.ready;
      const padding = '='.repeat((4 - (publicKey.length % 4)) % 4);
      const b64 = (publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
      const rawData = window.atob(b64);
      const appKey = new Uint8Array(rawData.length);
      for (let i = 0; i < rawData.length; i++) appKey[i] = rawData.charCodeAt(i);
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
      await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify(sub.toJSON()) });
      await loadAdminLeads();
      showToast('PUSH ENABLED', 'You will receive instant alerts for new leads.');
    } catch (err) {
      showToast('PUSH ERROR', err.message);
    }
  });

  registerModalCloser('ad-lead-delete-modal', () => closeModalDomOnly('ad-lead-delete-modal'));
  $('#ad-lead-delete-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'ad-lead-delete-modal') closeModalWithHistory('ad-lead-delete-modal');
  });
  $('#ad-lead-delete-close')?.addEventListener('click', () => closeModalWithHistory('ad-lead-delete-modal'));
  $('#ad-lead-delete-cancel')?.addEventListener('click', () => closeModalWithHistory('ad-lead-delete-modal'));
  $('#ad-lead-delete-confirm')?.addEventListener('click', async () => {
    if (!pendingDeleteLeadId) return;
    const id = pendingDeleteLeadId;
    pendingDeleteLeadId = null;
    try {
      await api(`/api/admin/leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
      adminLeads = adminLeads.filter((l) => l.id !== id);
      closeModalWithHistory('ad-lead-delete-modal');
      updateLeadAlertBanners();
      renderAdminLeads();
      showToast('LEAD DELETED', 'Removed callback lead.');
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });
}
