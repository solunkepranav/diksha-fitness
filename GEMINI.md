# Project: Diksha Fitness — Trainer Portfolio + Client Coaching Platform

Read this file first, then everything in `docs/` and `.agent/rules/`.
Build in the phases defined in `.agent/workflows/build-all.md` (run it with `/build-all`).

## What we are building
One website with three faces:
1. **Public portfolio** for Diksha (physical gym trainer): hero, about, programs, transformations, testimonials, contact. Goal: win new clients.
2. **Client app** (after sign-up): personal profile, medical-history intake, goals, charts, session schedule, daily checklist, reminders with workout clips, XP / streaks / badges / progress bars.
3. **Admin dashboard** (Diksha only): see all clients, drill into one, and export **one Excel file per client**.

## Non-negotiables
- **Black and white only** (plus greys). No accent colours anywhere, including charts. See `.agent/rules/design-system.md`.
- **Classy + motivational**: new quote every day, scroll-driven motion, restrained and premium. See `docs/06-motion-brief.md`.
- **Gamified** without shaming: consistency is rewarded, not just weight loss. See `docs/03-gamification.md`.
- **Reminders** so clients never miss a session. See `docs/04-reminders.md`.
- **Health data is sensitive**: consent, row-level security, no leaks. See `.agent/rules/health-data-privacy.md`.
- Mobile-first. Most clients will open this on a phone (India, WhatsApp-heavy audience).

## Stack (do not swap without asking)
Next.js (App Router, TypeScript) · Tailwind · Supabase (Auth, Postgres + RLS, Storage) · GSAP + ScrollTrigger + Lenis · Recharts (monochrome) · ExcelJS · Web Push + email (Resend) · Vercel (hosting + cron).

## Skill: Bang Motion
Installed at `.agent/skills/bang-motion/` (see `SETUP.md`). Use it **only** for the motion layer (hero opener, scroll interludes, quote reveals) as described in `docs/06-motion-brief.md`. Do not use it for app screens.

## Definition of done
Every item in `docs/01-PRD.md` section "Acceptance criteria" passes, and `/build-all` phase 8 checklist is green.
