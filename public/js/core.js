export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const ASSET_VERSION = '5';

export const state = {
  csrfToken: '',
  role: null,
  user: null,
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
    throw new Error(data.error || `Request failed (${res.status})`);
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
      topDialog.classList.add('hidden');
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
