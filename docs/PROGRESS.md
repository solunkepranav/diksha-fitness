# Progress log
(Agent: append a dated entry after each phase. List v2 ideas here: WhatsApp Business API reminders, payments/subscriptions, nutrition logging, AI coach, community challenges.)

## 2026-12-12 — Phase 0: Foundation
- Replaced `data/db.json` with SQLite (`better-sqlite3` with WAL, `foreign_keys = ON`, `busy_timeout = 5000`, `DATA_DIR` support, and `VACUUM INTO` backups) behind `db/` repositories and `db/migrations/001_initial.sql`.
- Removed hardcoded default credentials (`SEED_DEMO=1` only; `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `DATA_ENCRYPTION_KEY` required in production), enforced min-10 password, 5-attempt / 15-min login rate limit, 30-day sliding `HttpOnly; SameSite=Lax` cookie sessions, CSRF protection, security headers, AES-256-GCM encrypted `medical_json` with append-only `medical_history_versions`, derived `age` / `currentWeight` / `needs_clearance` + `clearance_flags_json`, real dated `sessions` (`UNIQUE(client_id, starts_at)` + `rescheduled_to_id`), server-TZ `checklist_logs`, immutable `xp_events` (`ref_id NOT NULL`) + `rebuildGamification()`, `audit_log`, `password_resets` / `email_verifications`, and `db.json` importer skipping demo accounts and password hashes.

## 2026-12-12 — Phase 1: Reminders Redesign
- Added PWA support (`public/manifest.webmanifest`, `public/service-worker.js`, B&W SVG icons, post-first-session install prompt, iOS Home Screen guide).
- Implemented real Web Push (`web-push` + VAPID), Resend/dev email fallback (`lib/reminders/email.js`), `wa.me` + stubbed WhatsApp adapter (`lib/channels/whatsapp.js`), RRULE-free dated `.ics` (`lib/reminders/ics.js`), and 1-minute scheduler (`lib/reminders/scheduler.js`) enforcing quiet hours, dedupe (`reminder_log`), max 3 touches on session day / 1 on rest day, and missed-session follow-up only while `scheduled`.
- Decluttered Today card (single `"Start warm-up clip"` CTA + quiet reminder summary opening the Reminder Settings sheet, 4 monochrome state chips) and added Admin Reminder Log + `"Send nudge now"`.

## 2026-12-12 — Phase 2: Gamification Engine
- Built modular `lib/gamification/` (`levels.js`, `streak.js`, `xp.js`, `consistency.js`, `safety.js`, `index.js`) with 10 named levels (`Starter` → `Icon`), 250/day XP cap, daily clip (`>= 80%`, +30 XP), full checklist (+20 XP), measurement (+25 XP), comeback (+50 XP after 7+ days), and weekly goal close (+150 XP).
- Implemented Mon–Sun weekly reset in client timezone (`weeklyProgress`), auto-applied weekly 1-day Rest Token in `computeStreak` with 42-day monochrome heatmap, and anti-cheat session flow (`pending_verification` with 0 XP until Diksha verifies or client enters an active gym check-in code).
- Added full-screen monochrome Level-Up overlay, 42-day streak heatmap + Rest Token pill, client `"Hide weight numbers"` toggle, Admin pending-verification queue + gym code generator + per-item XP editor, and private Admin-only safety flags (`"Review pace"`, `"Possible disengagement"`).

## 2026-12-12 — Phase 3: Badges (48 Monochrome SVGs) & Trophy Room
- Created 20 consistent `64×64` monochrome geometric SVG icon files in `public/icons/badges/*.svg` and seeded 48 persisted badges across 8 categories in `badges` (`lib/gamification/badgeCatalog.js`, `lib/gamification/badges.js`).
- Evaluated badge rules across checklist logs, verified sessions, time-of-day, measurements, streaks, Rest Token, clips, resilience, and community boards, persisting `user_badges(earned_at)` permanently so earned badges are never lost on untick.
- Added strictly B&W Tier I–IV + Locked SVG framing, 600 ms unlock animation (`prefers-reduced-motion` instant), Recent Unlocks strip, categorized Trophy Room with Filter/Sort, Badge Detail modal, and `1080×1350` B&W PNG Share Card generator (`public/share-card.js`).

## 2026-12-12 — Phase 4: Opt-In Consistency Leaderboards, Leagues & Challenges
- Added `db/migrations/002_leaderboard_featured.sql` (`featured_week_at`, `prev_league`) and `lib/gamification/leaderboard.js`.
- Implemented opt-in Consistency Score rankings (`50%` verified sessions, `25%` checklist, `15%` streak, `10%` clips) across 4 boards (`This Week`, `This Month`, `All-Time XP`, `Streak`) and 3 leagues (`Starter`, `Regular`, `Elite`), with streak + join-date tie-breaks, 14-day inactive pause, alias-only privacy (zero weights/real names), and instant snapshot removal on opt-out.
- Added weekly solo & squad (3–5 athlete) challenges, Admin Consistency Rankings + at-risk view, and consent-gated `"Client of the Week"` featuring.

## 2026-12-12 — Phase 5: Dashboard UX Reorganization
- Reorganized the Client Dashboard into 5 calm, focused tabs (`Today`, `Progress`, `Trophies`, `Leaderboard`, `Profile & Settings`) with desktop tab bar, fixed mobile bottom tab bar (`#client-mobile-tabs`), and `?tab=` deep linking.
- Reduced mono-kicker clutter inside the app, elevated key numbers (Streak, This Week, Goal Progress), wired the XP progress bar (`#cd-xp-bar-fill`), and kept scroll-driven Bang Motion strictly on the public portfolio.

## 2026-12-12 — Phase 6: Server-Side ExcelJS & Zip Export
- Built `lib/excel/exporter.js` using `exceljs` + `jszip` to generate styled individual per-client `.xlsx` workbooks (`FirstName_LastName_YYYY-MM-DD.xlsx`) and multi-client `.zip` bundles (`Diksha_Clients_YYYY-MM-DD.zip`).
- Implemented all 8 sheets (`Summary`, `Medical History`, `Goals`, `Measurements`, `Sessions`, `Checklist`, `Gamification`, `Trainer Notes`) with black header rows + white bold text, thin grey borders, frozen headers, auto-fit columns, real Excel dates and numeric cells, and bold risk flags on Medical History.
- Exposed admin-only endpoints `GET /api/admin/export/client/:id`, `GET /api/admin/clients/:id/excel`, and `GET /api/admin/export/all` (`403` for non-admin, `Cache-Control: no-store`), removed SheetJS and `public/excel.js`, and added checkbox selection + `"Export selected (.zip)"` in Admin UI.

## 2026-12-12 — Phase 7: Final Verification & Done Checklist
- Extended `tests/verify.mjs` to cover daily checklist resets, session-generation idempotency (`UNIQUE(client_id, starts_at)`), leaderboard tie-breaks & monthly boards, per-timezone reminder triggers, and strict monochrome hex checks across all `public/` HTML, CSS, and JS files.
- Added `README.md` documenting persistent-disk hosting (Render/Railway/Fly, not Vercel), environment variables, and Diksha's 10-step coach workflow.
- Verified Done Checklist:
  - [x] Background push/email reminders via 1-min server scheduler with session title, time, and clip link.
  - [x] No client-side reminder test/demo buttons; <= 3 touches on session days and <= 1 on rest days.
  - [x] Daily checklist reset in client TZ; Monday IST weekly reset; streak with weekly Rest Token.
  - [x] 48 monochrome SVG badges (`public/icons/badges/*.svg`), Tiers I–IV, progress tracking, unlock animation, and 1080×1350 PNG Share Card.
  - [x] Opt-in Consistency Score leaderboard (`week`/`month`/`all_xp`/`streak`), alias privacy, and Admin ranking view.
  - [x] No default credentials without `SEED_DEMO=1`; `HttpOnly` cookies + CSRF; rate limiting; server-owned fields locked.
  - [x] Strictly black, white, and neutral grey across all CSS, HTML, JS, SVG, Chart.js, and Excel exports.
  - [x] `npm test` green (`ALL_PHASES_0_TO_7_TESTS_PASSED`).

## 2026-12-12 — Postgres + Vercel Serverless Migration
- Added dual-dialect async database adapter (`db/adapter.js`) and `001_postgres.sql` DDL schema so the platform runs on `@neondatabase/serverless` Postgres when `DATABASE_URL` is configured, while keeping local `better-sqlite3` support intact for development and tests.
- Converted `db/connection.js`, `db/migrate.js`, `db/index.js`, `db/seedDemo.js`, `db/import-legacy.js`, all `db/repositories/*.js`, `lib/gamification/*.js`, `lib/reminders/scheduler.js`, `lib/excel/exporter.js`, and `server.js` to async repository/DB calls using standard SQL (`ON CONFLICT ... DO NOTHING`, `LOWER(...)`).
- Added Vercel serverless entry points (`api/_app.js`, `api/index.js`, `api/cron/reminders.js`) and `vercel.json` (static asset headers + CSP, API/SPA rewrites, and daily cron `0 1 * * *` protected by `CRON_SECRET`).
- Extended `tests/verify.mjs` to test `toPostgresSql`, `CRON_SECRET` enforcement on `/api/cron/reminders`, and direct `api/index.js` serverless invocation (`npm test` passing).
