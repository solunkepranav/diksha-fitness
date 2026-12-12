(() => {
  'use strict';

  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const state = {
    csrfToken: '',
    role: null,
    user: null,
    adminClients: [],
    selectedAdminClientId: null,
    weightChartClient: null,
    weightChartAdmin: null,
    clipAnimFrame: null,
    activeExerciseIdx: 0,
    deferredInstallPrompt: null,
    trophyFilter: 'all',
    trophySort: 'default',
    selectedBadge: null,
    lastUnlockedBadge: null,
    lbBoard: 'week',
    lbLeague: 'all',
  };

  function badgeFramePaths(shape, radius) {
    const c = 32;
    if (shape === 'diamond') {
      return `<polygon points="${c},${c - radius} ${c + radius},${c} ${c},${c + radius} ${c - radius},${c}"/>`;
    }
    if (shape === 'hexagon') {
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 2;
        pts.push(`${(c + radius * Math.cos(a)).toFixed(1)},${(c + radius * Math.sin(a)).toFixed(1)}`);
      }
      return `<polygon points="${pts.join(' ')}"/>`;
    }
    if (shape === 'shield') {
      const top = c - radius * 0.88;
      const bot = c + radius;
      const w = radius * 0.85;
      return `<path d="M${c - w} ${top} L${c + w} ${top} L${c + w} ${c + radius * 0.08} Q${c + w * 0.72} ${c + radius * 0.78} ${c} ${bot} Q${c - w * 0.72} ${c + radius * 0.78} ${c - w} ${c + radius * 0.08} Z"/>`;
    }
    return `<circle cx="${c}" cy="${c}" r="${radius}"/>`;
  }

  function renderBadgeSvg(badge, invertedOnDark = false) {
    const shape = badge.frameShape || 'circle';
    const tier = Number(badge.tier || 1);
    const fg = invertedOnDark ? '#ffffff' : '#000000';
    const bg = invertedOnDark ? '#000000' : '#ffffff';

    if (!badge.earned) {
      const frame = badgeFramePaths(shape, 27);
      return `<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <g opacity="0.3" stroke="${fg}" stroke-width="1.5" stroke-dasharray="3 3" fill="none">${frame}</g>
        <g opacity="0.35" transform="translate(13,13) scale(0.58)" stroke="${fg}" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round">${badge.glyphInner || ''}</g>
        <g fill="${bg}" stroke="${fg}" stroke-width="1.5">
          <rect x="42" y="45" width="14" height="11" rx="1"/>
          <path d="M45 45v-3a4 4 0 0 1 8 0v3" fill="none"/>
        </g>
      </svg>`;
    }

    const solid = tier >= 3;
    const outer = badgeFramePaths(shape, 27);
    const innerRing = tier === 2 || tier === 4 ? badgeFramePaths(shape, 22) : '';
    const notches = tier === 4
      ? `<circle cx="32" cy="2" r="2" fill="${fg}"/><circle cx="32" cy="62" r="2" fill="${fg}"/><circle cx="2" cy="32" r="2" fill="${fg}"/><circle cx="62" cy="32" r="2" fill="${fg}"/>`
      : '';
    const glyphColor = solid ? bg : fg;

    return `<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
      <g stroke="${fg}" stroke-width="${tier === 4 ? 2 : 1.7}" fill="${solid ? fg : 'none'}">${outer}</g>
      ${innerRing ? `<g stroke="${solid ? bg : fg}" stroke-width="1.2" fill="none">${innerRing}</g>` : ''}
      ${notches}
      <g transform="translate(13,13) scale(0.58)" stroke="${glyphColor}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round">${badge.glyphInner || ''}</g>
    </svg>`;
  }

  function showBadgeUnlockModal(badge) {
    if (!badge) return;
    state.lastUnlockedBadge = badge;
    $('#bu-svg-wrap').innerHTML = renderBadgeSvg({ ...badge, earned: true }, true);
    $('#bu-name').textContent = badge.name;
    $('#bu-desc').textContent = badge.description || '';
    $('#badge-unlock-overlay')?.classList.remove('hidden');
  }

  function openBadgeDetail(badge) {
    state.selectedBadge = badge;
    const tierRoman = ['I', 'II', 'III', 'IV'][Math.max(0, (badge.tier || 1) - 1)] || 'I';
    $('#bd-category').textContent = `${badge.category} · TIER ${tierRoman}`;
    $('#bd-artwork').innerHTML = renderBadgeSvg(badge, false);
    $('#bd-name').textContent = badge.name;
    $('#bd-desc').textContent = badge.description;
    $('#bd-how-label').textContent = badge.earned && badge.earnedAt
      ? `EARNED ${badge.earnedAt.slice(0, 10)}`
      : 'HOW TO EARN';
    $('#bd-progress-text').textContent = `${badge.progressCurrent} / ${badge.progressTarget}`;
    $('#bd-progress-fill').style.width = `${badge.progressPct || 0}%`;
    $('#bd-share-btn').classList.toggle('hidden', !badge.earned);
    $('#badge-detail-modal')?.classList.remove('hidden');
  }

  function renderTrophyRoom() {
    const badges = state.user?.badges || [];
    const filter = state.trophyFilter;
    const sort = state.trophySort;

    let list = badges.filter((b) => {
      if (filter === 'earned') return b.earned;
      if (filter === 'locked') return !b.earned;
      if (filter === 'progress') return !b.earned && b.progressPct > 0;
      return true;
    });

    if (sort === 'tier') list = [...list].sort((a, b) => b.tier - a.tier);
    else if (sort === 'progress') list = [...list].sort((a, b) => b.progressPct - a.progressPct);
    else if (sort === 'recent') {
      list = [...list].sort((a, b) => String(b.earnedAt || '').localeCompare(String(a.earnedAt || '')));
    }

    const byCat = new Map();
    for (const b of list) {
      if (!byCat.has(b.category)) byCat.set(b.category, []);
      byCat.get(b.category).push(b);
    }

    const container = $('#tr-categories-container');
    container.innerHTML = '';
    if (!list.length) {
      container.innerHTML = '<p class="muted-text">No badges match this filter.</p>';
      return;
    }

    for (const [cat, items] of byCat.entries()) {
      const sec = document.createElement('section');
      sec.innerHTML = `<h4 class="trophy-cat-title">${escapeHtml(cat)} (${items.filter((i) => i.earned).length}/${items.length})</h4>`;
      const grid = document.createElement('div');
      grid.className = 'trophy-grid';
      items.forEach((b) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `trophy-card ${b.earned ? '' : 'locked'}`;
        card.innerHTML = `
          <div class="badge-svg-box">${renderBadgeSvg(b, false)}</div>
          <strong>${escapeHtml(b.name)}</strong>
          <span class="mono-label dark">${b.earned ? 'EARNED' : `${b.progressCurrent}/${b.progressTarget}`}</span>
        `;
        card.addEventListener('click', () => openBadgeDetail(b));
        grid.appendChild(card);
      });
      sec.appendChild(grid);
      container.appendChild(sec);
    }
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  async function registerPwaWorker() {
    if ('serviceWorker' in navigator) {
      try {
        await navigator.serviceWorker.register('/service-worker.js');
      } catch {
        // SW unsupported or blocked in local context
      }
    }
  }

  function $(sel, root = document) {
    return root.querySelector(sel);
  }
  function $$(sel, root = document) {
    return Array.from(root.querySelectorAll(sel));
  }

  function getCookie(name) {
    const prefix = `${name}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
    return '';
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

  function showLevelUpModal(levelUp) {
    if (!levelUp) return;
    $('#lu-level-num').textContent = `LEVEL ${levelUp.to}`;
    $('#lu-level-name').textContent = String(levelUp.levelName || '').toUpperCase();
    $('#level-up-overlay')?.classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function api(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const csrf = state.csrfToken || getCookie('diksha_csrf');
      if (csrf) headers['X-CSRF-Token'] = csrf;
    }
    const res = await fetch(url, { ...options, method, headers, credentials: 'same-origin' });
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

  function setClientTab(tabName) {
    const valid = ['today', 'progress', 'trophies', 'leaderboard', 'profile'];
    const tab = valid.includes(tabName) ? tabName : 'today';
    $$('.client-pane').forEach((p) => p.classList.add('hidden'));
    $(`#client-pane-${tab}`)?.classList.remove('hidden');
    $$('[data-client-tab]').forEach((b) => b.classList.toggle('active', b.dataset.clientTab === tab));
    if (tab === 'progress' && state.user) {
      setTimeout(() => {
        state.weightChartClient = renderWeightChart('cd-weight-chart', state.user, state.weightChartClient);
      }, 20);
    }
    if (tab === 'leaderboard' && state.user) {
      loadClientLeaderboardAndChallenges();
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
    const signInBtn = $('#topbar-signin-btn');

    if (!state.user) {
      navAuth?.classList.remove('hidden');
      signInBtn?.classList.remove('hidden');
      navClient?.classList.add('hidden');
      navAdmin?.classList.add('hidden');
      pill?.classList.add('hidden');
      logoutBtn?.classList.add('hidden');
      return;
    }

    navAuth?.classList.add('hidden');
    signInBtn?.classList.add('hidden');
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

  /* ==================== PUBLIC SHOWCASE & DAILY QUOTE ==================== */
  async function loadPublicShowcase() {
    try {
      const data = await api('/api/public/showcase');
      if (data.quote) {
        $('#daily-quote-date').textContent = data.quote.date;
        $('#daily-quote-text').textContent = `“${data.quote.text}”`;
        $('#daily-quote-author').textContent = `— ${data.quote.author}`;
        const cdQuote = $('#cd-daily-quote');
        if (cdQuote) cdQuote.textContent = `“${data.quote.text}”`;
      }

      const stories = data.transformations || [];
      const tag = $('#featured-sample-tag');
      const title = $('#featured-story-title');
      const quote = $('#featured-story-quote');
      const metrics = $('#featured-story-metrics');

      if (!stories.length) {
        if (tag) tag.textContent = 'CONSENTED STORIES';
        if (title) title.textContent = 'Private Client Records';
        if (quote) quote.textContent = 'Client transformations appear publicly only when a client explicitly consents to sharing.';
        if (metrics) metrics.innerHTML = '';
        return;
      }

      const first = stories[0];
      if (tag) tag.textContent = first.sample ? 'SAMPLE STORY' : `${first.durationMonths} MONTHS`;
      if (title) title.textContent = `${first.firstNameInitial} — ${first.startingWeight} kg to ${first.endingWeight} kg`;
      if (quote) quote.textContent = `“${first.quote}”`;
      if (metrics) {
        const delta = Number((first.startingWeight - first.endingWeight).toFixed(1));
        metrics.innerHTML = `
          <div class="mt-step"><span>Start</span><strong>${first.startingWeight} kg</strong></div>
          <div class="mt-step"><span>Duration</span><strong>${first.durationMonths} mo</strong></div>
          <div class="mt-step active"><span>Latest</span><strong>${first.endingWeight} kg</strong></div>
          <div class="mt-step"><span>Change</span><strong>${delta >= 0 ? `-${delta}` : `+${Math.abs(delta)}`} kg</strong></div>
        `;
      }
    } catch {
      // keep static fallback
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

      const cycle = (Math.sin(t) + 1) / 2;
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
        const hipBounce = Math.sin(t * 2) * 3;
        const footX = cx - 95;
        const hipX = cx;
        const shoulderX = cx + 92;
        const hipY = groundY - 58 + hipBounce;
        const shY = groundY - 64;
        limb(footX, groundY - 4, hipX, hipY);
        limb(hipX, hipY, shoulderX, shY);
        const tapLift = cycle > 0.65 ? (cycle - 0.65) * 60 : 0;
        limb(shoulderX, shY, shoulderX - 4, groundY - tapLift);
        joint(shoulderX + 22, shY - 14, 13);
        joint(hipX, hipY, 5);
      } else if (preset === 'push-press') {
        const pressY = 128 - cycle * 58;
        const hipY = groundY - 82;
        const shY = groundY - 144;
        limb(cx - 18, groundY, cx - 10, hipY);
        limb(cx + 18, groundY, cx + 10, hipY);
        limb(cx, hipY, cx, shY);
        limb(cx - 20, shY, cx - 28, pressY);
        limb(cx + 20, shY, cx + 28, pressY);
        ctx.lineWidth = 4;
        limb(cx - 56, pressY, cx + 56, pressY);
        ctx.lineWidth = 5;
        joint(cx, shY - 22, 13);
      } else if (preset === 'hinge-row') {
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
        ctx.fillRect(shX - 8, shY + 50, 24, 12);
      } else if (preset === 'hiit-burpee') {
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
        limb(shX, shY, shX + 24, shY + 18);
        ctx.fillRect(shX + 20, shY + 12, 14, 16);
        joint(shX + 4, shY - 20, 13);
      }

      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.fillText(`DIKSHA FORM LOOP · ${preset.toUpperCase()}`, 18, 26);
      const phaseLabel = cycle > 0.5 ? 'ECCENTRIC / LOWER' : 'DRIVE / CONTRACT';
      ctx.fillText(phaseLabel, w - 165, 26);

      state.clipAnimFrame = requestAnimationFrame(drawAthleteFrame);
    }

    drawAthleteFrame();
  }

  /* ==================== CLIENT DASHBOARD ==================== */
  function getClientTodayStr(client) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: client.timezone || 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function formatLocalTime(iso, tz) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: tz || 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return '07:00 AM';
    }
  }

  function getTodaySessionInfo(client) {
    const todayLocal = getClientTodayStr(client);
    const sessions = client.sessions || [];
    const todayMatch = sessions.find((s) => s.localDate === todayLocal && s.status !== 'cancelled' && s.status !== 'rescheduled');
    if (todayMatch) {
      return { isSessionToday: true, session: todayMatch, todayLocal };
    }
    const nextMatch = sessions.find((s) => s.localDate >= todayLocal && s.status === 'scheduled');
    if (nextMatch) {
      return { isSessionToday: false, session: nextMatch, todayLocal };
    }
    return {
      isSessionToday: false,
      session: {
        id: null,
        title: 'Active Recovery & Mobility Flow',
        localDate: todayLocal,
        startsAt: new Date().toISOString(),
        durationMin: 25,
        status: 'scheduled',
        clipPreset: 'core-plank',
        plan: {
          notes: 'Rest day between scheduled sessions.',
          exercises: [
            { id: 'rec-1', name: 'Thoracic & Hip Mobility', sets: '3 × 60 sec', clipPreset: 'core-plank', cue: 'Breathe slowly through every stretch.' },
          ],
        },
      },
      todayLocal,
    };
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
            borderColor: '#000000',
            backgroundColor: 'rgba(0, 0, 0, 0.08)',
            borderWidth: 2.5,
            pointBackgroundColor: '#000000',
            pointRadius: 4,
            fill: true,
            tension: 0.25,
          },
          {
            label: `Target (${client.goals?.targetWeight || '--'} kg)`,
            data: targetLine,
            borderColor: '#525252',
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
          legend: { labels: { color: '#000000', font: { family: 'JetBrains Mono', size: 12 } } },
        },
        scales: {
          x: { ticks: { color: '#525252', font: { family: 'JetBrains Mono', size: 12 } }, grid: { color: '#e5e5e5' } },
          y: { ticks: { color: '#525252', font: { family: 'JetBrains Mono', size: 12 } }, grid: { color: '#e5e5e5' } },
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

    $('#cd-date-badge').textContent = `${WEEKDAYS[new Date().getDay()].toUpperCase()} · ${getClientTodayStr(client)}`;
    $('#cd-welcome').textContent = `Welcome back, ${m.name || client.email}`;
    $('#cd-goal-summary').textContent = `Goal: ${g.primaryGoal} · ${g.weeklySessionsTarget || 4} sessions/week · Coach Notes: ${client.trainerNotes || 'Stay consistent.'}`;

    const hideW = Boolean(gam.hideWeightNumbers);
    $('#cd-weight-kpi').textContent = hideW ? `${pct}% Goal` : `${startW} → ${currW} kg`;
    $('#cd-weight-lost').textContent = hideW ? 'Weight hidden by preference' : `${lost >= 0 ? lost : 0} kg lost · Target ${targetW} kg`;
    $('#cd-streak-kpi').textContent = `${gam.streakDays || 0} Days`;
    $('#cd-xp-kpi').textContent = `Level ${gam.level || 1} · ${gam.levelName || 'Starter'} · ${gam.xp || 0} XP`;
    const xpBarFill = $('#cd-xp-bar-fill');
    if (xpBarFill) {
      const minXp = Number(gam.minXp || 0);
      const nextXp = gam.nextMinXp != null ? Number(gam.nextMinXp) : Math.max(minXp + 1, Number(gam.xp || 0));
      const xpPct = gam.nextMinXp != null
        ? Math.min(100, Math.max(0, Math.round(((Number(gam.xp || 0) - minXp) / Math.max(1, nextXp - minXp)) * 100)))
        : 100;
      xpBarFill.style.width = `${xpPct}%`;
    }
    $('#cd-weekly-kpi').textContent = `${gam.weeklySessionsCompleted || 0} / ${gam.weeklySessionsPlanned || g.weeklySessionsTarget || 4}`;
    $('#cd-next-time').textContent = gam.nextMinXp != null
      ? `${Math.max(0, gam.nextMinXp - (gam.xp || 0))} XP to Level ${(gam.level || 1) + 1}`
      : 'Top level reached';

    $('#cd-goal-pct').textContent = `${pct}%`;
    $('#cd-goal-fill').style.width = `${pct}%`;
    $('#cd-start-lbl').textContent = hideW ? 'Start: Hidden' : `Start: ${startW} kg`;
    $('#cd-curr-lbl').textContent = hideW ? `${pct}% Complete` : `Current: ${currW} kg`;
    $('#cd-target-lbl').textContent = hideW ? 'Target: Hidden' : `Target: ${targetW} kg`;

    const hideToggle = $('#cd-hide-weights-toggle');
    if (hideToggle) hideToggle.checked = hideW;

    const clrBanner = $('#cd-clearance-notice');
    if (clrBanner) clrBanner.classList.toggle('hidden', !client.needsClearance);

    const { isSessionToday, session, todayLocal } = getTodaySessionInfo(client);
    state.todaySessionId = session.id || null;
    const sessionTimeStr = formatLocalTime(session.startsAt, client.timezone);

    $('#cd-today-status-pill').textContent = isSessionToday
      ? `TODAY (${session.status.toUpperCase()})`
      : `NEXT SESSION · ${session.localDate}`;
    $('#cd-today-focus').textContent = session.title;
    $('#cd-today-notes').textContent = session.plan?.notes || 'Follow today’s movement clips cleanly.';
    $('#cd-today-time').textContent = sessionTimeStr;
    $('#cd-today-duration').textContent = `${session.durationMin || 45} MIN`;

    const exercises = session.plan?.exercises || [];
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
        renderWorkoutClip(ex, session.plan?.clipUrl || session.clipUrl);
      });
      exBtns.appendChild(b);
    });
    if (exercises[0]) renderWorkoutClip(exercises[0], session.plan?.clipUrl || session.clipUrl);

    // Upcoming 4 dated session chips with done (filled), today (thick outline), missed (hatched), upcoming (thin outline)
    const todaySessionsAndUpcoming = (client.sessions || [])
      .filter((s) => s.localDate >= todayLocal || s.status === 'missed')
      .slice(0, 4);
    const strip = $('#cd-weekly-strip');
    strip.innerHTML = todaySessionsAndUpcoming
      .map((s) => {
        const stateCls =
          s.status === 'completed'
            ? 'done'
            : s.status === 'missed'
              ? 'missed'
              : s.localDate === todayLocal
                ? 'today'
                : '';
        const dayLabel = new Date(`${s.localDate}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
        return `
        <div class="week-day-pill ${stateCls}">
          <strong>${escapeHtml(dayLabel)} · ${escapeHtml(formatLocalTime(s.startsAt, client.timezone))}</strong>
          <span>${escapeHtml(s.status === 'completed' ? 'DONE' : s.status === 'missed' ? 'MISSED' : s.title.slice(0, 18))}</span>
        </div>
      `;
      })
      .join('');

    // Quiet reminder summary row
    const rp = client.reminderPreferences || {};
    const channelLabel = rp.pushEnabled && rp.hasPushSubscription ? 'Push' : rp.emailEnabled ? 'Email' : 'Off';
    const remSummary = $('#cd-reminder-summary');
    if (remSummary) {
      remSummary.textContent = (rp.pushEnabled || rp.emailEnabled)
        ? `Reminders on · ${rp.morningTime || '07:00'} · ${channelLabel}`
        : 'Reminders paused';
    }

    // Calendar .ics link
    const calLink = $('#btn-add-to-calendar');
    if (calLink) calLink.href = `/api/clients/${encodeURIComponent(client.id)}/calendar.ics`;

    // Optional WhatsApp link in profile
    const waLink = $('#cd-wa-link');
    if (waLink) {
      if (client.trainerWhatsAppLink) {
        waLink.href = client.trainerWhatsAppLink;
        waLink.classList.remove('hidden');
      } else {
        waLink.classList.add('hidden');
      }
    }

    // PWA install banner shown after first completed session
    const pwaBanner = $('#cd-pwa-install-banner');
    if (pwaBanner) {
      const showPwa = Boolean(state.deferredInstallPrompt && (gam.totalSessionsCompleted || 0) >= 1);
      pwaBanner.classList.toggle('hidden', !showPwa);
    }

    // Daily checklist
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
          if (res.levelUp) showLevelUpModal(res.levelUp);
          else if (res.newlyUnlocked?.length) showBadgeUnlockModal(res.newlyUnlocked[0]);
        } catch (err) {
          showToast('ERROR', err.message);
        }
      });
      listEl.appendChild(li);
    });

    // Streak Heatmap + Rest Token status
    const restPill = $('#cd-rest-token-pill');
    if (restPill) {
      restPill.textContent = gam.restTokenUsedThisWeek ? 'Rest token used' : 'Rest token available';
    }
    const hmEl = $('#cd-streak-heatmap');
    if (hmEl) {
      hmEl.innerHTML = (gam.heatmapDays || [])
        .map((d) => `<div class="hm-cell ${escapeHtml(d.state)}" title="${escapeHtml(d.date)}: ${escapeHtml(d.state)}"></div>`)
        .join('');
    }

    // Recent unlocks strip + Trophy Room counter
    const allBadges = client.badges || [];
    const earnedBadges = allBadges
      .filter((b) => b.earned)
      .sort((a, b) => String(b.earnedAt || '').localeCompare(String(a.earnedAt || '')));
    const countEl = $('#cd-badges-count');
    if (countEl) countEl.textContent = `${earnedBadges.length}/${allBadges.length}`;

    const recentGrid = $('#cd-badges-grid');
    recentGrid.innerHTML = '';
    const previewBadges = earnedBadges.length ? earnedBadges.slice(0, 6) : allBadges.slice(0, 6);
    previewBadges.forEach((b) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = `trophy-card ${b.earned ? '' : 'locked'}`;
      tile.innerHTML = `
        <div class="badge-svg-box">${renderBadgeSvg(b, false)}</div>
        <strong>${escapeHtml(b.name)}</strong>
        <small class="mono-label dark">${b.earned ? 'EARNED' : `${b.progressCurrent}/${b.progressTarget}`}</small>
      `;
      tile.addEventListener('click', () => openBadgeDetail(b));
      recentGrid.appendChild(tile);
    });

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

    const measChart = renderWeightChart('cd-weight-chart', client, state.weightChartClient);
    state.weightChartClient = measChart;

    // Sync Leaderboard opt-in controls & load boards + challenges
    const lbOpt = $('#cd-lb-optin');
    const lbAlias = $('#cd-lb-alias');
    const leaguePill = $('#cd-league-pill');
    if (lbOpt) lbOpt.checked = Boolean(gam.leaderboardOptIn);
    if (lbAlias && !lbAlias.matches(':focus')) lbAlias.value = gam.displayAlias || '';
    if (leaguePill) leaguePill.textContent = `${gam.league || 'Starter'} League`;
    loadClientLeaderboardAndChallenges();
  }

  async function loadClientLeaderboardAndChallenges() {
    if (!state.user || state.role !== 'client') return;
    try {
      const lb = await api(
        `/api/clients/${encodeURIComponent(state.user.id)}/leaderboard?board=${encodeURIComponent(state.lbBoard)}&league=${encodeURIComponent(state.lbLeague)}`
      );
      const summary = $('#cd-lb-summary');
      if (summary && lb.viewerStatus) {
        const promo = lb.viewerStatus.leagueMoved ? ` · ${lb.viewerStatus.leagueMoved}` : '';
        summary.textContent = `${lb.viewerStatus.summaryLine}${promo}`;
      }
      const tbody = $('#cd-lb-tbody');
      if (tbody) {
        tbody.innerHTML = (lb.top10 || []).length
          ? lb.top10
              .map((row) => {
                const deltaStr = row.rankDelta > 0 ? `▲${row.rankDelta}` : row.rankDelta < 0 ? `▼${Math.abs(row.rankDelta)}` : '—';
                return `
                  <tr class="${row.isMe ? 'selected-row' : ''}">
                    <td><span class="podium-crest ${row.rank <= 3 ? 'top' : ''}">${row.rank}</span></td>
                    <td><strong>[${escapeHtml(row.monogram)}] ${escapeHtml(row.alias)}</strong>${row.isMe ? ' (You)' : ''}</td>
                    <td>${escapeHtml(row.league)}</td>
                    <td><strong>${escapeHtml(String(row.score))}</strong></td>
                    <td>${escapeHtml(deltaStr)}</td>
                  </tr>
                `;
              })
              .join('')
          : '<tr><td colspan="5">No opted-in members on this board yet.</td></tr>';
      }
    } catch {
      // keep silent
    }

    try {
      const chData = await api(`/api/clients/${encodeURIComponent(state.user.id)}/challenges`);
      const box = $('#cd-challenges-list');
      if (!box) return;
      box.innerHTML = '';
      (chData.challenges || []).forEach((ch) => {
        const card = document.createElement('div');
        card.className = 'challenge-card';
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>${escapeHtml(ch.title)}</strong>
            <span class="mono-label dark">${ch.isTeam ? 'SQUAD' : 'SOLO'} · ${ch.progress}/${ch.targetValue}</span>
          </div>
          <p class="muted-text" style="margin:0;">${escapeHtml(ch.description)}</p>
          <div class="mono-progress-bar"><div class="mono-progress-fill" style="width:${ch.pct}%"></div></div>
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="mono-label dark">${ch.joined ? (ch.teamName ? `Squad: ${escapeHtml(ch.teamName)}` : 'Joined') : `${ch.totalParticipants} joined`}</span>
            ${ch.joined ? '' : `<button type="button" class="btn-solid-sm join-chg-btn">${ch.isTeam ? 'Join Squad' : 'Join'}</button>`}
          </div>
        `;
        const joinBtn = $('.join-chg-btn', card);
        if (joinBtn) {
          joinBtn.addEventListener('click', async () => {
            const teamName = ch.isTeam ? window.prompt('Enter your squad name (3–5 athletes):', 'Squad Alpha') : null;
            if (ch.isTeam && !teamName) return;
            await api(`/api/clients/${state.user.id}/challenges/${encodeURIComponent(ch.id)}/join`, {
              method: 'POST',
              body: JSON.stringify({ teamName }),
            });
            loadClientLeaderboardAndChallenges();
            showToast('CHALLENGE JOINED', `You are in: ${ch.title}`);
          });
        }
        box.appendChild(card);
      });
    } catch {
      // keep silent
    }
  }

  /* ==================== ADMIN DASHBOARD ==================== */
  async function downloadBinaryEndpoint(url, fallbackFilename, triggerBtn) {
    const prevText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = 'Exporting...';
    }
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Export failed (${res.status})`);
      }
      const disp = res.headers.get('content-disposition') || '';
      const fnMatch = disp.match(/filename="([^"]+)"/);
      const filename = fnMatch ? fnMatch[1] : fallbackFilename;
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
      showToast('EXPORT BLOCKED', err.message);
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = prevText;
      }
    }
  }

  async function adminExportClientExcel(clientId, btn = null) {
    await downloadBinaryEndpoint(
      `/api/admin/export/client/${encodeURIComponent(clientId)}`,
      'Client_Export.xlsx',
      btn
    );
  }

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
      const safety = c.safetyFlags || [];
      tr.innerHTML = `
        <td><input type="checkbox" class="ad-row-check" value="${escapeHtml(c.id)}" aria-label="Select ${escapeHtml(c.medical?.name || c.email)}" /></td>
        <td>
          <strong>${escapeHtml(c.medical?.name || 'Unnamed')}</strong><br />
          <span class="mono-label dark">${escapeHtml(c.email)}</span>
        </td>
        <td>${escapeHtml(g.primaryGoal || '--')}</td>
        <td><strong>${g.startingWeight} → ${g.currentWeight} kg</strong><br /><span class="mono-label dark">Target ${g.targetWeight} kg</span></td>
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
    });

    const selected = clients.find((c) => c.id === state.selectedAdminClientId) || clients[0];
    if (selected) renderAdminInspector(selected);
    loadAdminVerificationQueue();
    loadAdminLeaderboard();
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

  /* ==================== AUTH & FORM BINDINGS ==================== */
  async function loginWith(email, password) {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    state.csrfToken = res.csrfToken || getCookie('diksha_csrf');
    state.role = res.role;
    state.user = res.user;
    updateTopbarAuth();

    if (res.role === 'admin') {
      const list = await api('/api/admin/clients');
      state.adminClients = list.clients || [];
      setView('admin');
      renderAdminDashboard();
      showToast('WELCOME DIKSHA', 'Loaded client roster & audit-logged admin session.');
    } else {
      setView('client');
      renderClientDashboard();
    }
  }

  async function restoreSession() {
    try {
      const me = await api('/api/me');
      state.csrfToken = me.csrfToken || getCookie('diksha_csrf');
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
      state.user = null;
      state.role = null;
      updateTopbarAuth();
    }
  }

  function wireEvents() {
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
      const cTabBtn = e.target.closest('[data-client-tab]');
      if (cTabBtn) {
        setClientTab(cTabBtn.dataset.clientTab);
      }
      const insBtn = e.target.closest('[data-inspector-tab]');
      if (insBtn) {
        const pane = insBtn.dataset.inspectorTab;
        $$('[data-inspector-tab]').forEach((b) => b.classList.toggle('active', b === insBtn));
        $$('.inspector-pane').forEach((p) => p.classList.add('hidden'));
        $(`#ins-pane-${pane}`)?.classList.remove('hidden');
      }
    });

    $('#login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await loginWith($('#login-email').value, $('#login-password').value);
      } catch (err) {
        showToast('SIGN IN FAILED', err.message);
      }
    });

    $('#topbar-user-pill')?.addEventListener('click', () => {
      if (!state.user) return;
      setView(state.role === 'admin' ? 'admin' : 'client');
    });

    $('#topbar-logout-btn')?.addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      state.csrfToken = '';
      state.role = null;
      state.user = null;
      stopClipAnimation();
      updateTopbarAuth();
      setView('portfolio');
      showToast('SIGNED OUT', 'Your session has ended safely.');
    });

    $('#copy-quote-btn')?.addEventListener('click', async () => {
      const text = `${$('#daily-quote-text').textContent} ${$('#daily-quote-author').textContent}`;
      await navigator.clipboard?.writeText(text).catch(() => {});
      showToast('QUOTE COPIED', 'Today’s motivational quote copied to clipboard.');
    });

    const medDate = $('#med-date');
    if (medDate) medDate.value = new Date().toISOString().slice(0, 10);

    $('#med-dob')?.addEventListener('change', (e) => {
      const dob = new Date(e.target.value);
      if (!Number.isNaN(dob.getTime())) {
        const age = Math.floor((Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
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
        state.csrfToken = res.csrfToken || getCookie('diksha_csrf');
        state.role = 'client';
        state.user = res.user;
        updateTopbarAuth();
        setView('client');
        renderClientDashboard();
        showToast('PROFILE CREATED', 'Your encrypted medical intake & dashboard are live.');
      } catch (err) {
        showToast('SIGN UP ERROR', err.message);
      }
    });

    $('#cd-lb-optin')?.addEventListener('change', async (e) => {
      if (!state.user) return;
      try {
        const res = await api(`/api/clients/${state.user.id}`, {
          method: 'PUT',
          body: JSON.stringify({ leaderboardOptIn: Boolean(e.target.checked) }),
        });
        state.user = res.client;
        renderClientDashboard();
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#cd-lb-save-alias')?.addEventListener('click', async () => {
      if (!state.user) return;
      try {
        const displayAlias = $('#cd-lb-alias')?.value || null;
        const res = await api(`/api/clients/${state.user.id}`, {
          method: 'PUT',
          body: JSON.stringify({ displayAlias }),
        });
        state.user = res.client;
        renderClientDashboard();
        showToast('ALIAS SAVED', 'Your monochrome leaderboard alias is updated.');
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#cd-lb-leave')?.addEventListener('click', async () => {
      if (!state.user) return;
      try {
        const res = await api(`/api/clients/${state.user.id}/leaderboard/leave`, { method: 'POST' });
        state.user = res.client;
        renderClientDashboard();
        showToast('LEFT LEADERBOARD', 'Removed from all leaderboard snapshots.');
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $$('#cd-lb-boards [data-lb-board]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.lbBoard = btn.dataset.lbBoard;
        $$('#cd-lb-boards [data-lb-board]').forEach((b) => b.classList.toggle('active', b === btn));
        loadClientLeaderboardAndChallenges();
      });
    });

    $('#cd-lb-league-filter')?.addEventListener('change', (e) => {
      state.lbLeague = e.target.value;
      loadClientLeaderboardAndChallenges();
    });

    $('#btn-open-trophy-room')?.addEventListener('click', () => {
      renderTrophyRoom();
      $('#trophy-room-modal')?.classList.remove('hidden');
    });
    $('#close-trophy-room')?.addEventListener('click', () => $('#trophy-room-modal')?.classList.add('hidden'));
    $('#trophy-room-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'trophy-room-modal') $('#trophy-room-modal')?.classList.add('hidden');
    });
    $$('#tr-filters [data-tr-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.trophyFilter = btn.dataset.trFilter;
        $$('#tr-filters [data-tr-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        renderTrophyRoom();
      });
    });
    $('#tr-sort')?.addEventListener('change', (e) => {
      state.trophySort = e.target.value;
      renderTrophyRoom();
    });

    $('#close-badge-detail')?.addEventListener('click', () => $('#badge-detail-modal')?.classList.add('hidden'));
    $('#badge-detail-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'badge-detail-modal') $('#badge-detail-modal')?.classList.add('hidden');
    });
    $('#bd-share-btn')?.addEventListener('click', async () => {
      if (!state.selectedBadge || !state.user) return;
      const alias = state.user.gamification?.displayAlias || state.user.medical?.name?.split(' ')[0] || 'Athlete';
      const statLine = state.user.gamification?.hideWeightNumbers
        ? `LEVEL ${state.user.gamification.level} · ${state.user.gamification.streakDays}-DAY STREAK`
        : `${state.user.gamification?.totalSessionsCompleted || 0} SESSIONS · ${state.user.gamification?.streakDays || 0}-DAY STREAK`;
      const fname = await window.DikshaShareCard.generateShareCardPng({
        alias,
        title: state.selectedBadge.name,
        subtitle: state.selectedBadge.description,
        statLine,
        badge: state.selectedBadge,
      });
      showToast('SHARE CARD READY', `Saved 1080×1350 B&W PNG: ${fname}`);
    });

    $('#bu-close-btn')?.addEventListener('click', () => $('#badge-unlock-overlay')?.classList.add('hidden'));
    $('#bu-share-btn')?.addEventListener('click', async () => {
      if (!state.lastUnlockedBadge || !state.user) return;
      await window.DikshaShareCard.generateShareCardPng({
        alias: state.user.gamification?.displayAlias || state.user.medical?.name?.split(' ')[0] || 'Athlete',
        title: state.lastUnlockedBadge.name,
        subtitle: state.lastUnlockedBadge.description,
        statLine: `LEVEL ${state.user.gamification?.level || 1} · ${state.user.gamification?.xp || 0} XP`,
        badge: state.lastUnlockedBadge,
      });
    });

    $('#btn-start-warmup-clip')?.addEventListener('click', async () => {
      const firstBtn = $('#cd-exercise-buttons .clip-ex-btn');
      if (firstBtn) firstBtn.click();
      $('#clip-stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (state.user) {
        try {
          const res = await api(`/api/clients/${state.user.id}/clips/watched`, {
            method: 'POST',
            body: JSON.stringify({ percent: 100 }),
          });
          state.user = res.client;
          renderClientDashboard();
          if (res.awarded > 0) showToast(`+${res.awarded} XP`, 'Daily clip watched.');
          if (res.levelUp) showLevelUpModal(res.levelUp);
          else if (res.newlyUnlocked?.length) showBadgeUnlockModal(res.newlyUnlocked[0]);
        } catch {
          // non-blocking
        }
      }
    });

    $('#cd-hide-weights-toggle')?.addEventListener('change', async (e) => {
      if (!state.user) return;
      try {
        const res = await api(`/api/clients/${state.user.id}`, {
          method: 'PUT',
          body: JSON.stringify({ hideWeightNumbers: Boolean(e.target.checked) }),
        });
        state.user = res.client;
        renderClientDashboard();
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    $('#lu-close-btn')?.addEventListener('click', () => $('#level-up-overlay')?.classList.add('hidden'));
    $('#lu-share-btn')?.addEventListener('click', async () => {
      if (window.DikshaShareCard && state.user) {
        await window.DikshaShareCard.generateShareCardPng({
          alias: state.user.gamification?.displayAlias || state.user.medical?.name?.split(' ')[0] || 'Athlete',
          title: `${$('#lu-level-num')?.textContent} · ${$('#lu-level-name')?.textContent}`,
          subtitle: 'Earned through steady consistency at Diksha Studio.',
          statLine: `${state.user.gamification?.xp || 0} XP · ${state.user.gamification?.streakDays || 0}-DAY STREAK`,
        });
      }
      showToast('SHARE CARD READY', 'Saved 1080×1350 B&W PNG.');
    });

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

    // Reminder Settings Sheet Modal
    const openRemSheet = () => {
      if (!state.user) return;
      const rp = state.user.reminderPreferences || {};
      $('#rem-push-enabled').checked = Boolean(rp.pushEnabled);
      $('#rem-email-enabled').checked = Boolean(rp.emailEnabled);
      $('#rem-morning-time').value = rp.morningTime || '07:00';
      $('#rem-pre-min').value = String(rp.preSessionMin || 60);
      $('#rem-rest-nudge').checked = Boolean(rp.restDayNudge);
      $('#rem-streak-nudge').checked = Boolean(rp.streakNudge);
      $('#rem-quiet-start').value = rp.quietStart || '22:00';
      $('#rem-quiet-end').value = rp.quietEnd || '06:00';

      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.navigator.standalone;
      $('#ios-pwa-guide')?.classList.toggle('hidden', !isIos);
      $('#reminder-sheet-modal')?.classList.remove('hidden');
    };
    const closeRemSheet = () => $('#reminder-sheet-modal')?.classList.add('hidden');
    $('#btn-open-reminder-sheet')?.addEventListener('click', openRemSheet);
    $('#close-reminder-sheet')?.addEventListener('click', closeRemSheet);
    $('#reminder-sheet-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'reminder-sheet-modal') closeRemSheet();
    });

    $('#reminder-prefs-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.user) return;
      try {
        const pushWanted = $('#rem-push-enabled').checked;
        if (pushWanted && 'serviceWorker' in navigator && 'PushManager' in window) {
          const perm = await Notification.requestPermission();
          if (perm === 'granted') {
            const reg = await navigator.serviceWorker.ready;
            const { publicKey } = await api('/api/push/vapid-public-key');
            if (publicKey) {
              const sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(publicKey),
              });
              await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify(sub.toJSON()) });
            }
          }
        } else if (!pushWanted && 'serviceWorker' in navigator) {
          await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({}) }).catch(() => {});
        }

        const res = await api(`/api/clients/${state.user.id}/reminder-preferences`, {
          method: 'PUT',
          body: JSON.stringify({
            pushEnabled: pushWanted,
            emailEnabled: $('#rem-email-enabled').checked,
            morningTime: $('#rem-morning-time').value,
            preSessionMin: Number($('#rem-pre-min').value),
            restDayNudge: $('#rem-rest-nudge').checked,
            streakNudge: $('#rem-streak-nudge').checked,
            quietStart: $('#rem-quiet-start').value,
            quietEnd: $('#rem-quiet-end').value,
          }),
        });
        state.user = res.client;
        renderClientDashboard();
        closeRemSheet();
        showToast('REMINDER SETTINGS SAVED', 'Your quiet reminder schedule has been updated.');
      } catch (err) {
        showToast('ERROR', err.message);
      }
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      if (state.role === 'client') renderClientDashboard();
    });

    $('#btn-install-pwa')?.addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      renderClientDashboard();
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

    $('#btn-complete-today-session')?.addEventListener('click', async () => {
      if (!state.user || !state.todaySessionId) return;
      try {
        const checkinCode = $('#client-checkin-code')?.value || '';
        const res = await api(`/api/clients/${state.user.id}/sessions/${state.todaySessionId}/complete`, {
          method: 'POST',
          body: JSON.stringify({ checkinCode }),
        });
        state.user = res.client;
        renderClientDashboard();
        if (res.levelUp) showLevelUpModal(res.levelUp);
        else if (res.newlyUnlocked?.length) showBadgeUnlockModal(res.newlyUnlocked[0]);
        showToast(
          checkinCode ? 'SESSION VERIFIED (+100 XP)' : 'PENDING VERIFICATION',
          checkinCode ? 'Check-in code accepted and XP awarded.' : 'Sent to Diksha for verification.'
        );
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
        const res = await api(`/api/clients/${state.user.id}/measurements`, {
          method: 'POST',
          body: JSON.stringify({ weight, note }),
        });
        state.user = res.client;
        $('#new-weight-input').value = '';
        $('#new-weight-note').value = '';
        renderClientDashboard();
        if (res.levelUp) showLevelUpModal(res.levelUp);
        else if (res.newlyUnlocked?.length) showBadgeUnlockModal(res.newlyUnlocked[0]);
        showToast('MEASUREMENT LOGGED', `Recorded ${weight} kg.`);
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
      const currentPassword = window.prompt('Enter your current password to permanently delete your account and erase all records:');
      if (!currentPassword) return;
      try {
        await api(`/api/clients/${state.user.id}`, {
          method: 'DELETE',
          body: JSON.stringify({ currentPassword }),
        });
        state.csrfToken = '';
        state.role = null;
        state.user = null;
        stopClipAnimation();
        updateTopbarAuth();
        setView('portfolio');
        loadPublicShowcase();
        showToast('ACCOUNT DELETED', 'Your personal, medical, and showcase records have been permanently erased.');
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

  window.addEventListener('DOMContentLoaded', async () => {
    registerPwaWorker();
    wireEvents();
    await loadPublicShowcase();
    await restoreSession();

    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    const tabParam = params.get('tab');
    const reschedId = params.get('reschedule');
    if (viewParam === 'client' && state.role === 'client') {
      setView('client');
      renderClientDashboard();
      if (tabParam) setClientTab(tabParam);
      if (reschedId && state.user) {
        await api(`/api/clients/${state.user.id}/sessions/${encodeURIComponent(reschedId)}/reschedule-request`, {
          method: 'POST',
          body: JSON.stringify({ note: 'Client tapped reschedule from reminder' }),
        }).catch(() => {});
        showToast('RESCHEDULE REQUESTED', 'Diksha has been notified to move this session.');
      }
    }
  });
})();
