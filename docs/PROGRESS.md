# Diksha Fitness v3 — Progress & Measured Benchmarks

Profile: Mobile Slow 4G (`1.6 Mbps` down / `750 Kbps` up, `150 ms` RTT), `4×` CPU throttle on **Pixel 5** & **iPhone 12**.

## Lab vs Production Measurements

> **Note:** **Lab** runs hit a local isolated Node + SQLite server (`127.0.0.1`), removing WAN TLS/region latency while keeping Chromium Slow 4G + 4× CPU throttling. **Production** runs hit `https://diksha-fitness.vercel.app` (Vercel Serverless + Neon Postgres `iad1` from India) over real WAN + Slow 4G + 4× CPU throttling.

### `/api/me` Server Timing & TTFB (Production `https://diksha-fitness.vercel.app`)
- **Cold unauthenticated `/api/me` (`401` on fresh deployment)**: **`511 ms`** TTFB (`Server-Timing: app;dur=0.0`)
- **Authenticated `/api/me` first request (`200`, session + Postgres query)**: **`468 ms`** TTFB (`Server-Timing: app;dur=203.5`)
- **Authenticated `/api/me` warm request (`200`, session + Postgres query)**: **`476 ms`** TTFB (`Server-Timing: app;dur=236.7`)

### Before (Lab Baseline) vs Lab Final vs Production Live (`https://diksha-fitness.vercel.app`)

| Metric | Budget | Phase 0 Lab Baseline | Phase 5/7 Lab Final | Production Live (`diksha-fitness.vercel.app`) |
|---|---|---|---|---|
| Landing `/` LCP (Pixel 5) | ≤ 2500 ms | 1576 ms | **804 ms** (PASS) | **1056 ms** (PASS) |
| Landing `/` LCP (iPhone 12) | ≤ 2500 ms | 1488 ms | **796 ms** (PASS) | **932 ms** (PASS) |
| Landing `/` INP (Pixel 5 / iPhone 12) | ≤ 200 ms | 68 / 49 ms | **51 / 60 ms** (PASS) | **53 / 54 ms** (PASS) |
| Landing `/` CLS (Pixel 5 / iPhone 12) | ≤ 0.05 | 0.0587 / 0.177 | **0 / 0** (PASS) | **0 / 0** (PASS) |
| Landing `/` First-Load JS (gzip) | ≤ 120 KB | 141,389 B (138.1 KB) | **11,491 B (11.2 KB)** (PASS) | **11,504 B (11.2 KB)** (PASS) |
| Landing `/` CSS (gzip) | ≤ 15 KB | 9,612 B (9.4 KB) | **6,478 B (6.3 KB)** (PASS) | **6,478 B (6.3 KB)** (PASS) |
| Landing `/` Total Transfer (gzip) | ≤ 600 KB | 289,594 B (282.8 KB) | **79,432 B (77.6 KB)** (PASS) | **79,242 B (77.4 KB)** (PASS) |
| Landing `/` Lighthouse Perf / A11y | ≥ 90 / ≥ 95 | 99 / 100 | **100 / 100** (PASS) | **100 / 100** (PASS · 939 ms LCP, 0 CLS) |
| Dashboard `/dashboard` LCP (Pixel 5) | ≤ 2500 ms | 2920 ms | **1696 ms** (PASS) | **2028 ms** (PASS) |
| Dashboard `/dashboard` LCP (iPhone 12) | ≤ 2500 ms | 3104 ms | **1684 ms** (PASS) | **2944 ms** (EXCEEDED +444 ms: WAN + `/api/me` TTFB) |
| Dashboard `/dashboard` INP (Pixel 5 / iPhone 12) | ≤ 200 ms | 110 / 101 ms | **80 / 69 ms** (PASS) | **68 / 49 ms** (PASS) |
| Dashboard `/dashboard` CLS (Pixel 5 / iPhone 12) | ≤ 0.05 | 0.0123 / 0.0163 | **0 / 0** (PASS) | **0 / 0** (PASS) |
| Dashboard `/dashboard` Scroll FPS | ≥ 55 fps | 136.8 / 140.3 fps | **143.0 / 142.5 fps** (PASS) | **142.5 / 143.5 fps** (PASS) |
| Dashboard `/dashboard` Lighthouse LCP | ≤ 2500 ms | 4454 ms | **2168 ms** (PASS) | **1828 ms** (PASS) |
| Dashboard `/dashboard` Lighthouse Perf / A11y | ≥ 90 / ≥ 95 | 83 / 95 | **99 / 95** (PASS) | **99 / 95** (PASS · 0 CLS, 24 ms TBT) |

