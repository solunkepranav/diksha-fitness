import {
  $,
  $$,
  api,
  closeModalDomOnly,
  closeModalWithHistory,
  ensureShareCard,
  escapeHtml,
  openModalWithHistory,
  registerModalCloser,
  showToast,
  state,
  syncHistory,
  transitionUi,
} from './core.js?v=12';
import { renderWeightChart } from './weight-chart.js?v=12';

let clientWired = false;
let obLauncher = null;

export function openOnboardingWizard() {
  obLauncher?.();
}
let obHistoryHandler = null;

export function syncOnboardingHistoryState(popState) {
  if (obHistoryHandler) obHistoryHandler(popState);
}

export function stopClipAnimation() {
  if (state.clipAnimFrame) {
    cancelAnimationFrame(state.clipAnimFrame);
    state.clipAnimFrame = null;
  }
}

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
  openModalWithHistory('badge-unlock-overlay');
}

function showLevelUpModal(levelUp) {
  if (!levelUp) return;
  $('#lu-level-num').textContent = `LEVEL ${levelUp.to}`;
  $('#lu-level-name').textContent = String(levelUp.levelName || '').toUpperCase();
  openModalWithHistory('level-up-overlay');
}

function openBadgeDetail(badge) {
  state.selectedBadge = badge;
  const tierRoman = ['I', 'II', 'III', 'IV'][Math.max(0, (badge.tier || 1) - 1)] || 'I';
  $('#bd-category').textContent = `${badge.category} · TIER ${tierRoman}`;
  $('#bd-artwork').innerHTML = renderBadgeSvg(badge, true);
  $('#bd-name').textContent = badge.name;
  $('#bd-desc').textContent = badge.description;
  $('#bd-how-label').textContent = badge.earned && badge.earnedAt
    ? `EARNED ${badge.earnedAt.slice(0, 10)}`
    : 'HOW TO EARN';
  $('#bd-progress-text').textContent = `${badge.progressCurrent} / ${badge.progressTarget}`;
  $('#bd-progress-fill').style.width = `${badge.progressPct || 0}%`;
  $('#bd-share-btn').classList.toggle('hidden', !badge.earned);
  openModalWithHistory('badge-detail-modal');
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

const DEFAULT_EXERCISE_VIDEOS = {
  'Goblet Squats': 'https://www.youtube.com/watch?v=lRYBbchqxtI',
  'Romanian Deadlifts': 'https://www.youtube.com/watch?v=hu3jRvTc_po',
  'Reverse Lunges': 'https://www.youtube.com/watch?v=TI2U-RfbALY',
  'Plank Shoulder Taps': 'https://www.youtube.com/watch?v=eyeuugrpLYA',
  'Incline Push-Ups': 'https://www.youtube.com/watch?v=NEdo_I3OuVk',
  'Single-Arm Dumbbell Row': 'https://www.youtube.com/watch?v=i9BJwVCK5VQ',
  'Overhead Arnold Press': 'https://www.youtube.com/watch?v=AjB-UXErljM',
  'Dead Bug Core Control': 'https://www.youtube.com/watch?v=o4GKiEoYClI',
  'Kettlebell Swings': 'https://www.youtube.com/watch?v=bDCeXbMJVNs',
  'Low-Impact Step Burpees': 'https://www.youtube.com/watch?v=2ePtlnzct3I',
  'Mountain Climbers': 'https://www.youtube.com/watch?v=7W4JEfEKuC4',
  'Hollow Hold': 'https://www.youtube.com/watch?v=KgkU7yAEW90',
  'Hip Thrusts': 'https://www.youtube.com/watch?v=7oZ_S73UdXU',
  'Sumo Squat Pulses': 'https://www.youtube.com/watch?v=7efNOmA0ClA',
  'Side Plank Reach-Throughs': 'https://www.youtube.com/watch?v=-ruAdV34H54',
  'Thoracic Flow & Stretch': 'https://www.youtube.com/watch?v=hhvHpsxKjXw',
  'Thoracic & Hip Mobility': 'https://www.youtube.com/watch?v=hhvHpsxKjXw',
};

function parseYouTubeEmbed(url) {
  if (!url) return null;
  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{6,})/);
  if (ytMatch) {
    const id = ytMatch[1];
    return `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&playsinline=1&rel=0&modestbranding=1`;
  }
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

  const urlToUse = exercise.clipUrl || sessionClipUrl || DEFAULT_EXERCISE_VIDEOS[exercise.name] || '';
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
    if (document.hidden || !canvas.offsetParent) {
      state.clipAnimFrame = null;
      return;
    }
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
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`DIKSHA FORM LOOP · ${preset.toUpperCase()}`, 18, 26);
    const phaseLabel = cycle > 0.5 ? 'ECCENTRIC / LOWER' : 'DRIVE / CONTRACT';
    ctx.fillText(phaseLabel, w - 165, 26);

    state.clipAnimFrame = requestAnimationFrame(drawAthleteFrame);
  }

  drawAthleteFrame();
}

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

function saveNonSensitiveOfflineSummary(session, sessionTimeStr) {
  // Store strictly non-sensitive today session title/time/clip metadata for offline shell
  try {
    const summary = {
      title: session.title || 'Today Session',
      time: sessionTimeStr || '07:00 AM',
      durationMin: session.durationMin || 45,
      clipName: session.plan?.exercises?.[0]?.name || 'Warm-up flow',
    };
    localStorage.setItem('diksha_offline_summary', JSON.stringify(summary));
    if ('caches' in window) {
      caches.open('diksha-offline-session-v1').then((cache) => {
        cache.put(
          '/offline-summary.json',
          new Response(JSON.stringify(summary), { headers: { 'Content-Type': 'application/json' } })
        );
      }).catch(() => {});
    }
  } catch {}
}

export async function loadClientLeaderboardAndChallenges() {
  if (!state.user || state.role !== 'client') return;
  const optedIn = Boolean(state.user.gamification?.leaderboardOptIn);
  $('#cd-lb-optin-prompt')?.classList.toggle('hidden', optedIn);
  $('#cd-lb-board-card')?.classList.toggle('hidden', !optedIn);

  const tbody = $('#cd-lb-tbody');
  if (tbody && optedIn && !tbody.children.length) {
    tbody.innerHTML = '<tr><td colspan="5"><div class="skeleton-line"></div></td></tr>';
  }

  if (optedIn) {
    try {
      const lb = await api(
        `/api/clients/${encodeURIComponent(state.user.id)}/leaderboard?board=${encodeURIComponent(state.lbBoard)}&league=${encodeURIComponent(state.lbLeague)}`
      );
      const summary = $('#cd-lb-summary');
      if (summary && lb.viewerStatus) {
        const promo = lb.viewerStatus.leagueMoved ? ` · ${lb.viewerStatus.leagueMoved}` : '';
        summary.textContent = `${lb.viewerStatus.summaryLine}${promo}`;
      }
      const podium = $('#cd-lb-podium');
      const top3 = (lb.top10 || []).slice(0, 3);
      if (podium) {
        podium.classList.toggle('hidden', !top3.length);
        podium.innerHTML = top3
          .map(
            (row) => `
            <div class="podium-card ${row.rank === 1 ? 'first' : ''} ${row.isMe ? 'me' : ''}">
              <span class="podium-rank">#${row.rank}</span>
              <strong>${escapeHtml(row.alias)}</strong>
              <small>${escapeHtml(String(row.score))} pts</small>
            </div>`
          )
          .join('');
      }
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
      // silent
    }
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
    // silent
  }
}

