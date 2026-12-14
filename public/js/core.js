export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const ASSET_VERSION = '12';

export const CLIENT_TAB_PATHS = {
  today: '/app',
  progress: '/app/progress',
  trophies: '/app/trophies',
  leaderboard: '/app/ranks',
  profile: '/app/me',
};

export const PATH_TO_CLIENT_TAB = {
  '/app': 'today',
  '/app/today': 'today',
  '/app/progress': 'progress',
  '/app/trophies': 'trophies',
  '/app/ranks': 'leaderboard',
  '/app/me': 'profile',
};

export const state = {
  csrfToken: '',
  role: null,
  user: null,
  dailyQuote: '',
  adminClients: [],
  selectedAdminClientId: null,
  weightChartClient: null,
  weightChartAdmin: null,
  clipAnimFrame: null,
  activeExerciseIdx: 0,
  todaySessionId: null,
  deferredInstallPrompt: null,
  trophyFilter: 'all',
  trophySort: 'default',
  selectedBadge: null,
  lastUnlockedBadge: null,
  lbBoard: 'week',
  lbLeague: 'all',
  checklistExpanded: false,
  inlineTrophyFilter: 'recent',
  ranksSegment: 'board',
  renderedSigs: {},
  activeView: 'portfolio',
  activeClientTab: 'today',
  activeAuthTab: 'login',
  landingScrollY: 0,
  postAuthRedirect: null,
  modalClosers: new Map(),
};

export function $(sel, root = document) {
  return root.querySelector(sel);
}

export function $$(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getCookie(name) {
  const prefix = `${name}=`;
  for (const part of document.cookie.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return '';
}

export function parseRouteLocation(loc = window.location) {
  const path = String(loc.pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(loc.search || '');
  const qView = params.get('view');
  const qTab = params.get('tab');

  if (path === '/login') return { view: 'auth', authTab: 'login', tab: 'today' };
  if (path === '/join' || path === '/signup') return { view: 'auth', authTab: 'signup', tab: 'today' };
  if (path === '/verify-email') return { view: 'auth', authTab: 'verify', tab: 'today' };
  if (path === '/reset-password') return { view: 'auth', authTab: 'reset', tab: 'today' };
  if (path === '/admin') return { view: 'admin', authTab: 'login', tab: 'today' };
  if (path === '/app' || path.startsWith('/app/')) {
    const mapped = PATH_TO_CLIENT_TAB[path] || 'today';
    return { view: 'client', tab: mapped, authTab: 'login' };
  }

  if (qView === 'admin') return { view: 'admin', authTab: 'login', tab: 'today' };
  if (qView === 'auth') return { view: 'auth', authTab: params.get('auth') === 'signup' ? 'signup' : 'login', tab: 'today' };
  if (qView === 'client') {
    const valid = ['today', 'progress', 'trophies', 'leaderboard', 'profile'];
    return { view: 'client', tab: valid.includes(qTab) ? qTab : 'today', authTab: 'login' };
  }
  return { view: 'portfolio', tab: 'today', authTab: 'login' };
}

export function urlForRoute({ view, tab, authTab } = {}) {
  if (view === 'auth') {
    if (authTab === 'signup') return '/join';
    if (authTab === 'verify') return `/verify-email${window.location.search || ''}`;
    if (authTab === 'reset') return `/reset-password${window.location.search || ''}`;
    return '/login';
  }
  if (view === 'client') return CLIENT_TAB_PATHS[tab] || '/app';
  if (view === 'admin') return '/admin';
  return '/';
}

export function currentHistoryBase() {
  return {
    view: state.activeView || 'portfolio',
    tab: state.activeClientTab || 'today',
    authTab: state.activeAuthTab || 'login',
  };
}

export function syncHistory({ view, tab, authTab, modal = null, step = null }, { push = true, replace = false } = {}) {
  if (!push && !replace) return;
  const base = {
    view: view || state.activeView || 'portfolio',
    tab: tab || state.activeClientTab || 'today',
    authTab: authTab || state.activeAuthTab || 'login',
    modal,
    step,
  };
  const targetUrl = modal ? (window.location.pathname + window.location.search) : urlForRoute(base);
  const cur = window.history.state || {};
  if (replace) {
    window.history.replaceState(base, '', targetUrl);
    return;
  }
  if (
    !modal &&
    cur.view === base.view &&
    cur.tab === base.tab &&
    cur.authTab === base.authTab &&
    !cur.modal &&
    window.location.pathname === targetUrl
  ) {
    return;
  }
  window.history.pushState(base, '', targetUrl);
}

export function registerModalCloser(modalId, closeFn) {
  state.modalClosers.set(modalId, closeFn);
}

export function openModalWithHistory(modalId, extra = {}) {
  const el = document.getElementById(modalId);
  if (el) el.classList.remove('hidden');
  const base = currentHistoryBase();
  const nextState = { ...base, modal: modalId, ...extra };
  const cur = window.history.state || {};
  if (cur.modal === modalId && cur.step === extra.step) return;
  window.history.pushState(nextState, '', window.location.pathname + window.location.search);
}

export function closeModalDomOnly(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.add('hidden');
}

export function closeModalWithHistory(modalId) {
  closeModalDomOnly(modalId);
  if (window.history.state?.modal === modalId) {
    window.history.back();
  }
}

export async function api(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = state.csrfToken || getCookie('diksha_csrf');
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  const res = await fetch(url, { ...options, method, headers, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function showToast(title, message, duration = 2600) {
  const stack = $('#toast-stack');
  if (!stack) return;
  while (stack.children.length >= 2) {
    stack.firstElementChild?.remove();
  }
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

export function transitionUi(fn) {
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduced && typeof document.startViewTransition === 'function') {
    document.startViewTransition(fn);
  } else {
    fn();
  }
}

let appStylesPromise = null;
export function ensureAppStyles() {
  const existing = document.querySelector('link[data-app-styles="1"]');
  if (existing) {
    if (existing.sheet) return Promise.resolve();
    return new Promise((resolve) => {
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', resolve, { once: true });
    });
  }
  if (appStylesPromise) return appStylesPromise;
  appStylesPromise = new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `/styles-app.css?v=${ASSET_VERSION}`;
    link.dataset.appStyles = '1';
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', resolve, { once: true });
    document.head.appendChild(link);
  });
  return appStylesPromise;
}

let shareCardPromise = null;
export function ensureShareCard() {
  if (window.DikshaShareCard) return Promise.resolve(window.DikshaShareCard);
  if (shareCardPromise) return shareCardPromise;
  shareCardPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `/share-card.js?v=${ASSET_VERSION}`;
    s.async = true;
    s.addEventListener('load', () => resolve(window.DikshaShareCard), { once: true });
    s.addEventListener('error', reject, { once: true });
    document.head.appendChild(s);
  });
  return shareCardPromise;
}

export async function registerPwaWorker() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('/service-worker.js');
    } catch {
      // SW unsupported in this context
    }
  }
}

