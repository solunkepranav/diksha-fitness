# Project: Diksha Fitness — Trainer Portfolio + Client Coaching Platform

Read this file first, then everything in `docs/` (once restored) and `.agent/rules/`.
Work in the phases defined in the Diksha Fitness v2 plan, running `npm test` after each phase.

## What we are building
One website with three faces:
1. **Public portfolio** for Diksha (physical gym trainer): hero, about, programs, consented transformations (sample stories tagged when `SEED_DEMO=1`), testimonials, callback inquiry.
2. **Client app** (after sign-up): personal profile, encrypted medical-history intake (`medical_history_versions`), goals, measurements & charts, dated session schedule, daily-resetting checklist, reminders with workout clips, XP / streaks / badges / opt-in consistency rankings.
3. **Admin dashboard** (Diksha only): see all clients, inspect medical clearance alerts, manage dated sessions & check-in codes, view audit log, and export **one Excel file per client**.

## Non-negotiables
- **Black and white only** (plus greys). No accent colours anywhere, including charts, badges, and rank medals. See `.agent/rules/design-system.md`.
- **Classy + motivational**: new quote every day, scroll-driven motion on the public site only, restrained and premium.
- **Gamified** without shaming: consistency is rewarded, not just weight loss.
- **Reminders** so clients never miss a session.
- **Health data is sensitive**: AES-256-GCM encryption at rest, explicit consent, HttpOnly cookie + CSRF auth, audit logging, DPDP export & password-confirmed deletion. See `.agent/rules/health-data-privacy.md`.
- Mobile-first. Most clients will open this on a phone (India, WhatsApp-heavy audience).

## Actual Stack
Node.js (`node:http`) · Dual-dialect async DB adapter (`@neondatabase/serverless` Postgres for Vercel serverless via `DATABASE_URL`, or `better-sqlite3` SQLite locally with WAL, foreign keys, `VACUUM INTO` backups behind `db/` repositories) · Zod validation · Vanilla JS (`public/`) · GSAP + ScrollTrigger · Chart.js (monochrome) · ExcelJS (Phase 6) · Web Push (Phase 1) · Vercel (`api/index.js`, `api/cron/reminders.js`, `vercel.json`).

## Skill: Bang Motion
Installed at `.agent/skills/bang-motion/` (see `SETUP.md`). Use it **only** for the public portfolio motion layer (hero opener, scroll interludes, quote reveals). Do not use it inside app screens.
