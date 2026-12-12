(() => {
  'use strict';

  function splitElementText(root) {
    if (!root || root.dataset.splitted === '1') return [];
    root.dataset.splitted = '1';
    const chars = [];

    const walk = (node) => {
      const children = Array.from(node.childNodes);
      for (const child of children) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.nodeValue;
          if (!text) continue;
          const frag = document.createDocumentFragment();
          const tokens = text.split(/(\s+)/);
          for (const token of tokens) {
            if (!token) continue;
            if (/^\s+$/.test(token)) {
              frag.appendChild(document.createTextNode(' '));
            } else {
              const wd = document.createElement('span');
              wd.className = 'bm-wd';
              for (const ch of token) {
                const span = document.createElement('span');
                span.className = 'bm-ch';
                span.textContent = ch;
                wd.appendChild(span);
                chars.push(span);
              }
              frag.appendChild(wd);
            }
          }
          child.parentNode.replaceChild(frag, child);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          walk(child);
        }
      }
    };

    walk(root);
    return chars;
  }

  const isMobileViewport = () =>
    window.innerWidth <= 768 ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

  function initAmbientCanvas() {
    const canvas = document.getElementById('bm-bg-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const portfolioView = document.getElementById('view-portfolio');
    let w = (canvas.width = window.innerWidth);
    let h = (canvas.height = window.innerHeight);

    window.addEventListener('resize', () => {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    }, { passive: true });

    // Deterministic monochrome geometric field (<= 28 particles per Bang Motion §1b)
    const particles = Array.from({ length: 28 }, (_, idx) => ({
      bx: ((idx * 137.5) % 100) / 100,
      by: ((idx * 73.1) % 100) / 100,
      r: 1 + (idx % 3) * 0.7,
      speed: 0.25 + (idx % 5) * 0.08,
      phase: idx * 0.9,
    }));

    let t = 0;
    let lastDraw = 0;
    function render(now = 0) {
      requestAnimationFrame(render);
      if (document.hidden || (portfolioView && portfolioView.classList.contains('hidden'))) {
        return;
      }
      const mobile = isMobileViewport();
      if (mobile && now - lastDraw < 32) {
        return;
      }
      if (window.scrollY > window.innerHeight * 4.1) {
        return;
      }
      lastDraw = now;
      t += mobile ? 0.018 : 0.012;
      ctx.clearRect(0, 0, w, h);

      // Subtle architectural rings breathing deterministically
      const cx = w * 0.5;
      const cy = h * 0.5;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const radius = Math.min(w, h) * (0.22 * i) + Math.sin(t + i) * 8;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Crosshair lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, h);
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();

      // Restrained monochrome particles
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      const step = mobile ? 2 : 1;
      for (let i = 0; i < particles.length; i += step) {
        const p = particles[i];
        const x = p.bx * w + Math.sin(t * p.speed + p.phase) * 26;
        const y = p.by * h + Math.cos(t * p.speed + p.phase) * 18;
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    requestAnimationFrame(render);
  }

  function initBangMotion() {
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      window.DikshaMotion = { refresh() {}, stopAutoplay() {} };
      return;
    }

    initAmbientCanvas();

    if (typeof gsap === 'undefined' || typeof ScrollTrigger === 'undefined') {
      return;
    }
    gsap.registerPlugin(ScrollTrigger);

    const world = document.getElementById('bm-world');
    const track = document.getElementById('bm-scroll-track');
    const dots = Array.from(document.querySelectorAll('#bm-scene-indicators .dot'));
    const autoplayBtn = document.getElementById('bm-autoplay-btn');
    const blurX = document.getElementById('bm-blur-x-node');
    const blurY = document.getElementById('bm-blur-y-node');
    const liveKgEl = document.getElementById('bm-live-kg');
    const proofBar = document.getElementById('bm-proof-bar');
    const debugBar = document.getElementById('bm-debug-bar');
    const debugSlider = document.getElementById('bm-debug-slider');
    const debugTime = document.getElementById('bm-debug-time');

    if (!world || !track) return;

    // Split headlines for kinetic per-character motion
    const s1Chars = splitElementText(document.querySelector('#bm-scene-1 .bm-headline'));
    const s2Chars = splitElementText(document.querySelector('#bm-scene-2 .bm-headline'));
    const s3Chars = splitElementText(document.querySelector('#bm-scene-3 .bm-headline'));
    const s4Chars = splitElementText(document.querySelector('#bm-scene-4 .bm-headline'));

    const applyBlurX = (val) => {
      if (blurX && !isMobileViewport()) blurX.setAttribute('stdDeviation', val);
    };
    const applyBlurY = (val) => {
      if (blurY && !isMobileViewport()) blurY.setAttribute('stdDeviation', val);
    };

    // Scene 1 opening kinetic entrance (autoplay on load)
    const introTl = gsap.timeline();
    if (s1Chars.length) {
      introTl.fromTo(
        s1Chars,
        { opacity: 0, yPercent: 65, scaleY: 1.35 },
        {
          opacity: 1,
          yPercent: 0,
          scaleY: 1,
          duration: 0.75,
          ease: 'power4.out',
          stagger: 0.018,
          onUpdate() {
            const p = Math.max(0, 1 - this.progress() * 1.6);
            applyBlurY(`0 ${Number((p * 14).toFixed(2))}`);
          },
          onComplete() {
            applyBlurY('0 0');
          },
        }
      );
    }
    introTl.fromTo(
      '#bm-scene-1 .bm-stat-chip',
      { opacity: 0, y: 18 },
      { opacity: 1, y: 0, duration: 0.5, stagger: 0.09, ease: 'power3.out' },
      '-=0.35'
    );

    // Master Camera Rig Timeline (deterministic, scrubbed by ScrollTrigger or Autoplay)
    const counterObj = { kg: 85, pct: 0 };
    const master = gsap.timeline({
      paused: true,
      defaults: { ease: 'none' },
      onUpdate() {
        const prog = master.progress();
        const activeIdx = Math.min(3, Math.floor(prog * 3.99));
        dots.forEach((d, idx) => d.classList.toggle('active', idx === activeIdx));
        if (debugSlider && debugTime) {
          debugSlider.value = Math.round(prog * 1000);
          debugTime.textContent = `${master.time().toFixed(2)}s`;
        }
      },
    });

    // Whip pan Scene 1 -> Scene 2 (0s to 3s)
    master
      .to(world, {
        xPercent: -25,
        duration: 2.2,
        ease: 'power2.inOut',
        onUpdate() {
          const bell = Math.sin(this.progress() * Math.PI);
          applyBlurX(`${(bell * 16).toFixed(2)} 0`);
        },
        onComplete() {
          applyBlurX('0 0');
        },
      })
      .fromTo(
        s2Chars,
        { opacity: 0, xPercent: -35 },
        { opacity: 1, xPercent: 0, duration: 1.2, stagger: 0.015, ease: 'power3.out' },
        '<0.6'
      )
      .to(
        counterObj,
        {
          kg: 69,
          pct: 80,
          duration: 1.4,
          ease: 'power2.out',
          onUpdate() {
            if (liveKgEl) liveKgEl.innerHTML = `${Math.round(counterObj.kg)}<small>kg</small>`;
            if (proofBar) proofBar.style.width = `${Math.round(counterObj.pct)}%`;
          },
        },
        '<0.3'
      )
      // Hold beat + subtle push on Scene 2
      .to('#bm-scene-2 .bm-pocket-light', { scale: 1.015, duration: 0.9 })
      // Whip pan Scene 2 -> Scene 3
      .to(world, {
        xPercent: -50,
        duration: 2.2,
        ease: 'power2.inOut',
        onUpdate() {
          const bell = Math.sin(this.progress() * Math.PI);
          applyBlurX(`${(bell * 16).toFixed(2)} 0`);
        },
        onComplete() {
          applyBlurX('0 0');
        },
      })
      .fromTo(
        s3Chars,
        { opacity: 0, yPercent: 50 },
        { opacity: 1, yPercent: 0, duration: 1.2, stagger: 0.014, ease: 'power3.out' },
        '<0.6'
      )
      .fromTo(
        '#bm-scene-3 .hud-bar-item',
        { opacity: 0, x: 24 },
        { opacity: 1, x: 0, duration: 0.8, stagger: 0.14, ease: 'power3.out' },
        '<0.3'
      )
      .to('#bm-scene-3 .bm-hud-mock', { y: -6, duration: 0.9 })
      // Whip pan Scene 3 -> Scene 4
      .to(world, {
        xPercent: -75,
        duration: 2.2,
        ease: 'power2.inOut',
        onUpdate() {
          const bell = Math.sin(this.progress() * Math.PI);
          applyBlurX(`${(bell * 16).toFixed(2)} 0`);
        },
        onComplete() {
          applyBlurX('0 0');
        },
      })
      .fromTo(
        s4Chars,
        { opacity: 0, yPercent: 55 },
        { opacity: 1, yPercent: 0, duration: 1.2, stagger: 0.015, ease: 'power3.out' },
        '<0.6'
      )
      .fromTo(
        '#bm-scene-4 .bm-cta-row',
        { opacity: 0, y: 18 },
        { opacity: 1, y: 0, duration: 0.8, ease: 'power2.out' },
        '<0.35'
      );

    // Connect ScrollTrigger to master timeline
    const st = ScrollTrigger.create({
      trigger: track,
      start: 'top top',
      end: 'bottom bottom',
      scrub: isMobileViewport() ? 0.35 : 0.8,
      onUpdate(self) {
        if (!isAutoplaying) {
          master.progress(self.progress);
        }
      },
    });

    // Click scene dots to jump smoothly via scroll
    dots.forEach((dot, idx) => {
      dot.addEventListener('click', () => {
        stopAutoplay();
        const targetScroll = st.start + ((st.end - st.start) * idx) / 3;
        window.scrollTo({ top: targetScroll, behavior: 'smooth' });
      });
    });

    // Autoplay Reel Mode (Bang Motion deterministic playback)
    let isAutoplaying = false;
    let reelTween = null;

    function stopAutoplay() {
      if (!isAutoplaying) return;
      isAutoplaying = false;
      if (reelTween) reelTween.kill();
      if (autoplayBtn) autoplayBtn.textContent = 'Autoplay Reel';
    }

    if (autoplayBtn) {
      autoplayBtn.addEventListener('click', () => {
        if (isAutoplaying) {
          stopAutoplay();
          return;
        }
        isAutoplaying = true;
        autoplayBtn.textContent = 'Stop Reel';
        master.progress(0);
        reelTween = gsap.to(master, {
          progress: 1,
          duration: 12,
          ease: 'none',
          repeat: -1,
        });
      });
    }

    // ?debug=1 scrub panel + postMessage {progress} bridge (build-motion-layer.md)
    const params = new URLSearchParams(window.location.search);
    if (params.get('debug') === '1' && debugBar && debugSlider) {
      debugBar.classList.remove('hidden');
      debugSlider.addEventListener('input', () => {
        stopAutoplay();
        master.progress(Number(debugSlider.value) / 1000);
      });
    }

    window.addEventListener('message', (ev) => {
      if (ev.data && typeof ev.data.progress === 'number') {
        stopAutoplay();
        master.progress(Math.min(1, Math.max(0, ev.data.progress)));
      }
    });

    window.DikshaMotion = {
      refresh() {
        ScrollTrigger.refresh();
      },
      stopAutoplay,
    };
  }

  window.addEventListener('DOMContentLoaded', initBangMotion);
})();