export function initRumBeacon() {
  if (typeof PerformanceObserver === 'undefined') return;
  const metrics = {};
  const route = window.location.pathname || '/';
  let sent = false;

  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) metrics.lcp = Math.round(last.startTime);
    });
    lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {}

  try {
    let clsVal = 0;
    const clsObs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) clsVal += e.value || 0;
      }
      metrics.cls = Number(clsVal.toFixed(4));
    });
    clsObs.observe({ type: 'layout-shift', buffered: true });
  } catch {}

  try {
    let maxInp = 0;
    const inpObs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration > maxInp) maxInp = e.duration;
      }
      if (maxInp > 0) metrics.inp = Math.round(maxInp);
    });
    inpObs.observe({ type: 'event', buffered: true, durationThreshold: 16 });
  } catch {}

  const flush = () => {
    if (sent || !Object.keys(metrics).length) return;
    sent = true;
    const payload = JSON.stringify({
      route,
      tier: document.documentElement.dataset.motion || 'unknown',
      ...metrics,
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/rum', new Blob([payload], { type: 'application/json' }));
    }
  };

  window.addEventListener('pagehide', flush, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

export function initDialogFocusTrap() {
  document.addEventListener('keydown', (e) => {
    const dialogs = $$('[role="dialog"]:not(.hidden)');
    const topDialog = dialogs[dialogs.length - 1];
    if (!topDialog) return;

    if (e.key === 'Escape') {
      const customClose = state.modalClosers.get(topDialog.id);
      if (customClose) customClose();
      else closeModalWithHistory(topDialog.id);
      return;
    }
    if (e.key === 'Tab') {
      const focusable = $$(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        topDialog
      ).filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}
