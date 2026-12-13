import {
  $,
  $$,
  ASSET_VERSION,
  api,
  ensureAppStyles,
  getCookie,
  initDialogFocusTrap,
  initRumBeacon,
  registerPwaWorker,
  showToast,
  state,
  transitionUi,
} from './js/core.js';

let landingMod = null;
let authMod = null;
let clientMod = null;
let adminMod = null;

function updateStickyCtaVisibility() {
  const bar = $('#mobile-sticky-cta');
  if (!bar) return;
  const onPortfolio = !$('#view-portfolio')?.classList.contains('hidden');
  bar.classList.toggle('hidden', !onPortfolio || Boolean(state.user));
}

function updateTopbarAuth() {
  const navAuth = $('#nav-auth-btn');
  const navClient = $('#nav-client-btn');
  const navAdmin = $('#nav-admin-btn');
  const pill = $('#topbar-user-pill');
  const logoutBtn = $('#topbar-logout-btn');
  const signInBtn = $('#topbar-signin-btn');

  const sJoin = $('#sheet-join-btn');
  const sSignIn = $('#sheet-signin-btn');
  const sClient = $('#sheet-client-btn');
  const sAdmin = $('#sheet-admin-btn');
  const sLogout = $('#sheet-logout-btn');

  if (!state.user) {
    navAuth?.classList.remove('hidden');
    signInBtn?.classList.remove('hidden');
    navClient?.classList.add('hidden');
    navAdmin?.classList.add('hidden');
    pill?.classList.add('hidden');
    logoutBtn?.classList.add('hidden');
    sJoin?.classList.remove('hidden');
    sSignIn?.classList.remove('hidden');
    sClient?.classList.add('hidden');
    sAdmin?.classList.add('hidden');
    sLogout?.classList.add('hidden');
    updateStickyCtaVisibility();
    return;
  }

  navAuth?.classList.add('hidden');
  signInBtn?.classList.add('hidden');
  logoutBtn?.classList.remove('hidden');
  pill?.classList.remove('hidden');
  sJoin?.classList.add('hidden');
  sSignIn?.classList.add('hidden');
  sLogout?.classList.remove('hidden');

  if (state.role === 'admin') {
    navAdmin?.classList.remove('hidden');
    navClient?.classList.add('hidden');
    sAdmin?.classList.remove('hidden');
    sClient?.classList.add('hidden');
    if (pill) pill.textContent = 'Admin · Diksha';
  } else {
    navClient?.classList.remove('hidden');
    navAdmin?.classList.add('hidden');
    sClient?.classList.remove('hidden');
    sAdmin?.classList.add('hidden');
    if (pill) pill.textContent = (state.user.medical?.name || state.user.email).split(' ')[0];
  }
  updateStickyCtaVisibility();
}

async function ensureLanding() {
  if (!landingMod) {
    landingMod = await import(`./js/landing.js?v=${ASSET_VERSION}`);
    landingMod.initLanding({ onLogout: handleLogout });
  }
  return landingMod;
}

async function ensureAuth() {
  if (!authMod) {
    authMod = await import(`./js/auth.js?v=${ASSET_VERSION}`);
    authMod.initAuth({ onAuthenticated: handleAuthenticated });
  }
  return authMod;
}

async function ensureClient() {
  await ensureAppStyles();
  if (!clientMod) {
    clientMod = await import(`./js/client-app.js?v=${ASSET_VERSION}`);
    clientMod.initClientApp({ onAccountDeleted: handleAccountDeleted });
  }
  return clientMod;
}

async function ensureAdmin() {
  await ensureAppStyles();
  if (!adminMod) {
    adminMod = await import(`./js/admin-app.js?v=${ASSET_VERSION}`);
    adminMod.initAdminApp();
  }
  return adminMod;
}

function setView(viewName) {
  delete document.documentElement.dataset.bootView;
  transitionUi(() => {
    $$('.view').forEach((v) => v.classList.add('hidden'));
    const target = $(`#view-${viewName}`);
    if (target) target.classList.remove('hidden');

    $$('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.viewTarget === viewName);
    });
    landingMod?.setMobileMenuOpen(false);
    updateStickyCtaVisibility();
  });

  window.scrollTo({ top: 0, behavior: 'instant' });
  if (viewName === 'portfolio' && window.DikshaMotion) {
    setTimeout(() => window.DikshaMotion.refresh(), 60);
  }
}

async function handleAuthenticated(role, opts = {}) {
  updateTopbarAuth();
  if (role === 'admin') {
    const [adm, list] = await Promise.all([ensureAdmin(), api('/api/admin/clients')]);
    state.adminClients = list.clients || [];
    adm.renderAdminDashboard();
    setView('admin');
    showToast('WELCOME DIKSHA', 'Loaded client roster & audit-logged admin session.');
  } else {
    const cl = await ensureClient();
    cl.renderClientDashboard();
    setView('client');
    if (opts.justSignedUp) {
      showToast('Account created', 'Tap Continue on Today to finish your 2-minute health check.');
    }
  }
}

async function handleLogout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.csrfToken = '';
  state.role = null;
  state.user = null;
  clientMod?.stopClipAnimation();
  updateTopbarAuth();
  await ensureLanding();
  setView('portfolio');
  showToast('SIGNED OUT', 'Your session has ended safely.');
}

