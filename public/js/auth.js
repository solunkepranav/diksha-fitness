import { $, api, getCookie, showToast, state, syncHistory } from './core.js?v=7';

let authWired = false;

export function setAuthTab(tabName, { push = false, replace = false } = {}) {
  const normalized = tabName === 'signup' ? 'signup' : 'login';
  state.activeAuthTab = normalized;
  $('#tab-login-btn')?.classList.toggle('active', normalized === 'login');
  $('#tab-signup-btn')?.classList.toggle('active', normalized === 'signup');
  $('#panel-login')?.classList.toggle('hidden', normalized !== 'login');
  $('#panel-signup')?.classList.toggle('hidden', normalized !== 'signup');
  if (state.activeView === 'auth' && (push || replace)) {
    syncHistory({ view: 'auth', authTab: normalized }, { push, replace });
  }
}

export function initAuth({ onAuthenticated, onBackHome }) {
  if (authWired) return;
  authWired = true;

  $('#auth-back-btn')?.addEventListener('click', () => {
    if (state.sawPortfolio && window.history.length > 1) {
      window.history.back();
    } else {
      onBackHome?.();
    }
  });

  $('#login-pw-toggle')?.addEventListener('click', () => {
    const inp = $('#login-password');
    const btn = $('#login-pw-toggle');
    if (!inp || !btn) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Hide' : 'Show';
  });

  $('#open-forgot-pw-btn')?.addEventListener('click', () => {
    $('#forgot-pw-form')?.classList.remove('hidden');
    $('#forgot-email')?.focus();
  });
  $('#cancel-forgot-pw-btn')?.addEventListener('click', () => {
    $('#forgot-pw-form')?.classList.add('hidden');
  });
  $('#forgot-pw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/request-password-reset', {
        method: 'POST',
        body: JSON.stringify({ email: $('#forgot-email').value }),
      });
      $('#forgot-pw-form')?.classList.add('hidden');
      e.target.reset();
      showToast('Check your email', 'If an account exists, reset instructions have been issued.');
    } catch (err) {
      showToast('Error', err.message);
    }
  });

  $('#login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: $('#login-email').value,
          password: $('#login-password').value,
        }),
      });
      state.csrfToken = res.csrfToken || getCookie('diksha_csrf');
      state.role = res.role;
      state.user = res.user;
      await onAuthenticated(res.role);
    } catch (err) {
      showToast('SIGN IN FAILED', err.message);
    }
  });

  $('#su-pw-toggle')?.addEventListener('click', () => {
    const inp = $('#su-password');
    const btn = $('#su-pw-toggle');
    if (!inp || !btn) return;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.textContent = show ? 'Hide' : 'Show';
  });

  const DRAFT_PRE_KEY = 'diksha_onboard_pre';
  try {
    const pre = JSON.parse(localStorage.getItem(DRAFT_PRE_KEY) || '{}');
    if (pre.name && $('#su-name') && !$('#su-name').value) $('#su-name').value = pre.name;
    if (pre.email && $('#su-email') && !$('#su-email').value) $('#su-email').value = pre.email;
  } catch {}

  [$('#su-name'), $('#su-email')].forEach((el) => {
    el?.addEventListener('input', () => {
      try {
        localStorage.setItem(
          DRAFT_PRE_KEY,
          JSON.stringify({ name: $('#su-name')?.value || '', email: $('#su-email')?.value || '' })
        );
      } catch {}
    });
  });

  $('#su-password')?.addEventListener('input', (e) => {
    const val = String(e.target.value || '');
    const hint = $('#su-pw-strength');
    if (!hint) return;
    if (val.length < 10) {
      hint.textContent = `Use at least 10 characters (${10 - val.length} more).`;
    } else if (/[A-Z]/.test(val) && /\d/.test(val) && /[^A-Za-z0-9]/.test(val)) {
      hint.textContent = 'Strong password.';
    } else {
      hint.textContent = 'Good length — mix numbers or symbols for extra strength.';
    }
  });

  $('#signup-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#su-inline-error');
    const showErr = (msg) => {
      if (!errEl) return showToast('Sign up error', msg);
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    };
    errEl?.classList.add('hidden');

    const name = String($('#su-name')?.value || '').trim();
    const email = String($('#su-email')?.value || '').trim();
    const password = String($('#su-password')?.value || '');
    if (name.length < 2) return showErr('Please enter your full name.');
    if (!email.includes('@')) return showErr('Please enter a valid email address.');
    if (password.length < 10) return showErr('Password must be at least 10 characters.');

    try {
      const res = await api('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          quickSignup: true,
          name,
          email,
          password,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
        }),
      });
      try { localStorage.removeItem(DRAFT_PRE_KEY); } catch {}
      state.csrfToken = res.csrfToken || getCookie('diksha_csrf');
      state.role = 'client';
      state.user = res.user;
      await onAuthenticated('client', { justSignedUp: true });
    } catch (err) {
      showErr(err.message);
    }
  });
}
