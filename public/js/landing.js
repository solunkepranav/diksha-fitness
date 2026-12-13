import {
  $,
  api,
  closeModalDomOnly,
  closeModalWithHistory,
  escapeHtml,
  openModalWithHistory,
  registerModalCloser,
  showToast,
} from './core.js?v=7';

let landingWired = false;

export function setMobileMenuOpen(open, { withHistory = true } = {}) {
  const sheet = $('#mobile-nav-sheet');
  const btn = $('#mobile-menu-btn');
  if (!sheet) return;
  if (open) {
    if (withHistory) openModalWithHistory('mobile-nav-sheet');
    else sheet.classList.remove('hidden');
  } else {
    if (withHistory) closeModalWithHistory('mobile-nav-sheet');
    else closeModalDomOnly('mobile-nav-sheet');
  }
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

export async function loadPublicShowcase() {
  try {
    const data = await api('/api/public/showcase');
    if (data.quote) {
      const dateEl = $('#daily-quote-date');
      if (dateEl) dateEl.textContent = data.quote.date;
      const dq = $('#daily-quote-text');
      if (dq) dq.textContent = `“${data.quote.text}”`;
      const da = $('#daily-quote-author');
      if (da) da.textContent = `— ${data.quote.author}`;
      const cdQuote = $('#cd-daily-quote');
      if (cdQuote) cdQuote.textContent = `“${data.quote.text}”`;
    }

    const waDigits = String(data.trainerWhatsapp || '').replace(/[^\d]/g, '');
    [$('#whatsapp-cta-btn'), $('#mobile-sticky-wa')].forEach((el) => {
      if (!el) return;
      if (waDigits) {
        el.href = `https://wa.me/${waDigits}?text=${encodeURIComponent('Hi Diksha, I would like to start coaching.')}`;
        el.target = '_blank';
        el.rel = 'noopener noreferrer';
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
        el.removeAttribute('href');
        el.removeAttribute('target');
      }
    });

    const stories = (data.transformations || []).filter((s) => !s.sample);
    const section = $('#public-results-section');
    const grid = $('#public-showcase-grid');
    if (!section || !grid) return;

    if (!stories.length) {
      section.classList.add('hidden');
      grid.innerHTML = '';
      return;
    }

    section.classList.remove('hidden');
    grid.innerHTML = '';
    for (const s of stories) {
      const startW = Number(s.startingWeight || 0);
      const nowW = Number(s.endingWeight || startW);
      const targetW = Number(s.targetWeight || nowW);
      const span = Math.abs(startW - targetW);
      const dir = startW >= targetW ? 1 : -1;
      const delta = Math.max(0, (nowW - startW) * -dir);
      const pct = span > 0 ? Math.min(100, Math.max(8, Math.round((delta / span) * 100))) : 100;

      const card = document.createElement('article');
      card.className = 'result-card';
      card.innerHTML = `
        <div class="result-card-head">
          <strong>${escapeHtml(s.firstNameInitial)} · ${s.durationMonths} months</strong>
          ${s.sample ? '<span class="sample-pill">Sample story</span>' : ''}
        </div>
        <div class="result-weights">
          <span>Before: <strong>${startW} kg</strong></span>
          <span>Now: <strong>${nowW} kg</strong></span>
          <span>Goal: <strong>${targetW} kg</strong></span>
        </div>
        <div class="mono-progress-bar">
          <div class="mono-progress-fill" style="width:${pct}%"></div>
        </div>
        <p class="result-quote">“${escapeHtml(s.quote)}”</p>
      `;
      grid.appendChild(card);
    }
  } catch {
    // keep hidden WhatsApp fallback if showcase unreachable
  }
}

export function initLanding({ onLogout }) {
  if (landingWired) return;
  landingWired = true;

  registerModalCloser('mobile-nav-sheet', () => setMobileMenuOpen(false, { withHistory: true }));

  $('#mobile-menu-btn')?.addEventListener('click', () => setMobileMenuOpen(true, { withHistory: true }));
  $('#mobile-menu-close')?.addEventListener('click', () => setMobileMenuOpen(false, { withHistory: true }));
  $('#mobile-nav-sheet')?.addEventListener('click', (e) => {
    if (e.target === $('#mobile-nav-sheet')) setMobileMenuOpen(false, { withHistory: true });
  });
  $('#sheet-logout-btn')?.addEventListener('click', () => {
    setMobileMenuOpen(false, { withHistory: false });
    onLogout?.();
  });

  let lastScrollY = window.scrollY;
  window.addEventListener('scroll', () => {
    const bar = $('#mobile-sticky-cta');
    if (!bar || bar.classList.contains('hidden')) return;
    const curY = window.scrollY;
    if (curY > lastScrollY + 12 && curY > 140) {
      bar.classList.add('is-hidden-scroll');
    } else if (curY < lastScrollY - 8 || curY <= 80) {
      bar.classList.remove('is-hidden-scroll');
    }
    lastScrollY = curY;
  }, { passive: true });

  $('#lead-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/leads', {
        method: 'POST',
        body: JSON.stringify({
          name: $('#lead-name').value,
          phone: $('#lead-phone').value,
          goal: '',
        }),
      });
      e.target.reset();
      showToast('Callback requested', 'Diksha received your number and will reach out shortly.');
    } catch (err) {
      showToast('Error', err.message);
    }
  });
}