> **Why production iPhone 12 `/dashboard` hit 2944 ms in Playwright:** `/dashboard` waits on `GET /api/me` (`~468 ms` roundtrip from India to Vercel/Neon `iad1`) over emulated Slow 4G (`150 ms` extra RTT) before revealing `#view-client`. Lighthouse Dashboard still passes at **99 Performance** (**1828 ms LCP**) and Pixel 5 passes at **2028 ms**.

## Phase-by-Phase Summary
- **Phase 0**: Added mobile Slow 4G + 4× CPU harness (`tests/perf/run-perf.mjs`) and documented budgets (`docs/MOBILE-BUDGET.md`).
- **Phase 1**: Simplified landing to 5 plain-language sections, removed dev jargon and `JetBrains Mono`, simplified sign-in, added hamburger bottom-sheet + sticky mobile bar.
- **Phase 2**: Replaced animated `feGaussianBlur` filters & mobile scroll-jacking with tiered `reduced` / `lite` / `full` motion (`public/motion.js`) and dynamic GSAP desktop-only load after paint.
- **Phase 3**: Split sign-up into Step 1 quick account creation + progressive Steps 2–5 onboarding wizard with 18 single-question health-check screens and autosave (`PUT /api/clients/:id/onboarding`).
- **Phase 4**: Decluttered Today (≤ 4 blocks), added optimistic checklist ticks with haptic feedback & error rollback, segmented Ranks/Challenges, collapsed Weight Details, and mobile Admin client cards (`#ad-mobile-cards`).
- **Phase 5**: Split JS into lazy ES modules (`core`, `landing`, `auth`, `client-app`, `admin-app`), replaced Chart.js CDN with ~2.5 KB monochrome SVG chart (`weight-chart.js`), self-hosted Latin `.woff2` fonts, split `styles-app.css`, added Brotli/gzip compression, `Server-Timing`, `/api/rum`, View Transitions, and offline SW shell (`offline.html`).
- **Phase 6 & Free Reminder Scheduling**: Verified sign-up, login, checklist toggle, and reminder persistence live on `https://diksha-fitness.vercel.app` (Option B: Vercel + Neon Postgres). Configured 5-minute idempotent `/api/cron/reminders` cadence with external scheduler instructions in `docs/HOSTING-DECISION.md` and `Asia/Kolkata` 5-minute cadence tests in `tests/verify.mjs`.
- **Phase 7 & Final Cleanup**: Removed all invented trainer facts/attributions (`quotes.json`, HTML, seed data, placeholders), enforced strict hiding of `Client results` without published consented stories, simplified admin wording, and verified automated Playwright E2E flows across Pixel 5 & iPhone 12 (`npm run qa`) and 320 / 360 / 390 / 412 px widths.

## Manual Real-Phone Checklist (iOS Safari + Android Chrome)
- [ ] **Scroll feel**: Smooth native momentum scrolling on landing and dashboard Today/Progress tabs (zero scroll-jacking).
- [ ] **Address bar collapse/expand**: Hero and bottom tab bar stay stable without jumping (`dvh`/`svh` + `safe-area-inset-bottom`).
- [ ] **Keyboard overlap**: Focusing weight log inputs (`16 px`) or onboarding fields on mobile keeps Submit/Next visible and does not zoom iOS Safari.
- [ ] **Add to Home Screen**: Android Chrome install prompt / iOS Share → Add to Home Screen launches standalone black-and-white PWA.
- [ ] **Push permission**: Toggling Web Push in Reminder Settings prompts cleanly and persists subscription.
- [ ] **Offline screen**: Enabling Airplane mode and reloading navigates cleanly to `offline.html` displaying `"You're offline. Today's session and clip link are saved."` without caching health/medical API responses.
