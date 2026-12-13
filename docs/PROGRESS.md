# Diksha Fitness v3 — Progress & Measured Benchmarks

Profile: Mobile Slow 4G (`1.6 Mbps` down / `750 Kbps` up, `150 ms` RTT), `4×` CPU throttle on **Pixel 5** & **iPhone 12**.

## Before (Phase 0 Baseline) vs After (Phase 5 Final)

| Metric | Budget | Phase 0 Baseline | Phase 5 Measured | Status |
|---|---|---|---|---|
| Landing `/` LCP (Pixel 5) | ≤ 2500 ms | 1576 ms | **804 ms** | PASS (-49%) |
| Landing `/` LCP (iPhone 12) | ≤ 2500 ms | 1488 ms | **796 ms** | PASS (-46%) |
| Landing `/` CLS (Pixel 5 / iPhone 12) | ≤ 0.05 | 0.0587 / 0.177 | **0 / 0** | PASS |
| Landing `/` First-Load JS (gzip) | ≤ 120 KB | 141,389 B (138.1 KB) | **11,491 B (11.2 KB)** | PASS (-92%) |
| Landing `/` CSS (gzip) | ≤ 15 KB | 9,612 B (9.4 KB) | **6,478 B (6.3 KB)** | PASS |
| Landing `/` Total Transfer (gzip) | ≤ 600 KB | 289,594 B (282.8 KB) | **79,432 B (77.6 KB)** | PASS (-73%) |
| Landing `/` Lighthouse Perf / A11y | ≥ 90 / ≥ 95 | 99 / 100 | **100 / 100** | PASS |
| Dashboard `/dashboard` LCP (Pixel 5) | ≤ 2500 ms | 2920 ms | **1696 ms** | PASS (-42%) |
| Dashboard `/dashboard` LCP (iPhone 12) | ≤ 2500 ms | 3104 ms | **1684 ms** | PASS (-46%) |
| Dashboard `/dashboard` Scroll FPS | ≥ 55 fps | 136.8 / 140.3 fps | **143.0 / 142.5 fps** | PASS |
| Dashboard `/dashboard` Lighthouse LCP | ≤ 2500 ms | 4454 ms | **2168 ms** | PASS (-51%) |
| Dashboard `/dashboard` Lighthouse Perf / A11y | ≥ 90 / ≥ 95 | 83 / 95 | **99 / 95** | PASS |

## Phase-by-Phase Summary
- **Phase 0**: Added mobile Slow 4G + 4× CPU harness (`tests/perf/run-perf.mjs`) and documented budgets (`docs/MOBILE-BUDGET.md`).
- **Phase 1**: Simplified landing to 5 plain-language sections, removed dev jargon and `JetBrains Mono`, simplified sign-in, added hamburger bottom-sheet + sticky mobile bar.
- **Phase 2**: Replaced animated `feGaussianBlur` filters & mobile scroll-jacking with tiered `reduced` / `lite` / `full` motion (`public/motion.js`) and dynamic GSAP desktop-only load after paint.
- **Phase 3**: Split sign-up into Step 1 quick account creation + progressive Steps 2–5 onboarding wizard with 18 single-question health-check screens and autosave (`PUT /api/clients/:id/onboarding`).
- **Phase 4**: Decluttered Today (≤ 4 blocks), added optimistic checklist ticks with haptic feedback & error rollback, segmented Ranks/Challenges, collapsed Weight Details, and mobile Admin client cards (`#ad-mobile-cards`).
- **Phase 5**: Split JS into lazy ES modules (`core`, `landing`, `auth`, `client-app`, `admin-app`), replaced Chart.js CDN with ~2.5 KB monochrome SVG chart (`weight-chart.js`), self-hosted Latin `.woff2` fonts, split `styles-app.css`, added Brotli/gzip compression, `Server-Timing`, `/api/rum`, View Transitions, and offline SW shell (`offline.html`).
- **Phase 6**: Verified sign-up, login, checklist toggle, and reminder persistence end-to-end on live `https://diksha-fitness.vercel.app` (Option B: Vercel + Neon Postgres, recorded in `docs/HOSTING-DECISION.md`).
- **Phase 7**: Automated Playwright E2E flow across Pixel 5 & iPhone 12 (`npm run qa`), zero horizontal scroll at 320 / 360 / 390 / 412 px, strict monochrome + 12 px/16 px floor, reduced-motion, and dialog focus trapping.

## Manual Real-Phone Checklist (iOS Safari + Android Chrome)
- [ ] **Scroll feel**: Smooth native momentum scrolling on landing and dashboard Today/Progress tabs (zero scroll-jacking).
- [ ] **Address bar collapse/expand**: Hero and bottom tab bar stay stable without jumping (`dvh`/`svh` + `safe-area-inset-bottom`).
- [ ] **Keyboard overlap**: Focusing weight log (`16 px` inputs) or onboarding fields on mobile keeps Submit/Next visible and does not zoom iOS Safari.
- [ ] **Add to Home Screen**: Android Chrome install prompt / iOS Share → Add to Home Screen launches standalone black-and-white PWA.
- [ ] **Push permission**: Toggling Web Push in Reminder Settings prompts cleanly and persists subscription.
- [ ] **Offline screen**: Enabling Airplane mode and reloading navigates cleanly to `offline.html` displaying `"You're offline. Today's session and clip link are saved."` without caching health/medical API responses.