async function handleAccountDeleted() {
  state.csrfToken = '';
  state.role = null;
  state.user = null;
  clientMod?.stopClipAnimation();
  updateTopbarAuth();
  const lMod = await ensureLanding();
  setView('portfolio');
  lMod.loadPublicShowcase();
  showToast('ACCOUNT DELETED', 'Your personal, medical, and showcase records have been permanently erased.');
}

async function restoreSession() {
  try {
    const me = await api('/api/me');
    state.csrfToken = me.csrfToken || getCookie('diksha_csrf');
    state.role = me.role;
    state.user = me.user;
    if (me.quote?.text) state.dailyQuote = me.quote.text;
    updateTopbarAuth();
    if (me.role === 'admin') {
      const [adm, list] = await Promise.all([ensureAdmin(), api('/api/admin/clients')]);
      state.adminClients = list.clients || [];
      adm.renderAdminDashboard();
      setView('admin');
    } else {
      const cl = await ensureClient();
      cl.renderClientDashboard();
      setView('client');
    }
  } catch {
    state.user = null;
    state.role = null;
    updateTopbarAuth();
  }
}

function wireGlobalRouting() {
  document.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-view-target]');
    if (target) {
      const viewName = target.dataset.viewTarget;
      if (viewName === 'auth') {
        const aMod = await ensureAuth();
        if (target.dataset.authTab) aMod.setAuthTab(target.dataset.authTab);
        setView('auth');
        return;
      }
      if (viewName === 'client') {
        const cl = await ensureClient();
        setView('client');
        cl.renderClientDashboard();
        return;
      }
      if (viewName === 'admin') {
        const adm = await ensureAdmin();
        setView('admin');
        adm.renderAdminDashboard();
        return;
      }
      setView(viewName);
      return;
    }

    const tabBtn = e.target.closest('[data-auth-tab]');
    if (tabBtn && !tabBtn.dataset.viewTarget) {
      const aMod = await ensureAuth();
      aMod.setAuthTab(tabBtn.dataset.authTab);
      return;
    }

    const cTabBtn = e.target.closest('[data-client-tab]');
    if (cTabBtn && clientMod) {
      clientMod.setClientTab(cTabBtn.dataset.clientTab);
      return;
    }

    const insBtn = e.target.closest('[data-inspector-tab]');
    if (insBtn) {
      const pane = insBtn.dataset.inspectorTab;
      $$('[data-inspector-tab]').forEach((b) => b.classList.toggle('active', b === insBtn));
      $$('.inspector-pane').forEach((p) => p.classList.add('hidden'));
      $(`#ins-pane-${pane}`)?.classList.remove('hidden');
    }
  });

  $('#topbar-user-pill')?.addEventListener('click', async () => {
    if (!state.user) return;
    if (state.role === 'admin') {
      const adm = await ensureAdmin();
      setView('admin');
      adm.renderAdminDashboard();
    } else {
      const cl = await ensureClient();
      setView('client');
      cl.renderClientDashboard();
    }
  });

  $('#topbar-logout-btn')?.addEventListener('click', handleLogout);
}

window.addEventListener('DOMContentLoaded', async () => {
  registerPwaWorker();
  initDialogFocusTrap();
  initRumBeacon();
  wireGlobalRouting();

  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  const tabParam = params.get('tab');
  const reschedId = params.get('reschedule');

  const wantsClient = path === '/app' || viewParam === 'client';
  const wantsAdmin = path === '/admin' || viewParam === 'admin';
  const wantsAuth = path === '/login' || path === '/signup' || viewParam === 'auth';
  const hasSessionHint = Boolean(getCookie('diksha_csrf'));

  if (wantsClient || wantsAdmin || hasSessionHint) {
    // Load target app module + styles in parallel with session restore, zero landing waterfall
    const preloadPromise = wantsAdmin ? ensureAdmin() : ensureClient();
    await Promise.all([preloadPromise, restoreSession()]);

    if ((wantsClient || state.role === 'client') && state.role === 'client') {
      setView('client');
      clientMod?.renderClientDashboard();
      if (tabParam) clientMod?.setClientTab(tabParam);
      if (reschedId && state.user) {
        await api(`/api/clients/${state.user.id}/sessions/${encodeURIComponent(reschedId)}/reschedule-request`, {
          method: 'POST',
          body: JSON.stringify({ note: 'Client tapped reschedule from reminder' }),
        }).catch(() => {});
        showToast('RESCHEDULE REQUESTED', 'Diksha has been notified to move this session.');
      }
      return;
    }

    if (wantsAdmin && state.role === 'admin') {
      setView('admin');
      adminMod?.renderAdminDashboard();
      return;
    }

    if (!state.user && (wantsClient || wantsAdmin)) {
      const aMod = await ensureAuth();
      aMod.setAuthTab('login');
      setView('auth');
      return;
    }
  }

  if (wantsAuth && !state.user) {
    const aMod = await ensureAuth();
    aMod.setAuthTab(path === '/signup' ? 'signup' : 'login');
    setView('auth');
    return;
  }

  const lMod = await ensureLanding();
  lMod.loadPublicShowcase();
});