export function setClientTab(tabName, { push = true, replace = false } = {}) {
  const valid = ['today', 'progress', 'trophies', 'leaderboard', 'profile'];
  const tab = valid.includes(tabName) ? tabName : 'today';
  state.activeClientTab = tab;
  transitionUi(() => {
    $$('.client-pane').forEach((p) => p.classList.add('hidden'));
    $(`#client-pane-${tab}`)?.classList.remove('hidden');
    $$('[data-client-tab]').forEach((b) => b.classList.toggle('active', b.dataset.clientTab === tab));
  });
  if (state.activeView === 'client' && (push || replace)) {
    syncHistory({ view: 'client', tab }, { push, replace });
  }
  if (tab === 'progress' && state.user) {
    requestAnimationFrame(() => {
      state.weightChartClient = renderWeightChart('cd-weight-chart', state.user);
    });
  }
  if (tab === 'leaderboard' && state.user) {
    loadClientLeaderboardAndChallenges();
  }
}

export function renderClientDashboard() {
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

  const firstName = String(m.name || client.email || 'Athlete').trim().split(/\s+/)[0];
  if ($('#cd-welcome')) $('#cd-welcome').textContent = firstName;
  if ($('#cd-streak-kpi')) $('#cd-streak-kpi').textContent = `${gam.streakDays || 0}d`;
  const quoteEl = $('#cd-daily-quote');
  if (quoteEl) {
    if (state.dailyQuote) quoteEl.textContent = `“${state.dailyQuote}”`;
    else if (!quoteEl.textContent || quoteEl.textContent === '“--”') {
      api('/api/quote')
        .then((q) => {
          if (q?.text) {
            state.dailyQuote = q.text;
            if ($('#cd-daily-quote')) $('#cd-daily-quote').textContent = `“${q.text}”`;
          }
        })
        .catch(() => {});
    }
  }

  const hideW = Boolean(gam.hideWeightNumbers);
  if ($('#cd-weight-lost')) {
    $('#cd-weight-lost').textContent = hideW ? 'Weight hidden by preference' : `${lost >= 0 ? lost : 0} kg lost · Target ${targetW} kg`;
  }
  if ($('#cd-xp-kpi')) $('#cd-xp-kpi').textContent = `Level ${gam.level || 1} · ${gam.levelName || 'Starter'} · ${gam.xp || 0} XP`;
  const xpBarFill = $('#cd-xp-bar-fill');
  if (xpBarFill) {
    const minXp = Number(gam.minXp || 0);
    const nextXp = gam.nextMinXp != null ? Number(gam.nextMinXp) : Math.max(minXp + 1, Number(gam.xp || 0));
    const xpPct = gam.nextMinXp != null
      ? Math.min(100, Math.max(0, Math.round(((Number(gam.xp || 0) - minXp) / Math.max(1, nextXp - minXp)) * 100)))
      : 100;
    xpBarFill.style.width = `${xpPct}%`;
  }
  if ($('#cd-weekly-kpi')) {
    $('#cd-weekly-kpi').textContent = `${gam.weeklySessionsCompleted || 0} / ${gam.weeklySessionsPlanned || g.weeklySessionsTarget || 4}`;
  }
  if ($('#cd-next-time')) {
    $('#cd-next-time').textContent = gam.nextMinXp != null
      ? `${Math.max(0, gam.nextMinXp - (gam.xp || 0))} XP to Level ${(gam.level || 1) + 1}`
      : 'Top level reached';
  }

  $('#cd-goal-pct').textContent = `${pct}%`;
  $('#cd-goal-fill').style.width = `${pct}%`;
  $('#cd-start-lbl').textContent = hideW ? 'Start: Hidden' : `Start: ${startW} kg`;
  $('#cd-curr-lbl').textContent = hideW ? `${pct}% Complete` : `Current: ${currW} kg`;
  $('#cd-target-lbl').textContent = hideW ? 'Target: Hidden' : `Target: ${targetW} kg`;

  const hideToggle = $('#cd-hide-weights-toggle');
  if (hideToggle) hideToggle.checked = hideW;

  const clrBanner = $('#cd-clearance-notice');
  if (clrBanner) clrBanner.classList.toggle('hidden', !client.needsClearance);

  const verBanner = $('#cd-verify-email-banner');
  if (verBanner) {
    verBanner.classList.toggle('hidden', Boolean(client.emailVerified));
    if (!client.emailVerified) {
      const sub = $('#cd-verify-email-sub');
      if (sub) sub.textContent = `Sent to ${client.email}. Verify your email to enable email reminders, leaderboard, and password reset.`;
    }
  }

  const hcCard = $('#cd-finish-healthcheck-card');
  if (hcCard) {
    const done = Boolean(client.healthCheckComplete);
    hcCard.classList.toggle('hidden', done);
    if (!done) {
      const savedStep = Number(client.onboardingStep || 2);
      const hcSub = $('#cd-finish-hc-sub');
      if (hcSub) hcSub.textContent = `Step ${Math.min(5, Math.max(2, savedStep))} of 5 · Progress autosaves automatically.`;
    }
  }

  const { isSessionToday, session, todayLocal } = getTodaySessionInfo(client);
  state.todaySessionId = session.id || null;
  const sessionTimeStr = formatLocalTime(session.startsAt, client.timezone);
  saveNonSensitiveOfflineSummary(session, sessionTimeStr);

  $('#cd-today-status-pill').textContent = isSessionToday
    ? `TODAY (${session.status.toUpperCase()})`
    : `NEXT SESSION · ${session.localDate}`;
  $('#cd-today-focus').textContent = session.title;
  $('#cd-today-notes').textContent = session.plan?.notes || 'Follow today’s movement clips cleanly.';
  $('#cd-today-time').textContent = sessionTimeStr;
  $('#cd-today-duration').textContent = `${session.durationMin || 45} MIN`;

  const exercises = session.plan?.exercises || [];
  const exSig = `${session.id || 'rest'}@${exercises.map((e) => e.id || e.name).join('|')}`;
  if (state.renderedSigs.exercises !== exSig) {
    state.renderedSigs.exercises = exSig;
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
  }

  // Memoize weekly strip unless sessions changed
  const todaySessionsAndUpcoming = (client.sessions || [])
    .filter((s) => s.localDate >= todayLocal || s.status === 'missed')
    .slice(0, 4);
  const stripSig = todaySessionsAndUpcoming.map((s) => `${s.id}:${s.status}:${s.startsAt}`).join('|');
  const strip = $('#cd-weekly-strip');
  if (strip && state.renderedSigs.weeklyStrip !== stripSig) {
    state.renderedSigs.weeklyStrip = stripSig;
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
  }

  const hasClipVideo = Boolean(
    session.plan?.clipUrl ||
      session.clipUrl ||
      exercises.some((ex) => ex.clipUrl || DEFAULT_EXERCISE_VIDEOS[ex.name])
  );
  $('#btn-start-warmup-clip')?.classList.toggle('hidden', !hasClipVideo);

  const rp = client.reminderPreferences || {};
  const channelLabel = rp.channel === 'none' ? 'Off' : rp.channel === 'email' ? 'Email' : (rp.pushEnabled && rp.hasPushSubscription ? 'App notification' : 'App notification (pending)');
  const remSummary = $('#cd-reminder-summary');
  if (remSummary) {
    remSummary.textContent = rp.channel !== 'none'
      ? `Reminders on · ${rp.morningTime || '07:00'} · ${channelLabel}`
      : 'Reminders paused';
  }

  // 24h no-push banner on Today
  const pushBanner = $('#cd-push-nudge-banner');
  if (pushBanner) {
    const createdMs = new Date(client.createdAt || client.joinedAt || Date.now()).getTime();
    const ageHours = (Date.now() - createdMs) / 3600000;
    let dismissed = false;
    try { dismissed = localStorage.getItem(`diksha_push_banner_dismissed_${client.id}`) === '1'; } catch {}
    const shouldShowPushBanner = rp.channel === 'push' && !rp.hasPushSubscription && ageHours >= 24 && !dismissed;
    pushBanner.classList.toggle('hidden', !shouldShowPushBanner);
  }

  const coachRemBox = $('#cd-coach-reminders-box');
  if (coachRemBox) {
    const rems = client.recentReminders || [];
    coachRemBox.classList.toggle('hidden', rems.length === 0);
    if (rems.length > 0) {
      coachRemBox.innerHTML = `
        <div class="panel-head" style="margin-bottom:0.5rem;">
          <strong>Reminders from Diksha</strong>
        </div>
        ${rems
          .slice(0, 3)
          .map(
            (r) => `
          <div class="med-kv">
            <span>${escapeHtml(r.sent_at ? r.sent_at.slice(0, 16).replace('T', ' ') : '')} · ${escapeHtml(String(r.channel || '').toUpperCase())}</span>
            <strong>${escapeHtml(r.title)}${r.body ? ` — ${escapeHtml(r.body)}` : ''}</strong>
          </div>`
          )
          .join('')}
      `;
    }
  }

  const calLink = $('#btn-add-to-calendar');
  if (calLink) calLink.href = `/api/clients/${encodeURIComponent(client.id)}/calendar.ics`;

  const waLink = $('#cd-wa-link');
  if (waLink) {
    if (client.trainerWhatsAppLink) {
      waLink.href = client.trainerWhatsAppLink;
      waLink.target = '_blank';
      waLink.rel = 'noopener noreferrer';
      waLink.classList.remove('hidden');
    } else {
      waLink.classList.add('hidden');
      waLink.removeAttribute('href');
    }
  }

  const pwaBanner = $('#cd-pwa-install-banner');
  if (pwaBanner) {
    const showPwa = Boolean(state.deferredInstallPrompt && (gam.totalSessionsCompleted || 0) >= 1);
    pwaBanner.classList.toggle('hidden', !showPwa);
  }

  // Daily checklist (top 5 by default + optimistic toggle with rollback & subtle haptic)
  const checklist = client.dailyChecklist || [];
  const renderChecklistRows = () => {
    const doneCount = checklist.filter((c) => c.done).length;
    const chkPct = checklist.length ? Math.round((doneCount / checklist.length) * 100) : 0;
    $('#cd-checklist-pct').textContent = `${chkPct}%`;
    $('#cd-checklist-fill').style.width = `${chkPct}%`;

    const seeAllBtn = $('#btn-checklist-see-all');
    if (seeAllBtn) {
      const hasMore = checklist.length > 5;
      seeAllBtn.classList.toggle('hidden', !hasMore);
      seeAllBtn.textContent = state.checklistExpanded ? 'Show top 5' : `See all (${checklist.length})`;
    }

    const visibleList = state.checklistExpanded ? checklist : checklist.slice(0, 5);
    const listEl = $('#cd-checklist-list');
    listEl.innerHTML = '';
    visibleList.forEach((item) => {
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
        const prevDone = Boolean(item.done);
        item.done = !prevDone;
        if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
        renderChecklistRows();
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
          item.done = prevDone;
          renderChecklistRows();
          showToast('Could not save', err.message);
        }
      });
      listEl.appendChild(li);
    });
  };
  renderChecklistRows();

  const restPill = $('#cd-rest-token-pill');
  if (restPill) {
    restPill.textContent = gam.restTokenUsedThisWeek ? 'Rest token used' : 'Rest token available';
  }
  const hmDays = gam.heatmapDays || [];
  const hmSig = hmDays.map((d) => `${d.date}:${d.state}`).join('|');
  const hmEl = $('#cd-streak-heatmap');
  if (hmEl && state.renderedSigs.heatmap !== hmSig) {
    state.renderedSigs.heatmap = hmSig;
    hmEl.innerHTML = hmDays
      .map((d) => `<div class="hm-cell ${escapeHtml(d.state)}" title="${escapeHtml(d.date)}: ${escapeHtml(d.state)}"></div>`)
      .join('');
  }

  const allBadges = client.badges || [];
  const earnedBadges = allBadges
    .filter((b) => b.earned)
    .sort((a, b) => String(b.earnedAt || '').localeCompare(String(a.earnedAt || '')));
  const countEl = $('#cd-badges-count');
  if (countEl) countEl.textContent = `${earnedBadges.length}/${allBadges.length}`;

  const tf = state.inlineTrophyFilter || 'recent';
  const badgeSig = `${tf}@${allBadges.map((b) => `${b.id}:${b.earned}:${b.progressCurrent}`).join('|')}`;
  const recentGrid = $('#cd-badges-grid');
  if (recentGrid && state.renderedSigs.badges !== badgeSig) {
    state.renderedSigs.badges = badgeSig;
    let filteredBadges = allBadges;
    if (tf === 'recent') {
      filteredBadges = earnedBadges.length ? earnedBadges.slice(0, 6) : allBadges.slice(0, 6);
    } else if (tf === 'earned') {
      filteredBadges = earnedBadges;
    } else if (tf === 'progress') {
      filteredBadges = allBadges
        .filter((b) => !b.earned && (b.progressCurrent || 0) > 0)
        .sort((a, b) => (b.progressPct || 0) - (a.progressPct || 0));
    } else if (tf === 'locked') {
      filteredBadges = allBadges.filter((b) => !b.earned);
    }

    recentGrid.innerHTML = '';
    if (!filteredBadges.length) {
      recentGrid.innerHTML = '<p class="muted-text" style="grid-column:1/-1; margin:0.4rem 0;">No badges match this filter yet.</p>';
    } else {
      filteredBadges.slice(0, 12).forEach((b) => {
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
    }
  }

  const detailsBox = $('#cd-meas-details-list');
  if (detailsBox) {
    const logs = [...(client.weightLog || [])].reverse().slice(0, 12);
    const detSig = `${hideW}@${logs.map((l) => `${l.date}:${l.weight}`).join('|')}`;
    if (state.renderedSigs.measDetails !== detSig) {
      state.renderedSigs.measDetails = detSig;
      detailsBox.innerHTML = logs.length
        ? logs
            .map(
              (l) => `
              <div class="meas-detail-row">
                <span>${escapeHtml(l.date || '')}${l.note ? ` · ${escapeHtml(l.note)}` : ''}</span>
                <strong>${hideW ? 'Hidden' : `${escapeHtml(String(l.weight))} kg`}</strong>
              </div>`
            )
            .join('')
        : '<p class="muted-text" style="margin:0.4rem 0;">No measurements logged yet.</p>';
    }
  }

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

  state.weightChartClient = renderWeightChart('cd-weight-chart', client);

  const lbOpt = $('#cd-lb-optin');
  const lbAlias = $('#cd-lb-alias');
  const leaguePill = $('#cd-league-pill');
  if (lbOpt) lbOpt.checked = Boolean(gam.leaderboardOptIn);
  if (lbAlias && !lbAlias.matches(':focus')) lbAlias.value = gam.displayAlias || '';
  if (leaguePill) leaguePill.textContent = `${gam.league || 'Starter'} League`;
}

export function initClientApp({ onAccountDeleted }) {
  if (clientWired) return;
  clientWired = true;

  // Progressive Onboarding Wizard (Steps 2-5, autosaved to server + localStorage)
  const HC_QUESTIONS = [
    { key: 'underDoctorsCare', prompt: 'Are you currently under a doctor’s care?', type: 'yn', followKey: 'underDoctorsCareExplain', followLabel: 'If yes, please share brief details (optional)' },
    { key: 'lastPhysicalExam', prompt: 'When was your last physical check-up?', type: 'exam', presets: ['Within 6 months', '6–12 months ago', 'Over 1 year ago', 'Not sure'] },
    { key: 'exerciseStressTest', prompt: 'Have you ever had an exercise stress test?', type: 'ynd', followKey: 'stressTestResult', followOptions: ['Normal', 'Abnormal'] },
    { key: 'regularMedications', prompt: 'Do you take any medications regularly?', type: 'yn', followKey: 'regularMedicationsList', followLabel: 'List medications & reasons (optional)' },
    { key: 'recentlyHospitalized', prompt: 'Have you been hospitalized recently?', type: 'yn', followKey: 'recentlyHospitalizedExplain', followLabel: 'Brief reason or dates (optional)' },
    { key: 'smoke', prompt: 'Do you smoke?', type: 'yn' },
    { key: 'pregnant', prompt: 'Are you currently pregnant?', type: 'yn' },
    { key: 'alcoholOver3PerWeek', prompt: 'Do you drink alcohol more than 3 times a week?', type: 'yn' },
    { key: 'highStressLevel', prompt: 'Is your daily stress level high?', type: 'yn' },
    { key: 'moderatelyActive', prompt: 'Are you moderately active on most days of the week?', type: 'yn', defaultVal: 'Yes' },
    { key: 'highBloodPressure', prompt: 'Do you have high blood pressure?', type: 'yn' },
    { key: 'highCholesterol', prompt: 'Do you have high cholesterol?', type: 'yn' },
    { key: 'diabetes', prompt: 'Do you have diabetes?', type: 'yn' },
    { key: 'familyHistoryPrior55', prompt: 'Has a parent or sibling had a heart or chronic issue before age 55?', type: 'yn' },
    { key: 'familyHeartAttack', prompt: 'Before age 55, did a parent or sibling have a heart attack?', type: 'yn' },
    { key: 'familyStroke', prompt: 'Before age 55, did a parent or sibling have a stroke?', type: 'yn' },
    { key: 'familyHighBP', prompt: 'Before age 55, did a parent or sibling have high blood pressure?', type: 'yn' },
    { key: 'physicianBlock', prompt: 'Your physician details (optional — tap Skip if none)', type: 'physician' },
  ];

  let obState = { step: 2, qIdx: 0, goal: 'Fat Loss & Lean Tone', medical: {} };
  let obDepth = 0;
  const draftKey = () => (state.user ? `diksha_ob_draft_${state.user.id}` : 'diksha_ob_draft');
  const saveObLocal = () => {
    try { localStorage.setItem(draftKey(), JSON.stringify(obState)); } catch {}
  };
  const saveObServer = async (patch) => {
    if (!state.user) return;
    try {
      const res = await api(`/api/clients/${state.user.id}/onboarding`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      state.user = res.client;
    } catch {}
  };

  function showObStep(stepNum, { historyMode = 'push' } = {}) {
    obState.step = Math.min(5, Math.max(2, Number(stepNum || 2)));
    const titles = { 2: 'Your goal', 3: 'About you', 4: 'Health check', 5: 'Consent' };
    $('#ob-step-label').textContent = `Step ${obState.step} of 5`;
    $('#ob-title').textContent = titles[obState.step] || 'Setup';
    $('#ob-progress-fill').style.width = `${obState.step * 20}%`;
    $$('.ob-pane').forEach((p) => p.classList.add('hidden'));
    $(`#ob-step-${obState.step}`)?.classList.remove('hidden');
    if (obState.step === 4) renderHcQuestion();
    if (obState.step === 5) {
      const waAvail = Boolean(window.__dikshaWaRemindersAvailable);
      const waNum = obState.medical?.telephone || state.user?.medical?.telephone || 'your phone';
      if ($('#ob-wa-number-label')) $('#ob-wa-number-label').textContent = waNum;
      $('#ob-consent-whatsapp-row')?.classList.toggle('hidden', !waAvail);
    }
    saveObLocal();
    if (historyMode === 'push') {
      obDepth += 1;
      openModalWithHistory('onboarding-wizard-modal', { step: obState.step });
    }
  }

  obHistoryHandler = (popState) => {
    const modal = $('#onboarding-wizard-modal');
    if (!modal) return;
    if (popState && popState.modal === 'onboarding-wizard-modal') {
      obDepth = Math.max(1, obDepth - 1);
      modal.classList.remove('hidden');
      showObStep(popState.step || 2, { historyMode: 'none' });
    } else if (!modal.classList.contains('hidden')) {
      obDepth = 0;
      closeModalDomOnly('onboarding-wizard-modal');
    }
  };

  function renderHcQuestion() {
    const q = HC_QUESTIONS[obState.qIdx];
    if (!q) return;
    $('#hc-q-counter').textContent = `Question ${obState.qIdx + 1} of ${HC_QUESTIONS.length}`;
    $('#hc-q-prompt').textContent = q.prompt;
    const ctrl = $('#hc-q-controls');
    const follow = $('#hc-q-followup');
    ctrl.innerHTML = '';
    follow.innerHTML = '';
    follow.classList.add('hidden');

    const m = obState.medical;
    const setAnswer = (val, advanceIfSimple = false) => {
      m[q.key] = val;
      saveObLocal();
      renderHcQuestion();
      saveObServer({ onboardingStep: 4, medical: { [q.key]: val } });
      if (advanceIfSimple && val !== 'Yes' && obState.qIdx < HC_QUESTIONS.length - 1) {
        setTimeout(() => {
          obState.qIdx += 1;
          renderHcQuestion();
          saveObLocal();
        }, 140);
      } else if (advanceIfSimple && val !== 'Yes' && obState.qIdx === HC_QUESTIONS.length - 1) {
        showObStep(5);
      }
    };

    if (q.type === 'yn' || q.type === 'ynd') {
      const opts = q.type === 'ynd' ? ['Yes', 'No', "Don't Know"] : ['Yes', 'No'];
      const cur = m[q.key] || q.defaultVal || '';
      const row = document.createElement('div');
      row.className = 'hc-btn-grid';
      for (const opt of opts) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hc-choice-btn ${cur === opt ? 'active' : ''}`;
        btn.textContent = opt;
        btn.addEventListener('click', () => {
          const hasFollow = Boolean(q.followKey) && opt === 'Yes';
          setAnswer(opt, !hasFollow);
        });
        row.appendChild(btn);
      }
      ctrl.appendChild(row);

      if (q.followKey && cur === 'Yes') {
        follow.classList.remove('hidden');
        if (q.followOptions) {
          const subLabel = document.createElement('p');
          subLabel.className = 'muted-text';
          subLabel.textContent = 'Were the results:';
          follow.appendChild(subLabel);
          const subRow = document.createElement('div');
          subRow.className = 'hc-btn-grid';
          for (const subOpt of q.followOptions) {
            const sb = document.createElement('button');
            sb.type = 'button';
            sb.className = `hc-choice-btn ${m[q.followKey] === subOpt ? 'active' : ''}`;
            sb.textContent = subOpt;
            sb.addEventListener('click', () => {
              m[q.followKey] = subOpt;
              saveObLocal();
              saveObServer({ onboardingStep: 4, medical: { [q.followKey]: subOpt } });
              renderHcQuestion();
            });
            subRow.appendChild(sb);
          }
          follow.appendChild(subRow);
        } else {
          const wrap = document.createElement('div');
          wrap.className = 'field';
          wrap.innerHTML = `<label for="hc-follow-inp">${escapeHtml(q.followLabel || 'Details')}</label><input type="text" id="hc-follow-inp" value="${escapeHtml(m[q.followKey] || '')}" placeholder="Type here (optional)" />`;
          follow.appendChild(wrap);
          wrap.querySelector('input')?.addEventListener('input', (ev) => {
            m[q.followKey] = ev.target.value;
            saveObLocal();
          });
        }
      }
    } else if (q.type === 'exam') {
      const cur = m.lastPhysicalExam || '';
      const chips = document.createElement('div');
      chips.className = 'hc-chip-grid';
      for (const p of q.presets) {
        const cb = document.createElement('button');
        cb.type = 'button';
        cb.className = `hc-choice-btn ${cur === p ? 'active' : ''}`;
        cb.textContent = p;
        cb.addEventListener('click', () => {
          m.lastPhysicalExam = p === 'Skip' ? '' : p;
          saveObLocal();
          saveObServer({ onboardingStep: 4, medical: { lastPhysicalExam: m.lastPhysicalExam } });
          obState.qIdx += 1;
          renderHcQuestion();
        });
        chips.appendChild(cb);
      }
      ctrl.appendChild(chips);
      const inpWrap = document.createElement('div');
      inpWrap.className = 'field';
      inpWrap.style.marginTop = '0.75rem';
      inpWrap.innerHTML = `<label for="hc-exam-inp">Or enter month / year</label><input type="text" id="hc-exam-inp" value="${escapeHtml(cur)}" placeholder="e.g. June 2026" />`;
      ctrl.appendChild(inpWrap);
      inpWrap.querySelector('input')?.addEventListener('input', (ev) => {
        m.lastPhysicalExam = ev.target.value;
        saveObLocal();
      });
    } else if (q.type === 'physician') {
      ctrl.innerHTML = `
        <div class="form-grid-2">
          <div class="field"><label for="hc-phys-name">Doctor name</label><input type="text" id="hc-phys-name" value="${escapeHtml(m.physician || '')}" placeholder="Dr. Name (optional)" /></div>
          <div class="field"><label for="hc-phys-spec">Specialty</label><input type="text" id="hc-phys-spec" value="${escapeHtml(m.specialty || '')}" placeholder="General Medicine" /></div>
          <div class="field"><label for="hc-phys-addr">Clinic address</label><input type="text" id="hc-phys-addr" value="${escapeHtml(m.physicianAddress || '')}" placeholder="Optional" /></div>
          <div class="field"><label for="hc-phys-phone">Clinic phone</label><input type="tel" inputmode="tel" id="hc-phys-phone" value="${escapeHtml(m.physicianPhone || '')}" placeholder="+91 ..." /></div>
        </div>
      `;
      ctrl.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', () => {
          m.physician = $('#hc-phys-name')?.value || '';
          m.specialty = $('#hc-phys-spec')?.value || '';
          m.physicianAddress = $('#hc-phys-addr')?.value || '';
          m.physicianPhone = $('#hc-phys-phone')?.value || '';
          saveObLocal();
        });
      });
    }

    $('#hc-skip-btn')?.classList.toggle('hidden', q.type === 'yn' && !q.followKey);
  }

  function openOnboardingWizard() {
    if (!state.user) return;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(draftKey()) || '{}'); } catch {}
    const g = state.user.goals || {};
    const m = state.user.medical || {};
    obState = {
      step: saved.step || Number(state.user.onboardingStep || 2),
      qIdx: Number(saved.qIdx || 0),
      goal: saved.goal || g.primaryGoal || 'Fat Loss & Lean Tone',
      medical: { ...m, ...(saved.medical || {}) },
    };

    $$('#ob-goal-cards .goal-choice-card').forEach((b) => {
      b.classList.toggle('active', b.dataset.goal === obState.goal);
    });
    if ($('#ob-start-weight')) $('#ob-start-weight').value = g.startingWeight || '';
    if ($('#ob-target-weight')) $('#ob-target-weight').value = g.targetWeight || '';
    if ($('#ob-telephone')) $('#ob-telephone').value = obState.medical.telephone || '';
    if ($('#ob-dob')) $('#ob-dob').value = obState.medical.dob || '';
    if ($('#ob-height')) $('#ob-height').value = obState.medical.height || '';
    if ($('#ob-preferred-time')) $('#ob-preferred-time').value = g.preferredTime || '07:00 AM';
    if ($('#ob-address')) $('#ob-address').value = obState.medical.address || '';
    if ($('#ob-ec-name')) $('#ob-ec-name').value = obState.medical.emergencyContact || '';
    if ($('#ob-ec-rel')) $('#ob-ec-rel').value = obState.medical.relationship || '';
    if ($('#ob-ec-phone')) $('#ob-ec-phone').value = obState.medical.phone || '';
    if ($('#ob-consent-public')) $('#ob-consent-public').checked = Boolean(state.user.consentPublic);

    $('#onboarding-wizard-modal')?.classList.remove('hidden');
    obDepth = 0;
    showObStep(obState.step, { historyMode: 'push' });
  }

  obLauncher = openOnboardingWizard;
  $('#btn-open-onboarding')?.addEventListener('click', openOnboardingWizard);
  const closeObAll = () => {
    closeModalDomOnly('onboarding-wizard-modal');
    if (obDepth > 0) {
      const stepsBack = obDepth;
      obDepth = 0;
      window.history.go(-stepsBack);
    }
  };
  const closeObLater = async () => {
    saveObLocal();
    await saveObServer({ onboardingStep: obState.step, medical: obState.medical });
    closeObAll();
    renderClientDashboard();
  };
  registerModalCloser('onboarding-wizard-modal', closeObLater);
  $('#close-onboarding-modal')?.addEventListener('click', closeObLater);
  $('#ob-later-2')?.addEventListener('click', closeObLater);

  $$('#ob-goal-cards .goal-choice-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      obState.goal = btn.dataset.goal;
      $$('#ob-goal-cards .goal-choice-card').forEach((b) => b.classList.toggle('active', b === btn));
      saveObLocal();
    });
  });

  $('#ob-next-2')?.addEventListener('click', async () => {
    const err2 = $('#ob-err-2');
    err2?.classList.add('hidden');
    const sw = Number($('#ob-start-weight')?.value);
    const tw = Number($('#ob-target-weight')?.value);
    if (!Number.isFinite(sw) || sw < 25 || sw > 300 || !Number.isFinite(tw) || tw < 25 || tw > 300) {
      err2.textContent = 'Enter realistic weights between 25 kg and 300 kg.';
      err2.classList.remove('hidden');
      return;
    }
    await saveObServer({ onboardingStep: 3, goals: { primaryGoal: obState.goal, startingWeight: sw, targetWeight: tw } });
    showObStep(3, { historyMode: 'push' });
  });

  $('#ob-back-3')?.addEventListener('click', () => {
    if (obDepth > 1) window.history.back();
    else showObStep(2, { historyMode: 'none' });
  });
  $('#ob-next-3')?.addEventListener('click', async () => {
    const err3 = $('#ob-err-3');
    err3?.classList.add('hidden');
    const medPatch = {
      telephone: String($('#ob-telephone')?.value || '').trim(),
      dob: String($('#ob-dob')?.value || '').trim(),
      height: String($('#ob-height')?.value || '').trim(),
      address: String($('#ob-address')?.value || '').trim(),
      emergencyContact: String($('#ob-ec-name')?.value || '').trim(),
      relationship: String($('#ob-ec-rel')?.value || '').trim(),
      phone: String($('#ob-ec-phone')?.value || '').trim(),
    };
    if (medPatch.telephone.length < 6) { err3.textContent = 'Please enter a valid phone number.'; return err3.classList.remove('hidden'); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(medPatch.dob)) { err3.textContent = 'Please choose your date of birth.'; return err3.classList.remove('hidden'); }
    if (!medPatch.height) { err3.textContent = 'Please enter your height (e.g. 164 cm).'; return err3.classList.remove('hidden'); }
    if (medPatch.address.length < 2) { err3.textContent = 'Please enter your address or neighborhood.'; return err3.classList.remove('hidden'); }
    if (medPatch.emergencyContact.length < 2 || !medPatch.relationship || medPatch.phone.length < 6) {
      err3.textContent = 'Please add an emergency contact name, relationship, and phone.';
      return err3.classList.remove('hidden');
    }
    obState.medical = { ...obState.medical, ...medPatch };
    const preferredTime = $('#ob-preferred-time')?.value || '07:00 AM';
    const preferredDays = $$('#ob-training-days [data-ob-day].active').map((b) => b.dataset.obDay);
    await saveObServer({
      onboardingStep: 4,
      goals: { preferredTime, ...(preferredDays.length ? { preferredDays } : {}) },
      medical: medPatch,
    });
    obState.qIdx = 0;
    showObStep(4, { historyMode: 'push' });
  });

  $$('#ob-training-days [data-ob-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const activeCount = $$('#ob-training-days [data-ob-day].active').length;
      if (btn.classList.contains('active') && activeCount <= 1) return;
      btn.classList.toggle('active');
    });
  });

  let obRemChannel = 'push';
  $$('#ob-rem-channel-cards [data-ob-rem-channel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      obRemChannel = btn.dataset.obRemChannel || 'push';
      $$('#ob-rem-channel-cards [data-ob-rem-channel]').forEach((b) => b.classList.toggle('active', b === btn));
      $('#ob-rem-time-wrap')?.classList.remove('hidden');
    });
  });
  $('#ob-rem-none-link')?.addEventListener('click', () => {
    obRemChannel = 'none';
    $$('#ob-rem-channel-cards [data-ob-rem-channel]').forEach((b) => b.classList.remove('active'));
    $('#ob-rem-time-wrap')?.classList.add('hidden');
    showToast('No reminders', 'You can turn reminders on anytime in Me -> Reminders.');
  });

  $('#hc-prev-btn')?.addEventListener('click', () => {
    if (obState.qIdx > 0) {
      obState.qIdx -= 1;
      renderHcQuestion();
      saveObLocal();
    } else if (obDepth > 1) {
      window.history.back();
    } else {
      showObStep(3, { historyMode: 'none' });
    }
  });

  const advanceHc = async () => {
    const q = HC_QUESTIONS[obState.qIdx];
    if (q && q.type === 'physician') {
      await saveObServer({
        onboardingStep: 5,
        medical: {
          physician: obState.medical.physician || '',
          specialty: obState.medical.specialty || '',
          physicianAddress: obState.medical.physicianAddress || '',
          physicianPhone: obState.medical.physicianPhone || '',
        },
      });
      showObStep(5);
      return;
    }
    if (q && q.followKey) {
      await saveObServer({ onboardingStep: 4, medical: { [q.followKey]: obState.medical[q.followKey] || '' } });
    }
    if (obState.qIdx < HC_QUESTIONS.length - 1) {
      obState.qIdx += 1;
      renderHcQuestion();
      saveObLocal();
    } else {
      showObStep(5);
    }
  };
  $('#hc-next-btn')?.addEventListener('click', advanceHc);
  $('#hc-skip-btn')?.addEventListener('click', advanceHc);

  let swipeStartX = 0;
  $('#hc-question-stage')?.addEventListener('touchstart', (e) => {
    swipeStartX = e.changedTouches?.[0]?.clientX || 0;
  }, { passive: true });
  $('#hc-question-stage')?.addEventListener('touchend', (e) => {
    const dx = (e.changedTouches?.[0]?.clientX || 0) - swipeStartX;
    if (dx > 55) $('#hc-prev-btn')?.click();
    else if (dx < -55) advanceHc();
  }, { passive: true });

  $('#ob-back-5')?.addEventListener('click', () => {
    obState.qIdx = HC_QUESTIONS.length - 1;
    if (obDepth > 1) window.history.back();
    else showObStep(4, { historyMode: 'none' });
  });
  $('#ob-finish-btn')?.addEventListener('click', async () => {
    const err5 = $('#ob-err-5');
    err5?.classList.add('hidden');
    if (!$('#ob-consent-accepted')?.checked) {
      err5.textContent = 'Please agree to share your health details with Diksha to continue.';
      return err5.classList.remove('hidden');
    }
    const cleanMed = {};
    for (const k of [
      'underDoctorsCare', 'underDoctorsCareExplain', 'lastPhysicalExam',
      'exerciseStressTest', 'stressTestResult', 'regularMedications', 'regularMedicationsList',
      'recentlyHospitalized', 'recentlyHospitalizedExplain', 'smoke', 'pregnant',
      'alcoholOver3PerWeek', 'highStressLevel', 'moderatelyActive',
      'highBloodPressure', 'highCholesterol', 'diabetes',
      'familyHistoryPrior55', 'familyHeartAttack', 'familyStroke', 'familyHighBP',
      'physician', 'specialty', 'physicianAddress', 'physicianPhone',
    ]) {
      if (obState.medical[k] !== undefined) cleanMed[k] = obState.medical[k];
    }
    try {
      const res = await api(`/api/clients/${state.user.id}/onboarding`, {
        method: 'PUT',
        body: JSON.stringify({
          onboardingStep: 5,
          consentAccepted: true,
          consentPublic: Boolean($('#ob-consent-public')?.checked),
          medical: cleanMed,
        }),
      });
      let updatedClient = res.client;
      if (obRemChannel === 'push' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined') {
        try {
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
        } catch {}
      }
      const waOptIn = Boolean($('#ob-consent-whatsapp')?.checked) && Boolean(window.__dikshaWaRemindersAvailable);
      const finalChannel = waOptIn ? 'whatsapp' : obRemChannel;
      const waNum = updatedClient?.medical?.telephone || state.user?.medical?.telephone || '';
      const rpRes = await api(`/api/clients/${state.user.id}/reminder-preferences`, {
        method: 'PUT',
        body: JSON.stringify({
          channel: finalChannel,
          pushEnabled: finalChannel === 'push',
          emailEnabled: finalChannel === 'email',
          morningTime: $('#ob-rem-morning-time')?.value || '07:00',
          ...(waOptIn ? { whatsappOptIn: true, whatsappNumber: waNum } : {}),
        }),
      }).catch(() => null);
      if (rpRes?.client) updatedClient = rpRes.client;
      try { localStorage.removeItem(draftKey()); } catch {}
      state.user = updatedClient;
      closeObAll();
      renderClientDashboard();
      showToast('Health check saved', 'Your plan is ready (+100 XP earned).');
    } catch (err) {
      err5.textContent = err.message;
      err5.classList.remove('hidden');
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
      loadClientLeaderboardAndChallenges();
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
    openModalWithHistory('trophy-room-modal');
  });
  registerModalCloser('trophy-room-modal', () => closeModalWithHistory('trophy-room-modal'));
  $('#close-trophy-room')?.addEventListener('click', () => closeModalWithHistory('trophy-room-modal'));
  $('#trophy-room-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'trophy-room-modal') closeModalWithHistory('trophy-room-modal');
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

  registerModalCloser('badge-detail-modal', () => closeModalWithHistory('badge-detail-modal'));
  $('#close-badge-detail')?.addEventListener('click', () => closeModalWithHistory('badge-detail-modal'));
  $('#badge-detail-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'badge-detail-modal') closeModalWithHistory('badge-detail-modal');
  });
  $('#bd-share-btn')?.addEventListener('click', async () => {
    if (!state.selectedBadge || !state.user) return;
    const shareMod = await ensureShareCard();
    const alias = state.user.gamification?.displayAlias || state.user.medical?.name?.split(' ')[0] || 'Athlete';
    const statLine = state.user.gamification?.hideWeightNumbers
      ? `LEVEL ${state.user.gamification.level} · ${state.user.gamification.streakDays}-DAY STREAK`
      : `${state.user.gamification?.totalSessionsCompleted || 0} SESSIONS · ${state.user.gamification?.streakDays || 0}-DAY STREAK`;
    const fname = await shareMod.generateShareCardPng({
      alias,
      title: state.selectedBadge.name,
      subtitle: state.selectedBadge.description,
      statLine,
      badge: state.selectedBadge,
    });
    showToast('SHARE CARD READY', `Saved 1080×1350 B&W PNG: ${fname}`);
  });

  registerModalCloser('badge-unlock-overlay', () => closeModalWithHistory('badge-unlock-overlay'));
  $('#bu-close-btn')?.addEventListener('click', () => closeModalWithHistory('badge-unlock-overlay'));
  $('#bu-share-btn')?.addEventListener('click', async () => {
    if (!state.lastUnlockedBadge || !state.user) return;
    const shareMod = await ensureShareCard();
    await shareMod.generateShareCardPng({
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
      } catch {}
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

  registerModalCloser('level-up-overlay', () => closeModalWithHistory('level-up-overlay'));
  $('#lu-close-btn')?.addEventListener('click', () => closeModalWithHistory('level-up-overlay'));
  $('#lu-share-btn')?.addEventListener('click', async () => {
    if (!state.user) return;
    const shareMod = await ensureShareCard();
    await shareMod.generateShareCardPng({
      alias: state.user.gamification?.displayAlias || state.user.medical?.name?.split(' ')[0] || 'Athlete',
      title: `${$('#lu-level-num')?.textContent} · ${$('#lu-level-name')?.textContent}`,
      subtitle: 'Earned through steady consistency at Diksha Studio.',
      statLine: `${state.user.gamification?.xp || 0} XP · ${state.user.gamification?.streakDays || 0}-DAY STREAK`,
    });
    showToast('SHARE CARD READY', 'Saved 1080×1350 B&W PNG.');
  });

  const openRemSheet = () => {
    if (!state.user) return;
    const rp = state.user.reminderPreferences || {};
    const waAvail = Boolean(window.__dikshaWaRemindersAvailable);
    const channelSel = $('#rem-channel');
    if (channelSel) {
      const waOpt = channelSel.querySelector('option[value="whatsapp"]');
      if (waOpt) waOpt.classList.toggle('hidden', !waAvail);
      let ch = rp.channel || (rp.pushEnabled ? 'push' : rp.emailEnabled ? 'email' : 'none');
      if (ch === 'whatsapp' && !waAvail) ch = 'push';
      channelSel.value = ch;
    }
    const waPhone = rp.whatsappNumber || state.user.medical?.telephone || '';
    if ($('#rem-wa-number-label')) $('#rem-wa-number-label').textContent = waPhone || 'your phone';
    if ($('#rem-whatsapp-optin')) {
      $('#rem-whatsapp-optin').checked = Boolean(rp.whatsappOptInAt && !rp.whatsappOptOutAt);
    }
    $('#rem-whatsapp-optin-row')?.classList.toggle('hidden', !waAvail);
    if ($('#rem-pre-enabled')) $('#rem-pre-enabled').checked = Boolean(rp.preSessionEnabled);
    $('#rem-morning-time').value = rp.morningTime || '07:00';
    $('#rem-pre-min').value = String(rp.preSessionMin || 60);
    $('#rem-rest-nudge').checked = Boolean(rp.restDayNudge);
    $('#rem-streak-nudge').checked = Boolean(rp.streakNudge);
    $('#rem-quiet-start').value = rp.quietStart || '22:00';
    $('#rem-quiet-end').value = rp.quietEnd || '06:00';

    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.navigator.standalone;
    $('#ios-pwa-guide')?.classList.toggle('hidden', !isIos);
    openModalWithHistory('reminder-sheet-modal');
  };
  const closeRemSheet = () => closeModalWithHistory('reminder-sheet-modal');
  registerModalCloser('reminder-sheet-modal', closeRemSheet);
  $('#btn-open-reminder-sheet')?.addEventListener('click', openRemSheet);
  $('#me-open-reminders-btn')?.addEventListener('click', openRemSheet);
  $('#close-reminder-sheet')?.addEventListener('click', closeRemSheet);
  $('#reminder-sheet-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'reminder-sheet-modal') closeRemSheet();
  });

  $('#cd-resend-verify-btn')?.addEventListener('click', async () => {
    try {
      await api('/api/auth/resend-verification', { method: 'POST', body: JSON.stringify({}) });
      showToast('EMAIL SENT', 'Verification link sent. Check your inbox.');
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#cd-fix-email-toggle-btn')?.addEventListener('click', () => {
    $('#cd-fix-email-form')?.classList.toggle('hidden');
  });

  $('#cd-fix-email-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user) return;
    try {
      const email = ($('#cd-fix-email-input')?.value || '').trim();
      const res = await api(`/api/clients/${state.user.id}/email`, {
        method: 'PUT',
        body: JSON.stringify({ email }),
      });
      state.user = res.client;
      $('#cd-fix-email-form')?.classList.add('hidden');
      renderClientDashboard();
      showToast('EMAIL UPDATED', `Verification link sent to ${email}.`);
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#cd-push-dismiss-btn')?.addEventListener('click', () => {
    if (state.user) {
      try { localStorage.setItem(`diksha_push_banner_dismissed_${state.user.id}`, '1'); } catch {}
    }
    $('#cd-push-nudge-banner')?.classList.add('hidden');
  });

  $('#cd-push-use-email-btn')?.addEventListener('click', async () => {
    if (!state.user) return;
    try {
      const res = await api(`/api/clients/${state.user.id}/reminder-preferences`, {
        method: 'PUT',
        body: JSON.stringify({ channel: 'email', emailEnabled: true, pushEnabled: false }),
      });
      state.user = res.client;
      renderClientDashboard();
      showToast('REMINDERS UPDATED', 'Switched to email reminders.');
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#cd-push-enable-btn')?.addEventListener('click', async () => {
    if (!state.user) return;
    try {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        throw new Error('App notifications are not supported in this browser. Try Email instead.');
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notification permission denied.');
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await api('/api/push/vapid-public-key');
      if (!publicKey) throw new Error('Push is not configured on the server yet.');
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify(sub.toJSON()) });
      const res = await api(`/api/clients/${state.user.id}/reminder-preferences`, {
        method: 'PUT',
        body: JSON.stringify({ channel: 'push', pushEnabled: true }),
      });
      state.user = res.client;
      renderClientDashboard();
      showToast('NOTIFICATIONS ON', 'You will receive session alerts on this device.');
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });

  $('#btn-checklist-see-all')?.addEventListener('click', () => {
    state.checklistExpanded = !state.checklistExpanded;
    renderClientDashboard();
  });

  $('#log-today-fab')?.addEventListener('click', () => {
    const inp = $('#new-weight-input');
    inp?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => inp?.focus(), 200);
  });

  $$('#cd-inline-trophy-filters [data-inline-tf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.inlineTrophyFilter = btn.dataset.inlineTf || 'recent';
      $$('#cd-inline-trophy-filters [data-inline-tf]').forEach((b) => b.classList.toggle('active', b === btn));
      renderClientDashboard();
    });
  });

  $$('[data-ranks-seg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const seg = btn.dataset.ranksSeg === 'challenges' ? 'challenges' : 'board';
      state.ranksSegment = seg;
      $$('[data-ranks-seg]').forEach((b) => b.classList.toggle('active', b === btn));
      $('#ranks-pane-board')?.classList.toggle('hidden', seg !== 'board');
      $('#ranks-pane-challenges')?.classList.toggle('hidden', seg !== 'challenges');
    });
  });

  $('#btn-join-leaderboard-now')?.addEventListener('click', async () => {
    if (!state.user) return;
    try {
      const res = await api(`/api/clients/${state.user.id}`, {
        method: 'PUT',
        body: JSON.stringify({ leaderboardOptIn: true }),
      });
      state.user = res.client;
      renderClientDashboard();
      loadClientLeaderboardAndChallenges();
      showToast('Joined rankings', 'Your alias is now part of weekly consistency.');
    } catch (err) {
      showToast('Error', err.message);
    }
  });

  $$('.modal-backdrop').forEach((backdrop) => {
    const card = $('.modal-card', backdrop);
    if (!card) return;
    let startY = 0;
    card.addEventListener('touchstart', (e) => {
      if (card.scrollTop <= 0) startY = e.changedTouches?.[0]?.clientY || 0;
    }, { passive: true });
    card.addEventListener('touchend', (e) => {
      if (!startY) return;
      const dy = (e.changedTouches?.[0]?.clientY || 0) - startY;
      startY = 0;
      if (dy > 80) {
        const customClose = state.modalClosers.get(backdrop.id);
        if (customClose) customClose();
        else closeModalWithHistory(backdrop.id);
      }
    }, { passive: true });
  });

  $('#reminder-prefs-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user) return;
    try {
      const channel = $('#rem-channel')?.value || 'push';
      const waOptIn = Boolean($('#rem-whatsapp-optin')?.checked);
      if (channel === 'whatsapp' && !waOptIn) {
        showToast('OPT-IN REQUIRED', 'Please check the WhatsApp consent box to receive WhatsApp reminders.');
        return;
      }
      const pushWanted = channel === 'push';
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
          channel,
          pushEnabled: channel === 'push',
          emailEnabled: channel === 'email',
          whatsappOptIn: waOptIn,
          whatsappNumber: state.user.reminderPreferences?.whatsappNumber || state.user.medical?.telephone || '',
          morningTime: $('#rem-morning-time').value,
          preSessionEnabled: Boolean($('#rem-pre-enabled')?.checked),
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
      onAccountDeleted?.();
    } catch (err) {
      showToast('ERROR', err.message);
    }
  });
}
