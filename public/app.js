import {
  $,
  $$,
  ASSET_VERSION,
  api,
  closeModalDomOnly,
  ensureAppStyles,
  getCookie,
  initDialogFocusTrap,
  initRumBeacon,
  parseRouteLocation,
  registerPwaWorker,
  showToast,
  state,
  syncHistory,
  transitionUi,
} from './js/core.js?v=12';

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
    authMod.initAuth({
      onAuthenticated: handleAuthenticated,
      onBackHome: () => {
        ensureLanding();
        setView('portfolio', { replace: true });
      },
    });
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

function setView(viewName, { push = true, replace = false, tab = null, authTab = null, fromPop = false } = {}) {
  delete document.documentElement.dataset.bootView;

  if (state.activeView === 'portfolio' && viewName !== 'portfolio') {
    state.landingScrollY = window.scrollY;
  }
  state.activeView = viewName;
  if (viewName === 'portfolio') state.sawPortfolio = true;
  if (tab) state.activeClientTab = tab;
  if (authTab) state.activeAuthTab = authTab;

  transitionUi(() => {
    $$('.view').forEach((v) => v.classList.add('hidden'));
    const target = $(`#view-${viewName}`);
    if (target) target.classList.remove('hidden');

    $$('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.viewTarget === viewName);
    });
    if (!fromPop) landingMod?.setMobileMenuOpen(false, { withHistory: false });
    if (viewName === 'client' && clientMod) {
      clientMod.setClientTab(state.activeClientTab, { push: false });
    }
    if (viewName === 'auth' && authMod) {
      authMod.setAuthTab(state.activeAuthTab, { push: false });
    }
    updateStickyCtaVisibility();
  });

  syncHistory(
    { view: viewName, tab: state.activeClientTab, authTab: state.activeAuthTab },
    { push, replace }
  );

  if (viewName === 'portfolio' && fromPop) {
    window.scrollTo({ top: state.landingScrollY || 0, behavior: 'instant' });
  } else if (!fromPop) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  if (viewName === 'portfolio' && window.DikshaMotion) {
    setTimeout(() => window.DikshaMotion.refresh(), 60);
  }
}

async function handleAuthenticated(role, opts = {}) {
  updateTopbarAuth();
  const redirect = state.postAuthRedirect;
  state.postAuthRedirect = null;

  if (role === 'admin') {
    const [adm, list] = await Promise.all([ensureAdmin(), api('/api/admin/clients')]);
    state.adminClients = list.clients || [];
    adm.renderAdminDashboard();
    await adm.loadAdminLeads();
    setView('admin', { push: false, replace: true });
    if (window.location.hash === '#leads') adm.setAdminTab('leads');
    showToast('WELCOME DIKSHA', 'Loaded client roster & audit-logged admin session.');
  } else {
    const cl = await ensureClient();
    cl.renderClientDashboard();
    const targetTab = redirect?.view === 'client' && redirect.tab ? redirect.tab : 'today';
    setView('client', { push: false, replace: true, tab: targetTab });
    if (opts.justSignedUp) {
      cl.openOnboardingWizard?.();
      showToast('Account created', 'Complete steps 2–5 to personalize your plan.');
    }
  }
}

async function handleLogout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  state.csrfToken = '';
  state.role = null;
  state.user = null;
  state.postAuthRedirect = null;
  clientMod?.stopClipAnimation();
  updateTopbarAuth();
  const lMod = await ensureLanding();
  setView('portfolio', { push: false, replace: true });
  lMod.loadPublicShowcase();
  showToast('SIGNED OUT', 'Your session has ended safely.');
}

async function handleAccountDeleted() {
  state.csrfToken = '';
  state.role = null;
  state.user = null;
  state.postAuthRedirect = null;
  clientMod?.stopClipAnimation();
  updateTopbarAuth();
  const lMod = await ensureLanding();
  setView('portfolio', { push: false, replace: true });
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
    return me;
  } catch {
    state.user = null;
    state.role = null;
    updateTopbarAuth();
    return null;
  }
}

async function handlePopState(e) {
  const pop = e.state && e.state.view ? e.state : parseRouteLocation(window.location);

  landingMod?.setMobileMenuOpen(pop.modal === 'mobile-nav-sheet', { withHistory: false });
  clientMod?.syncOnboardingHistoryState(pop);

  for (const modalId of [
    'badge-detail-modal',
    'trophy-room-modal',
    'reminder-sheet-modal',
    'badge-unlock-overlay',
    'level-up-overlay',
  ]) {
    if (pop.modal === modalId) {
      document.getElementById(modalId)?.classList.remove('hidden');
    } else {
      closeModalDomOnly(modalId);
    }
  }

  let nextView = pop.view || 'portfolio';
  if ((nextView === 'client' || nextView === 'admin') && !state.user) {
    state.postAuthRedirect = { view: nextView, tab: pop.tab || 'today' };
    await ensureAuth();
    setView('auth', { push: false, replace: true, authTab: 'login', fromPop: true });
    return;
  }

  if (nextView === 'auth' && state.user) {
    nextView = state.role === 'admin' ? 'admin' : 'client';
  }

  if (nextView === 'portfolio') {
    const lMod = await ensureLanding();
    if (!$('#daily-quote-text')?.textContent?.trim()) lMod.loadPublicShowcase();
  } else if (nextView === 'auth') {
    await ensureAuth();
  } else if (nextView === 'client') {
    const cl = await ensureClient();
    cl.renderClientDashboard();
  } else if (nextView === 'admin') {
    const adm = await ensureAdmin();
    adm.renderAdminDashboard();
  }

  setView(nextView, {
    push: false,
    replace: false,
    tab: pop.tab || 'today',
    authTab: pop.authTab || 'login',
    fromPop: true,
  });
}

