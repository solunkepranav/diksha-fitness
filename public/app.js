(() => {
  'use strict';

  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const TOKEN_KEY = 'diksha_studio_token';

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    role: null,
    user: null,
    adminClients: [],
    selectedAdminClientId: null,
    weightChartClient: null,
    weightChartAdmin: null,
    clipAnimFrame: null,
    activeExerciseIdx: 0,
  };

  function $(sel, root = document) {
    return root.querySelector(sel);
  }
  function $$(sel, root = document) {
    return Array.from(root.querySelectorAll(sel));
  }

  function showToast(title, message, duration = 4800) {
    const stack = $('#toast-stack');
    if (!stack) return;
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.innerHTML = `<strong>${escapeHtml(title)}</strong><div>${escapeHtml(message)}</div>`;
    stack.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transition = 'opacity 0.25s';
      setTimeout(() => item.remove(), 260);
    }, duration);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function api(url, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function setView(viewName) {
    $$('.view').forEach((v) => v.classList.add('hidden'));
    const target = $(`#view-${viewName}`);
    if (target) target.classList.remove('hidden');

    $$('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.viewTarget === viewName);
    });

    window.scrollTo({ top: 0, behavior: 'instant' });
    if (viewName === 'portfolio' && window.DikshaMotion) {
      setTimeout(() => window.DikshaMotion.refresh(), 60);
    }
  }

  function setAuthTab(tabName) {
    $('#tab-login-btn')?.classList.toggle('active', tabName === 'login');
    $('#tab-signup-btn')?.classList.toggle('active', tabName === 'signup');
    $('#panel-login')?.classList.toggle('hidden', tabName !== 'login');
    $('#panel-signup')?.classList.toggle('hidden', tabName !== 'signup');
  }

  function updateTopbarAuth() {
    const navAuth = $('#nav-auth-btn');
    const navClient = $('#nav-client-btn');
    const navAdmin = $('#nav-admin-btn');
    const pill = $('#topbar-user-pill');
    const logoutBtn = $('#topbar-logout-btn');

    if (!state.user) {
      navAuth?.classList.remove('hidden');
      navClient?.classList.add('hidden');
      navAdmin?.classList.add('hidden');
      pill?.classList.add('hidden');
      logoutBtn?.classList.add('hidden');
      return;
    }

    navAuth?.classList.add('hidden');
    logoutBtn?.classList.remove('hidden');
    pill?.classList.remove('hidden');

    if (state.role === 'admin') {
      navAdmin?.classList.remove('hidden');
      navClient?.classList.add('hidden');
      pill.textContent = 'ADMIN · DIKSHA';
    } else {
      navClient?.classList.remove('hidden');
      navAdmin?.classList.add('hidden');
      pill.textContent = `CLIENT · ${(state.user.medical?.name || state.user.email).split(' ')[0].toUpperCase()}`;
    }
  }

  /* ==================== DAILY QUOTE ==================== */
  async function loadDailyQuote() {
    try {
      const q = await api('/api/quote');
      $('#daily-quote-date').textContent = q.date;
      $('#daily-quote-text').textContent = `“${q.text}”`;
      $('#daily-quote-author').textContent = `— ${q.author}`;
      const cdQuote = $('#cd-daily-quote');
      if (cdQuote) cdQuote.textContent = `“${q.text}”`;
    } catch {
      // Fallback already present in HTML
    }
  }

  /* ==================== WORKOUT CLIP CANVAS ANIMATOR ==================== */
  function stopClipAnimation() {
    if (state.clipAnimFrame) {
      cancelAnimationFrame(state.clipAnimFrame);
      state.clipAnimFrame = null;
    }
  }

  function parseYouTubeEmbed(url) {
    if (!url) return null;
    const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{6,})/);
    if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}?rel=0`;
    return null;
  }

  function renderWorkoutClip(exercise, sessionClipUrl) {
    stopClipAnimation();
    const canvas = $('#workout-clip-canvas');
    const iframe = $('#workout-clip-iframe');
    const video = $('#workout-clip-video');
    const activeName = $('#clip-active-name');
    const cueText = $('#clip-cue-text');

    if (!canvas || !exercise) return;
    activeName.textContent = `${exercise.name} (${exercise.sets})`;
    cueText.textContent = exercise.cue || 'Controlled tempo · Full range of motion.';

    const urlToUse = exercise.clipUrl || sessionClipUrl || '';
    const ytUrl = parseYouTubeEmbed(urlToUse);

    if (ytUrl) {
      canvas.classList.add('hidden');
      video.classList.add('hidden');
      iframe.classList.remove('hidden');
      iframe.src = ytUrl;
      return;
    }

    if (urlToUse && /\.(mp4|webm|mov)(\?|$)/i.test(urlToUse)) {
      canvas.classList.add('hidden');
      iframe.classList.add('hidden');
      video.classList.remove('hidden');
      video.src = urlToUse;
      video.play().catch(() => {});
      return;
    }

    // Built-in monochrome biomechanical clip animation
    iframe.classList.add('hidden');
    iframe.src = '';
    video.classList.add('hidden');
    canvas.classList.remove('hidden');

    const ctx = canvas.getContext('2d');
    const preset = exercise.clipPreset || 'squat-lunge';
    let t = 0;

    function drawAthleteFrame() {
      t += 0.045;
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#050505';
      ctx.fillRect(0, 0, w, h);

      // Floor & grid telemetry
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 40) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(40, h - 46);
      ctx.lineTo(w - 40, h - 46);
      ctx.stroke();

      const cycle = (Math.sin(t) + 1) / 2; // 0..1 smooth rep wave
      const cx = w * 0.5;
      const groundY = h - 46;

      ctx.strokeStyle = '#ffffff';
      ctx.fillStyle = '#ffffff';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;

      const limb = (x1, y1, x2, y2) => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };
      const joint = (x, y, r = 5) => {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      };

      if (preset === 'core-plank') {
        // Plank / Shoulder taps silhouette
        const hipBounce = Math.sin(t * 2) * 3;
        const footX = cx - 95;
        const hipX = cx;
        const shoulderX = cx + 92;
        const hipY = groundY - 58 + hipBounce;
        const shY = groundY - 64;
        limb(footX, groundY - 4, hipX, hipY);
        limb(hipX, hipY, shoulderX, shY);
        // Alternating tap arm
        const tapLift = cycle > 0.65 ? (cycle - 0.65) * 60 : 0;
        limb(shoulderX, shY, shoulderX - 4, groundY - tapLift);
        joint(shoulderX + 22, shY - 14, 13);
        joint(hipX, hipY, 5);
      } else if (preset === 'push-press') {
        // Overhead press / Push movement
        const pressY = 128 - cycle * 58;
        const hipY = groundY - 82;
        const shY = groundY - 144;
        limb(cx - 18, groundY, cx - 10, hipY);
        limb(cx + 18, groundY, cx + 10, hipY);
        limb(cx, hipY, cx, shY);
        limb(cx - 20, shY, cx - 28, pressY);
        limb(cx + 20, shY, cx + 28, pressY);
        // Barbell / dumbbells
        ctx.lineWidth = 4;
        limb(cx - 56, pressY, cx + 56, pressY);
        ctx.lineWidth = 5;
        joint(cx, shY - 22, 13);
      } else if (preset === 'hinge-row') {
        // Romanian Deadlift / Hip Hinge
        const lean = cycle * 44;
        const hipX = cx - lean * 0.45;
        const hipY = groundY - 82 + cycle * 12;
        const shX = cx + 18 + lean * 0.7;
        const shY = groundY - 145 + cycle * 48;
        limb(cx - 14, groundY, hipX, hipY);
        limb(cx + 14, groundY, hipX, hipY);
        limb(hipX, hipY, shX, shY);
        limb(shX, shY, shX + 4, shY + 54);
        joint(shX + 12, shY - 18, 13);
        // Weight plate
        ctx.fillRect(shX - 8, shY + 50, 24, 12);
      } else if (preset === 'hiit-burpee') {
        // Dynamic Burpee / Climber cycle
        const jump = cycle * 42;
        const crouch = (1 - cycle) * 44;
        const hipY = groundY - 85 + crouch - jump;
        const shY = hipY - 58;
        limb(cx - 22, groundY - jump, cx - 8, hipY);
        limb(cx + 22, groundY - jump, cx + 8, hipY);
        limb(cx, hipY, cx, shY);
        limb(cx - 16, shY, cx - 32, shY - 28 * cycle);
        limb(cx + 16, shY, cx + 32, shY - 28 * cycle);
        joint(cx, shY - 20, 13);
      } else {
        // Default: Goblet Squat / Lunge
        const drop = cycle * 52;
        const kneeFwd = cycle * 26;
        const ankleX = cx - 12;
        const kneeX = cx + kneeFwd;
        const kneeY = groundY - 46;
        const hipX = cx - cycle * 22;
        const hipY = groundY - 92 + drop;
        const shX = hipX + 12;
        const shY = hipY - 60;
        limb(ankleX, groundY, kneeX, kneeY);
        limb(kneeX, kneeY, hipX, hipY);
        limb(hipX, hipY, shX, shY);
        // Arms holding goblet weight
        limb(shX, shY, shX + 24, shY + 18);
        ctx.fillRect(shX + 20, shY + 12, 14, 16);
        joint(shX + 4, shY - 20, 13);
      }

      // HUD telemetry inside clip
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.fillText(`DIKSHA FORM LOOP · ${preset.toUpperCase()}`, 18, 26);
      const phaseLabel = cycle > 0.5 ? 'ECCENTRIC / LOWER' : 'DRIVE / CONTRACT';
      ctx.fillText(phaseLabel, w - 165, 26);

      state.clipAnimFrame = requestAnimationFrame(drawAthleteFrame);
    }

    drawAthleteFrame();
  }

  /* ==================== CLIENT DASHBOARD ==================== */
  function getTodaySessionInfo(client) {
    const todayDay = WEEKDAYS[new Date().getDay()];
    const schedule = client.weeklySchedule || [];
    const todayMatch = schedule.find((s) => s.day === todayDay);
    if (todayMatch) {
      return { isSessionToday: true, session: todayMatch, todayDay };
    }
    return {
      isSessionToday: false,
      session: schedule[0] || {
        day: todayDay,
        focus: 'Active Recovery & Mobility Flow',
        time: client.goals?.preferredTime || '07:00 AM',
        durationMin: 25,
        notes: 'Rest day between your 4 weekly training sessions. Complete 20 min light walk + mobility clip.',
        exercises: [
          { id: 'rec-1', name: 'Thoracic & Hip Mobility', sets: '3 × 60 sec', clipPreset: 'core-plank', cue: 'Breathe slowly through every stretch.' },
        ],
      },
      todayDay,
    };
  }

  function buildReminderText(client) {
    const { isSessionToday, session, todayDay } = getTodaySessionInfo(client);
    const name = client.medical?.name || 'Athlete';
    const exList = (session.exercises || []).map((e) => `• ${e.name} (${e.sets})`).join('\n');
    if (isSessionToday) {
      return `DIKSHA STUDIO REMINDER (${todayDay})\nHi ${name}! Today IS your scheduled training session at ${session.time}.\nFocus: ${session.focus} (${session.durationMin} min)\nWorkout Plan:\n${exList}\nOpen your dashboard to watch today’s guided workout clips and keep your 4/week streak!`;
    }
    return `DIKSHA STUDIO UPDATE (${todayDay})\nHi ${name}! Today is active recovery. Your next coached session is ${session.day} at ${session.time} (${session.focus}).`;
  }

  function triggerClientReminder(client, askBrowserPermission = false) {
    const msg = buildReminderText(client);
    showToast('SESSION REMINDER', msg.replace(/\n/g, ' · '), 7000);

    if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        new Notification('Diksha Studio — Today’s Session Reminder', { body: msg });
      } else if (askBrowserPermission) {
        Notification.requestPermission().then((perm) => {
          if (perm === 'granted') {
            new Notification('Diksha Studio Alerts Active', { body: msg });
            showToast('ALERTS ENABLED', 'Browser session reminders are now active.');
          } else {
            showToast('BROWSER ALERTS', 'Permission dismissed — in-app & .ICS calendar reminders remain active.');
          }
        });
      }
    }
  }

  function downloadWeeklyIcs(client) {
    const dayToIcs = { Sun: 'SU', Mon: 'MO', Tue: 'TU', Wed: 'WE', Thu: 'TH', Fri: 'FR', Sat: 'SA' };
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Diksha Fitness Studio//Weekly Sessions//EN',
    ];
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');

    (client.weeklySchedule || []).forEach((s, idx) => {
      const byDay = dayToIcs[s.day] || 'MO';
      lines.push(
        'BEGIN:VEVENT',
        `UID:diksha-${client.id}-${idx}@dikshafit.com`,
        `DTSTAMP:${y}${m}${d}T060000Z`,
        `DTSTART:${y}${m}${d}T070000`,
        'DURATION:PT50M',
        `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`,
        `SUMMARY:Diksha Gym Session — ${s.focus} (${s.time})`,
        `DESCRIPTION:Time: ${s.time}. Exercises: ${(s.exercises || []).map((e) => e.name).join(', ')}. Watch workout clips in your Diksha portal.`,
        'BEGIN:VALARM',
        'TRIGGER:-PT30M',
        'ACTION:DISPLAY',
        `DESCRIPTION:Session in 30 min: ${s.focus}`,
        'END:VALARM',
        'END:VEVENT'
      );
    });
    lines.push('END:VCALENDAR');

    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Diksha_4Weekly_Sessions_${(client.medical?.name || 'Client').replace(/\s+/g, '_')}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('CALENDAR DOWNLOADED', 'Import the .ics file to get automatic weekly 30-min reminders.');
  }

  function renderWeightChart(canvasId, client, prevChart) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return prevChart;
    if (prevChart) prevChart.destroy();

    const logs = client.weightLog || [];
    const labels = logs.map((l) => l.date);
    const weights = logs.map((l) => Number(l.weight));
    const targetLine = logs.map(() => Number(client.goals?.targetWeight || 65));

    return new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Logged Weight (kg)',
            data: weights,
            borderColor: '#09090b',
            backgroundColor: 'rgba(9, 9, 11, 0.08)',
            borderWidth: 2.5,
            pointBackgroundColor: '#09090b',
            pointRadius: 4,
            fill: true,
            tension: 0.25,
          },
          {
            label: `Target (${client.goals?.targetWeight || '--'} kg)`,
            data: targetLine,
            borderColor: '#71717a',
            borderDash: [6, 6],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#09090b', font: { family: 'JetBrains Mono', size: 11 } } },
        },
        scales: {
          x: { ticks: { color: '#52525b', font: { family: 'JetBrains Mono', size: 10 } }, grid: { color: '#ececef' } },
          y: { ticks: { color: '#52525b', font: { family: 'JetBrains Mono', size: 11 } }, grid: { color: '#ececef' } },
        },
      },
    });
  }

  function renderClientDashboard() {
    const client = state.user;
    if (!client || state.role !== 'client') return;

    const m = client.medical || {};
    const g = client.goals || {};
    const gam = client.gamification || {};
    const startW = Number(g.startingWeight || 70);
    const currW = Number(g.currentWeight || startW);
    const targetW = Number(g.targetWeight || 65);
    const lost = Number((startW - currW).toFixed(1));
    const totalToLose = Math.max(0.1, startW - targetW);
    const pct = startW > targetW ? Math.min(100, Math.max(0, Math.round(((startW - currW) / totalToLose) * 100))) : 0;
    const level = Math.max(1, Math.floor((gam.xp || 0) / 250) + 1);

    $('#cd-date-badge').textContent = `${WEEKDAYS[new Date().getDay()].toUpperCase()} · ${new Date().toISOString().slice(0, 10)}`;
    $('#cd-welcome').textContent = `Welcome back, ${m.name || client.email}`;
    $('#cd-goal-summary').textContent = `Goal: ${g.primaryGoal} · ${g.weeklySessionsTarget || 4} sessions/week · Coach Notes: ${client.trainerNotes || 'Stay consistent.'}`;

    $('#cd-weight-kpi').textContent = `${startW} → ${currW} kg`;
    $('#cd-weight-lost').textContent = `${lost >= 0 ? lost : 0} kg lost · Target ${targetW} kg`;
    $('#cd-streak-kpi').textContent = `${gam.streakDays || 0} Days`;
    $('#cd-xp-kpi').textContent = `Level ${level} · ${gam.xp || 0} XP`;
    $('#cd-weekly-kpi').textContent = `${gam.weeklySessionsCompleted || 0} / ${g.weeklySessionsTarget || 4}`;
    $('#cd-next-time').textContent = `Reminder: ${g.preferredTime || '07:00 AM'}`;

    $('#cd-goal-pct').textContent = `${pct}%`;
    $('#cd-goal-fill').style.width = `${pct}%`;
    $('#cd-start-lbl').textContent = `Start: ${startW} kg`;
    $('#cd-curr-lbl').textContent = `Current: ${currW} kg`;
    $('#cd-target-lbl').textContent = `Target: ${targetW} kg`;

    // Neutral medical clearance note (per health-data-privacy.md Rule 6)
    const clrBanner = $('#cd-clearance-notice');
    if (clrBanner) clrBanner.classList.toggle('hidden', !client.needsClearance);

    // Today's session & workout clips
    const { isSessionToday, session, todayDay } = getTodaySessionInfo(client);
    $('#cd-today-status-pill').textContent = isSessionToday
      ? `TODAY (${todayDay.toUpperCase()}) IS A SESSION DAY`
      : `REST DAY · NEXT SESSION: ${session.day.toUpperCase()}`;
    $('#cd-today-focus').textContent = session.focus;
    $('#cd-today-notes').textContent = session.notes || 'Follow today’s movement clips cleanly.';
    $('#cd-today-time').textContent = session.time || g.preferredTime || '07:00 AM';
    $('#cd-today-duration').textContent = `${session.durationMin || 45} MIN`;

    const exercises = session.exercises || [];
    state.activeExerciseIdx = 0;
    const exBtns = $('#cd-exercise-buttons');
    exBtns.innerHTML = '';
    exercises.forEach((ex, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `clip-ex-btn ${idx === 0 ? 'active' : ''}`;
      b.textContent = `${idx + 1}. ${ex.name}`;
      b.addEventListener('click', () => {
        state.activeExerciseIdx = idx;
        $$('.clip-ex-btn', exBtns).forEach((el, j) => el.classList.toggle('active', j === idx));
        renderWorkoutClip(ex, session.clipUrl);
      });
      exBtns.appendChild(b);
    });
    if (exercises[0]) renderWorkoutClip(exercises[0], session.clipUrl);

    // Weekly 4-session pills
    const strip = $('#cd-weekly-strip');
    strip.innerHTML = (client.weeklySchedule || [])
      .map((s) => `
        <div class="week-day-pill ${s.day === todayDay ? 'today' : ''}">
          <strong>${escapeHtml(s.day)} · ${escapeHtml(s.time)}</strong>
          <span>${escapeHtml(s.focus.slice(0, 26))}...</span>
        </div>
      `)
      .join('');

    // Checklist
    const checklist = client.dailyChecklist || [];
    const doneCount = checklist.filter((c) => c.done).length;
    const chkPct = checklist.length ? Math.round((doneCount / checklist.length) * 100) : 0;
    $('#cd-checklist-pct').textContent = `${chkPct}%`;
    $('#cd-checklist-fill').style.width = `${chkPct}%`;
    const listEl = $('#cd-checklist-list');
    listEl.innerHTML = '';
    checklist.forEach((item) => {
      const li = document.createElement('li');
      li.className = `checklist-row ${item.done ? 'done' : ''}`;
      li.innerHTML = `
        <div class="checklist-left">
          <span class="chk-box">${item.done ? '✓' : ''}</span>
          <div>
            <div>${escapeHtml(item.label)}</div>
            <span class="chk-cat">${escapeHtml(item.category)} · +${item.xp} XP</span>
          </div>
        </div>
        <span class="mono-label">${item.done ? 'DONE' : 'TAP'}</span>
      `;
      li.addEventListener('click', async () => {
        try {
          const res = await api(`/api/clients/${client.id}/checklist/toggle`, {
            method: 'POST',
            body: JSON.stringify({ itemId: item.id }),
          });
          state.user = res.client;
          renderClientDashboard();
        } catch (err) {
          showToast('ERROR', err.message);
        }
      });
      listEl.appendChild(li);
    });

    // Badges
    const badges = client.badges || [];
    const unlockedCount = badges.filter((b) => b.unlocked).length;
    $('#cd-badges-count').textContent = `${unlockedCount} / ${badges.length} UNLOCKED`;
    $('#cd-badges-grid').innerHTML = badges
      .map(
        (b) => `
        <div class="badge-tile ${b.unlocked ? 'unlocked' : ''}">
          <strong>${b.unlocked ? '◆ ' : '◇ '}${escapeHtml(b.title)}</strong>
          <span>${escapeHtml(b.desc)}</span>
          <small>${escapeHtml(b.threshold)}</small>
        </div>
      `
      )
      .join('');

    // Medical Summary
    $('#cd-medical-summary').innerHTML = [
      ['Name', m.name],
      ['Age / DOB', `${m.age || '--'} yrs (${m.dob || '--'})`],
      ['Height / Weight', `${m.height || '--'} / ${currW} kg`],
      ['Emergency Contact', `${m.emergencyContact || '--'} (${m.relationship || '--'})`],
      ['Physician', m.physician || 'Not listed'],
      ['Medical Alerts', (client.medicalFlags && client.medicalFlags.length) ? client.medicalFlags.join(', ') : 'Cleared (No Flags)'],
    ]
      .map(([k, v]) => `<div class="med-kv"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v || '--')}</strong></div>`)
      .join('');

    // Weight Chart
    state.weightChartClient = renderWeightChart('cd-weight-chart', client, state.weightChartClient);
  }

  /* ==================== ADMIN DASHBOARD ==================== */
  function renderAdminDashboard() {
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
    filtered.forEach((c) => {
      const tr = document.createElement('tr');
      if (c.id === state.selectedAdminClientId) tr.classList.add('selected-row');
      const g = c.goals || {};
      const flags = c.medicalFlags || [];
      tr.innerHTML = `
        <td>
          <strong>${escapeHtml(c.medical?.name || 'Unnamed')}</strong><br />
          <span class="mono-label dark">${escapeHtml(c.email)}</span>
        </td>
        <td>${escapeHtml(g.primaryGoal || '--')}</td>
        <td><strong>${g.startingWeight} → ${g.currentWeight} kg</strong><br /><span class="mono-label dark">Target ${g.targetWeight} kg</span></td>
        <td>${c.gamification?.weeklySessionsCompleted || 0} / ${g.weeklySessionsTarget || 4} (${escapeHtml(g.preferredTime || '07:00 AM')})</td>
        <td>
          ${c.needsClearance ? '<span class="flag-pill">NEEDS CLEARANCE</span> ' : ''}
          ${flags.length ? `<span class="flag-pill clear">${flags.length} FLAG(S)</span>` : '<span class="flag-pill clear">CLEAR</span>'}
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
      $('.excel-btn', tr).addEventListener('click', async () => {
        await adminExportClientExcel(c.id);
      });
      tbody.appendChild(tr);
    });

    const selected = clients.find((c) => c.id === state.selectedAdminClientId) || clients[0];
    if (selected) renderAdminInspector(selected);
  }

  async function adminExportClientExcel(clientId) {
    try {
      const data = await api(`/api/admin/clients/${encodeURIComponent(clientId)}/excel`);
      const fname = window.DikshaExcel.exportClientToExcel(data.client);
      showToast('EXCEL EXPORTED', `Downloaded individual workbook: ${fname}`);
    } catch (err) {
      showToast('EXPORT BLOCKED', err.message);
    }
  }

  function renderAdminInspector(client) {
    const m = client.medical || {};
    const g = client.goals || {};
    $('#ad-sel-name').textContent = m.name || client.email;
    $('#ad-sel-meta').textContent = `${client.email} · Tel: ${m.telephone || '--'} · Joined: ${client.joinedAt || '--'}`;
    $('#ad-trainer-notes').value = client.trainerNotes || '';

    state.weightChartAdmin = renderWeightChart('ad-client-chart', client, state.weightChartAdmin);

    const lost = Math.max(0, Number((Number(g.startingWeight || 0) - Number(g.currentWeight || 0)).toFixed(1)));
    $('#ad-sel-stats').innerHTML = [
      ['Primary Goal', g.primaryGoal],
      ['Weight Progress', `${g.startingWeight} → ${g.currentWeight} kg (${lost} kg lost)`],
      ['Target Weight', `${g.targetWeight} kg`],
      ['Weekly Schedule', `${g.weeklySessionsTarget || 4} sessions @ ${g.preferredTime || '07:00 AM'}`],
      ['Gamification', `${client.gamification?.xp || 0} XP · ${client.gamification?.streakDays || 0} day streak`],
      ['Checklist Today', `${(client.dailyChecklist || []).filter((x) => x.done).length} / ${(client.dailyChecklist || []).length} done`],
    ]
      .map(([k, v]) => `<div class="med-kv"><span>${escapeHtml(k)}</span><strong>${escapeHtml(String(v || '--'))}</strong></div>`)
      .join('');

    // Full Medical Form display
    const flags = client.medicalFlags || [];
    $('#ad-medical-alerts-banner').textContent = flags.length
      ? `MEDICAL ALERTS FLAGGED FOR DIKSHA’S ATTENTION: ${flags.join(' · ')}`
      : 'MEDICAL STATUS: ALL SCREENING CHECKS CLEAR — NO CLINICAL CONTRAINDICATIONS REPORTED.';

    const medEntries = [
      ['Name', m.name],
      ['Form Date', m.date],
      ['Telephone', m.telephone],
      ['Date of Birth', m.dob],
      ['Age', m.age],
      ['Height', m.height],
      ['Weight', m.weight],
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

    // Schedule Editor (4 sessions)
    const schedGrid = $('#ad-schedule-editor');
    schedGrid.innerHTML = '';
    (client.weeklySchedule || []).forEach((s, idx) => {
      const card = document.createElement('div');
      card.className = 'sched-edit-card';
      card.innerHTML = `
        <span class="mono-kicker dark">SESSION ${idx + 1}</span>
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
          <label>Today’s Workout Focus</label>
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
  }

  /* ==================== AUTH & FORM BINDINGS ==================== */
  async function loginWith(email, password) {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    state.token = res.token;
    state.role = res.role;
    state.user = res.user;
    localStorage.setItem(TOKEN_KEY, state.token);
    updateTopbarAuth();

    if (res.role === 'admin') {
      const list = await api('/api/admin/clients');
      state.adminClients = list.clients || [];
      setView('admin');
      renderAdminDashboard();
      showToast('WELCOME DIKSHA', 'Loaded all client profiles & individual Excel exporters.');
    } else {
      setView('client');
      renderClientDashboard();
      triggerClientReminder(state.user, false);
    }
  }

  async function restoreSession() {
    if (!state.token) {
      updateTopbarAuth();
      return;
    }
    try {
      const me = await api('/api/me');
      state.role = me.role;
      state.user = me.user;
      updateTopbarAuth();
      if (me.role === 'admin') {
        const list = await api('/api/admin/clients');
        state.adminClients = list.clients || [];
        renderAdminDashboard();
      } else {
        renderClientDashboard();
      }
    } catch {
      state.token = '';
      localStorage.removeItem(TOKEN_KEY);
      updateTopbarAuth();
    }
  }

  function wireEvents() {
    // Navigation & View buttons
    document.addEventListener('click', (e) => {
      const target = e.target.closest('[data-view-target]');
      if (target) {
        const viewName = target.dataset.viewTarget;
        if (target.dataset.authTab) setAuthTab(target.dataset.authTab);
        setView(viewName);
        if (viewName === 'client') renderClientDashboard();
        if (viewName === 'admin') renderAdminDashboard();
      }
      const tabBtn = e.target.closest('[data-auth-tab]');
      if (tabBtn && !tabBtn.dataset.viewTarget) {
        setAuthTab(tabBtn.dataset.authTab);
      }
      const insBtn = e.target.closest('[data-inspector-tab]');
      if (insBtn) {
        const pane = insBtn.dataset.inspectorTab;
        $$('[data-inspector-tab]').forEach((b) => b.classList.toggle('active', b === insBtn));
        $$('.inspector-pane').forEach((p) => p.classList.add('hidden'));
        $(`#ins-pane-${pane}`)?.classList.remove('hidden');
      }
    });

    // Demo Modal
    const openDemo = () => $('#demo-modal')?.classList.remove('hidden');
    const closeDemo = () => $('#demo-modal')?.classList.add('hidden');
    $('#topbar-demo-btn')?.addEventListener('click', openDemo);
    $('#hero-demo-trigger')?.addEventListener('click', openDemo);
    $('#footer-demo-trigger')?.addEventListener('click', openDemo);
    $('#close-demo-modal')?.addEventListener('click', closeDemo);
    $('#demo-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'demo-modal') closeDemo();
    });

    $('#demo-login-client')?.addEventListener('click', async () => {
      closeDemo();
      await loginWith('ananya@dikshafit.com', 'client123');
    });
    $('#demo-login-admin')?.addEventListener('click', async () => {
      closeDemo();
      await loginWith('diksha@dikshafit.com', 'diksha123');
    });
    $('#demo-go-signup')?.addEventListener('click', () => {
      closeDemo();
      setAuthTab('signup');
      setView('auth');
    });

    // Quick Cred buttons on login page
    $$('.cred-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        $('#login-email').value = btn.dataset.email;
        $('#login-password').value = btn.dataset.pass;
        await loginWith(btn.dataset.email, btn.dataset.pass);
      });
    });

    // Login Form
    $('#login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await loginWith($('#login-email').value, $('#login-password').value);
      } catch (err) {
        showToast('SIGN IN FAILED', err.message);
      }
    });

    // Logout
    $('#topbar-logout-btn')?.addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      state.token = '';
      state.role = null;
      state.user = null;
      localStorage.removeItem(TOKEN_KEY);
      stopClipAnimation();
      updateTopbarAuth();
      setView('portfolio');
      showToast('SIGNED OUT', 'Your session has ended safely.');
    });

    // Copy daily quote
    $('#copy-quote-btn')?.addEventListener('click', async () => {
      const text = `${$('#daily-quote-text').textContent} ${$('#daily-quote-author').textContent}`;
      await navigator.clipboard?.writeText(text).catch(() => {});
      showToast('QUOTE COPIED', 'Today’s motivational quote copied to clipboard.');
    });

    // Signup Medical Form helpers
    const medDate = $('#med-date');
    if (medDate) medDate.value = new Date().toISOString().slice(0, 10);

    $('#med-dob')?.addEventListener('change', (e) => {
      const dob = new Date(e.target.value);
      if (!Number.isNaN(dob.getTime())) {
        const diff = Date.now() - dob.getTime();
        const age = Math.floor(diff / (365.25 * 24 * 60 * 60 * 1000));
        if (age > 0 && age < 120) $('#med-age').value = String(age);
      }
    });

    $('#su-start-weight')?.addEventListener('input', (e) => {
      if (e.target.value && !$('#med-weight').dataset.touched) {
        $('#med-weight').value = `${e.target.value} kg`;
      }
    });
    $('#med-weight')?.addEventListener('input', (e) => {
      e.target.dataset.touched = '1';
    });

    // Signup Submission
    $('#signup-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const get = (k) => String(fd.get(k) || '').trim();

      const payload = {
        email: get('email'),
        password: get('password'),
        consentAccepted: Boolean($('#su-consent-accepted')?.checked),
        consentPublic: Boolean($('#su-consent-public')?.checked),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
        goals: {
          primaryGoal: get('primaryGoal'),
          startingWeight: Number(get('startingWeight')),
          currentWeight: Number(get('startingWeight')),
          targetWeight: Number(get('targetWeight')),
          weeklySessionsTarget: Number(get('weeklySessionsTarget') || 4),
          preferredTime: get('preferredTime') || '07:00 AM',
          notes: get('notes'),
        },
        medical: {
          name: get('name'),
          date: get('date'),
          telephone: get('telephone'),
          dob: get('dob'),
          age: get('age'),
          height: get('height'),
          weight: get('weight'),
          emergencyContact: get('emergencyContact'),
          relationship: get('relationship'),
          address: get('address'),
          phone: get('phone'),
          physician: get('physician'),
          specialty: get('specialty'),
          physicianAddress: get('physicianAddress'),
          physicianPhone: get('physicianPhone'),
          underDoctorsCare: get('underDoctorsCare') || 'No',
          underDoctorsCareExplain: get('underDoctorsCareExplain'),
          lastPhysicalExam: get('lastPhysicalExam'),
          exerciseStressTest: get('exerciseStressTest') || 'No',
          stressTestResult: get('stressTestResult'),
          regularMedications: get('regularMedications') || 'No',
          regularMedicationsList: get('regularMedicationsList'),
          recentlyHospitalized: get('recentlyHospitalized') || 'No',
          recentlyHospitalizedExplain: get('recentlyHospitalizedExplain'),
          smoke: get('smoke') || 'No',
          pregnant: get('pregnant') || 'No',
          alcoholOver3PerWeek: get('alcoholOver3PerWeek') || 'No',
          highStressLevel: get('highStressLevel') || 'No',
          moderatelyActive: get('moderatelyActive') || 'No',
          highBloodPressure: get('highBloodPressure') || 'No',
          highCholesterol: get('highCholesterol') || 'No',
          diabetes: get('diabetes') || 'No',
          familyHistoryPrior55: get('familyHistoryPrior55') || 'No',
          familyHeartAttack: get('familyHeartAttack') || 'No',
          familyStroke: get('familyStroke') || 'No',
          familyHighBP: get('familyHighBP') || 'No',
        },
      };

      try {
        const res = await api('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        state.token = res.token;
        state.role = 'client';
        state.user = res.user;
        localStorage.setItem(TOKEN_KEY, state.token);
        updateTopbarAuth();
        setView('client');
        renderClientDashboard();
        showToast('PROFILE CREATED', 'Your medical intake & personal dashboard are live!');
      } catch (err) {
        showToast('SIGN UP ERROR', err.message);
      }
    });

    // Client Dashboard Actions
    $('#btn-test-reminder')?.addEventListener('click', () => {
      if (state.user) triggerClientReminder(state.user, false);
    });
    $('#btn-enable-notif')?.addEventListener('click', () => {
      if (state.user) triggerClientReminder(state.user, true);
    });
    $('#btn-download-ics')?.addEventListener('click', () => {
      if (state.user) downloadWeeklyIcs(state.user);
    });
    $('#btn-copy-wa-reminder')?.addEventListener('click', async () => {
      if (!state.user) return;
      const text = buildReminderText(state.user);
      await navigator.clipboard?.writeText(text).catch(() => {});
      showToast('WHATSAPP REMINDER COPIED', 'Ready to paste into WhatsApp.');
    });

    $('#btn-complete-today-session')?.addEventListener('click', async () => {
      if (!state.user) return;
      try {
        const res = await api(`/api/clients/${state.user.id}/sessions/complete`, { method: 'POST' });
        state.user = res.client;
        renderClientDashboard();
        showToast('SESSION LOGGED (+80 XP)', 'Great discipline! Weekly session count & streak updated.');
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#weight-log-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.user) return;
      try {
        const weight = Number($('#new-weight-input').value);
        const note = $('#new-weight-note').value;
        const res = await api(`/api/clients/${state.user.id}/weight`, {
          method: 'POST',
          body: JSON.stringify({ weight, note }),
        });
        state.user = res.client;
        $('#new-weight-input').value = '';
        $('#new-weight-note').value = '';
        renderClientDashboard();
        showToast('WEIGHT LOGGED (+35 XP)', `Updated current weight to ${weight} kg.`);
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#cd-download-my-data')?.addEventListener('click', async () => {
      if (!state.user) return;
      try {
        const data = await api(`/api/clients/${state.user.id}/export-json`);
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(state.user.medical?.name || 'Client').replace(/\s+/g, '_')}_Data_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('DATA DOWNLOADED', 'Your full personal & medical record JSON has been exported.');
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#cd-delete-my-account')?.addEventListener('click', async () => {
      if (!state.user) return;
      if (!window.confirm('Permanently delete your account and all health/progress records? This cannot be undone.')) return;
      try {
        await api(`/api/clients/${state.user.id}`, { method: 'DELETE' });
        state.token = '';
        state.role = null;
        state.user = null;
        localStorage.removeItem(TOKEN_KEY);
        stopClipAnimation();
        updateTopbarAuth();
        setView('portfolio');
        showToast('ACCOUNT DELETED', 'Your personal and health records have been permanently erased.');
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#lead-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/leads', {
          method: 'POST',
          body: JSON.stringify({
            name: $('#lead-name').value,
            phone: $('#lead-phone').value,
            goal: $('#lead-goal').value,
          }),
        });
        e.target.reset();
        showToast('CALLBACK REQUESTED', 'Diksha received your request and will reach out shortly.');
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    // Admin Dashboard Actions
    $('#ad-search-input')?.addEventListener('input', () => renderAdminDashboard());

    $('#ad-export-client-excel')?.addEventListener('click', async () => {
      if (state.selectedAdminClientId) {
        await adminExportClientExcel(state.selectedAdminClientId);
      }
    });

    $('#ad-save-notes-btn')?.addEventListener('click', async () => {
      const selected = state.adminClients.find((c) => c.id === state.selectedAdminClientId);
      if (!selected) return;
      try {
        const trainerNotes = $('#ad-trainer-notes').value;
        const res = await api(`/api/clients/${selected.id}`, {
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
      const cloned = JSON.parse(JSON.stringify(selected.weeklySchedule || []));
      $$('#ad-schedule-editor [data-idx]').forEach((el) => {
        const idx = Number(el.dataset.idx);
        const field = el.dataset.field;
        if (!cloned[idx]) return;
        cloned[idx][field] = field === 'durationMin' ? Number(el.value) : el.value;
      });
      try {
        const res = await api(`/api/clients/${selected.id}/plan`, {
          method: 'PUT',
          body: JSON.stringify({ weeklySchedule: cloned }),
        });
        const idx = state.adminClients.findIndex((c) => c.id === selected.id);
        if (idx >= 0) state.adminClients[idx] = res.client;
        renderAdminDashboard();
        showToast('SCHEDULE & CLIPS SAVED', `Updated 4-session schedule for ${selected.medical?.name}.`);
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#ad-preview-reminder-btn')?.addEventListener('click', () => {
      const selected = state.adminClients.find((c) => c.id === state.selectedAdminClientId);
      if (selected) triggerClientReminder(selected, false);
    });
  }

  window.addEventListener('DOMContentLoaded', async () => {
    wireEvents();
    await loadDailyQuote();
    await restoreSession();
  });
})();
