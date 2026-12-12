---
description: Build the full Diksha Fitness platform in verified phases
---
Read `GEMINI.md`, all `.agent/rules/*`, and `docs/*` before starting. Work phase by phase. After each phase: run lint, typecheck and tests, update `docs/PROGRESS.md`, then **stop and show me a summary and wait for "continue"**.

## Phase 1: Foundation
1. Scaffold Next.js (TypeScript, App Router, Tailwind). Add GSAP, Lenis, Recharts, ExcelJS, zod, web-push, resend.
2. Apply design tokens from `design-system.md` (black/white only) in `globals.css` and Tailwind config. Add fonts.
3. Create Supabase project config, `.env.example`, run `docs/02-data-model.sql` as the first migration (complete the RLS policy loop for all `user_id` tables).
4. Auth (email + Google), middleware for protected routes, admin role guard.

## Phase 2: Public portfolio (static, no motion yet)
Pages from `docs/07-sitemap-and-content.md`, placeholder content marked TODO, contact form saving `leads`, WhatsApp button, SEO metadata, OpenGraph image in B&W.

## Phase 3: Motion layer
Run `/build-motion-layer`. Integrate into the home page per `docs/06-motion-brief.md`. Add reduced-motion fallbacks.

## Phase 4: Onboarding & profile
Consent → intake form (`docs/08-intake-form.md`) → goals → reminder preferences. Autosave, resume, conditional fields, `needs_clearance` logic.

## Phase 5: Client app
Dashboard, Today card, sessions list, checklist, measurements + charts (monochrome), profile/settings, download/delete my data.

## Phase 6: Gamification
Implement `docs/03-gamification.md`: `lib/xp.ts` + tests, XP events, streaks, levels, badge catalog seed, progress bar/ring components, badge unlock animation, quote of the day (seed 120+ quotes).

## Phase 7: Admin, reminders, Excel
Admin dashboard and client detail; session scheduler with recurrence; clip library; reminder engine + cron + push (`docs/04-reminders.md`); Excel export (`docs/05-excel-export.md`) + zip export.

## Phase 8: Hardening & launch checklist
- RLS tests: client A cannot read client B, client cannot self-promote to admin.
- Acceptance criteria 1-9 in `docs/01-PRD.md` all pass.
- Lighthouse mobile ≥ 85, accessibility ≥ 95.
- PWA manifest + icons (B&W), push permission flow tested on Android Chrome and iOS Home Screen.
- Privacy page, terms, health disclaimer in footer.
- Deploy to Vercel, set env vars and cron. Write `README.md` with a 10-step "how Diksha uses it" guide.