function wireGlobalRouting() {
  window.addEventListener('popstate', handlePopState);

  document.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-view-target]');
    if (target) {
      e.preventDefault();
      const viewName = target.dataset.viewTarget;
      if (viewName === 'auth') {
        const aMod = await ensureAuth();
        const nextAuthTab = target.dataset.authTab || 'login';
        aMod.setAuthTab(nextAuthTab, { push: false });
        setView('auth', { push: true, authTab: nextAuthTab });
        return;
      }
      if (viewName === 'client') {
        if (!state.user) {
          state.postAuthRedirect = { view: 'client', tab: 'today' };
          await ensureAuth();
          setView('auth', { push: true, authTab: 'login' });
          return;
        }
        const cl = await ensureClient();
        cl.renderClientDashboard();
        setView('client', { push: true, tab: state.activeClientTab || 'today' });
        return;
      }
      if (viewName === 'admin') {
        if (!state.user || state.role !== 'admin') {
          state.postAuthRedirect = { view: 'admin' };
          await ensureAuth();
          setView('auth', { push: true, authTab: 'login' });
          return;
        }
        const adm = await ensureAdmin();
        adm.renderAdminDashboard();
        setView('admin', { push: true });
        return;
      }
      await ensureLanding();
      setView(viewName, { push: true });
      return;
    }

    const tabBtn = e.target.closest('[data-auth-tab]');
    if (tabBtn && !tabBtn.dataset.viewTarget) {
      const aMod = await ensureAuth();
      aMod.setAuthTab(tabBtn.dataset.authTab, { push: true });
      return;
    }

    const cTabBtn = e.target.closest('[data-client-tab]');
    if (cTabBtn && clientMod) {
      clientMod.setClientTab(cTabBtn.dataset.clientTab, { push: true });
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
      adm.renderAdminDashboard();
      setView('admin', { push: true });
    } else {
      const cl = await ensureClient();
      cl.renderClientDashboard();
      setView('client', { push: true, tab: state.activeClientTab || 'today' });
    }
  });

  $('#topbar-logout-btn')?.addEventListener('click', handleLogout);
}

window.addEventListener('DOMContentLoaded', async () => {
  if ('scrollRestoration' in window.history) {
    window.history.scrollRestoration = 'manual';
  }
  registerPwaWorker();
  initDialogFocusTrap();
  initRumBeacon();
  wireGlobalRouting();

  const initialRoute = parseRouteLocation(window.location);
  const params = new URLSearchParams(window.location.search);
  const reschedId = params.get('reschedule');
  const wantsClient = initialRoute.view === 'client';
  const wantsAdmin = initialRoute.view === 'admin';
  const wantsAuth = initialRoute.view === 'auth';
  const hasSessionHint = Boolean(getCookie('diksha_csrf'));

  if (wantsClient || wantsAdmin || hasSessionHint) {
    const preloadPromise = wantsAdmin ? ensureAdmin() : ensureClient();
    const [ , me ] = await Promise.all([preloadPromise, restoreSession()]);

    const wantsVerifyOrReset = initialRoute.view === 'auth' && ['verify', 'reset'].includes(initialRoute.authTab);
    if (wantsVerifyOrReset) {
      const aMod = await ensureAuth();
      aMod.setAuthTab(initialRoute.authTab, { push: false });
      setView('auth', { push: false, replace: true, authTab: initialRoute.authTab });
      return;
    }

    if (me && me.role === 'admin' && (wantsAdmin || wantsAuth || (!wantsClient && hasSessionHint))) {
      const [adm, list] = await Promise.all([ensureAdmin(), api('/api/admin/clients')]);
      state.adminClients = list.clients || [];
      adm.renderAdminDashboard();
      await adm.loadAdminLeads();
      setView('admin', { push: false, replace: true });
      if (window.location.hash === '#leads') adm.setAdminTab('leads');
      return;
    }

    if (me && me.role === 'client' && (wantsClient || wantsAuth)) {
      const cl = await ensureClient();
      cl.renderClientDashboard();
      setView('client', { push: false, replace: true, tab: initialRoute.tab || 'today' });
      if (reschedId && state.user) {
        await api(`/api/clients/${state.user.id}/sessions/${encodeURIComponent(reschedId)}/reschedule-request`, {
          method: 'POST',
          body: JSON.stringify({ note: 'Client tapped reschedule from reminder' }),
        }).catch(() => {});
        showToast('RESCHEDULE REQUESTED', 'Diksha has been notified to move this session.');
      }
      return;
    }

    if (!me && (wantsClient || wantsAdmin)) {
      state.postAuthRedirect = initialRoute;
      const aMod = await ensureAuth();
      aMod.setAuthTab('login', { push: false });
      setView('auth', { push: false, replace: true, authTab: 'login' });
      return;
    }
  }

  if (wantsAuth && !state.user) {
    const aMod = await ensureAuth();
    aMod.setAuthTab(initialRoute.authTab, { push: false });
    setView('auth', { push: false, replace: true, authTab: initialRoute.authTab });
    return;
  }

  const lMod = await ensureLanding();
  syncHistory({ view: 'portfolio' }, { push: false, replace: true });
  lMod.loadPublicShowcase();
});
