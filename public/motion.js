(() => {
  'use strict';

  function detectMotionTier() {
    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return 'reduced';

    const saveData = Boolean(navigator.connection && navigator.connection.saveData);
    const lowMem = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4;
    const finePointer =
      window.matchMedia && window.matchMedia('(pointer: fine)').matches;
    const isSmallOrTouch = !finePointer || window.innerWidth <= 980;

    if (saveData || lowMem || isSmallOrTouch) return 'lite';
    return 'full';
  }

  function revealAllImmediately() {
    document.querySelectorAll('.bm-reveal').forEach((el) => {
      el.classList.add('is-visible');
      el.style.willChange = 'auto';
    });
  }

  function setupLiteScrollReveals() {
    const targets = Array.from(document.querySelectorAll('.bm-reveal'));
    if (!targets.length || typeof IntersectionObserver === 'undefined') {
      revealAllImmediately();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          el.style.willChange = 'transform, opacity';
          el.classList.add('is-visible');
          el.addEventListener(
            'transitionend',
            () => {
              el.style.willChange = 'auto';
            },
            { once: true }
          );
          setTimeout(() => {
            el.style.willChange = 'auto';
          }, 550);
          observer.unobserve(el);
        }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.08 }
    );

    for (const el of targets) observer.observe(el);
  }

  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === '1') return resolve();
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', reject, { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.addEventListener('load', () => {
        s.dataset.loaded = '1';
        resolve();
      }, { once: true });
      s.addEventListener('error', reject, { once: true });
      document.head.appendChild(s);
    });
  }

  function initDesktopCanvas(heroEl) {
    if (!heroEl) return;
    const canvas = document.createElement('canvas');
    canvas.className = 'bm-desktop-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    heroEl.prepend(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let dpr = Math.min(1.5, window.devicePixelRatio || 1);
    let w = heroEl.clientWidth || window.innerWidth;
    let h = heroEl.clientHeight || window.innerHeight;

    const resize = () => {
      dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = heroEl.clientWidth || window.innerWidth;
      h = heroEl.clientHeight || window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const particles = Array.from({ length: 22 }, (_, i) => ({
      bx: ((i * 137.5) % 100) / 100,
      by: ((i * 73.1) % 100) / 100,
      r: 1 + (i % 3) * 0.6,
      speed: 0.22 + (i % 5) * 0.06,
      phase: i * 0.9,
    }));

    let inViewport = true;
    let rafId = null;
    let t = 0;

    function draw() {
      rafId = null;
      if (!inViewport || document.hidden || heroEl.closest('.hidden')) return;
      t += 0.012;
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.68;
      const cy = h * 0.48;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i += 1) {
        const radius = Math.min(w, h) * (0.19 * i) + Math.sin(t + i) * 6;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      for (const p of particles) {
        const x = p.bx * w + Math.sin(t * p.speed + p.phase) * 20;
        const y = p.by * h + Math.cos(t * p.speed + p.phase) * 14;
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    }

    const startIfReady = () => {
      if (inViewport && !document.hidden && !heroEl.closest('.hidden') && !rafId) {
        rafId = requestAnimationFrame(draw);
      }
    };

    if (typeof IntersectionObserver !== 'undefined') {
      const obs = new IntersectionObserver(
        (entries) => {
          inViewport = Boolean(entries[0]?.isIntersecting);
          if (inViewport) startIfReady();
          else if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
        },
        { threshold: 0.05 }
      );
      obs.observe(heroEl);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      } else {
        startIfReady();
      }
    });

    startIfReady();
  }

  async function initFullDesktopMotion() {
    const portfolio = document.getElementById('view-portfolio');
    if (!portfolio || portfolio.classList.contains('hidden')) {
      setupLiteScrollReveals();
      return;
    }

    const hero = document.getElementById('bm-hero');
    initDesktopCanvas(hero);
    setupLiteScrollReveals();

    // Load GSAP only on desktop fine pointer and only after first paint
    try {
      await loadScriptOnce('https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js');
      await loadScriptOnce('https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/ScrollTrigger.min.js');
      if (typeof window.gsap === 'undefined' || typeof window.ScrollTrigger === 'undefined') return;

      const { gsap, ScrollTrigger } = window;
      gsap.registerPlugin(ScrollTrigger);

      // Cheap transform/opacity step-card choreography across ~220dvh desktop scroll without SVG blur filters
      const stepCards = gsap.utils.toArray('#how-it-works .step-card');
      if (stepCards.length) {
        gsap.fromTo(
          stepCards,
          { opacity: 0.15, y: 24 },
          {
            opacity: 1,
            y: 0,
            duration: 0.5,
            stagger: 0.1,
            ease: 'power2.out',
            clearProps: 'willChange',
            scrollTrigger: {
              trigger: '#how-it-works',
              start: 'top 78%',
              once: true,
            },
          }
        );
      }
    } catch {
      // Fall back silently to CSS reveals if CDN fails
    }
  }

  function initMotion() {
    const tier = detectMotionTier();
    document.documentElement.dataset.motion = tier;

    if (tier === 'reduced') {
      revealAllImmediately();
      window.DikshaMotion = { tier, refresh() {} };
      return;
    }

    if (tier === 'lite') {
      setupLiteScrollReveals();
      window.DikshaMotion = { tier, refresh() {} };
      return;
    }

    // Defer desktop GSAP injection until after first paint
    const scheduleDesktop = () => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => initFullDesktopMotion(), { timeout: 600 });
      } else {
        setTimeout(() => initFullDesktopMotion(), 50);
      }
    };
    requestAnimationFrame(scheduleDesktop);

    window.DikshaMotion = {
      tier,
      refresh() {
        if (window.ScrollTrigger) window.ScrollTrigger.refresh();
      },
    };
  }

  window.addEventListener('DOMContentLoaded', initMotion);
})();
