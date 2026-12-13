# Diksha Studio — Physical Training & Client Transformation Platform

Monochrome (strictly black, white, and grey) trainer portfolio, client transformation dashboard, and coach admin console built with Node.js (`node:http`), Postgres (`@neondatabase/serverless`) / SQLite (`better-sqlite3`), Zod, GSAP + ScrollTrigger (Bang Motion), Chart.js, Web Push, and ExcelJS.

---

## Hosting & Database Modes
- **Vercel Serverless + Hosted Postgres (Recommended for production)**: Set `DATABASE_URL` (e.g., Neon Postgres via Vercel Marketplace) and `CRON_SECRET`. The app connects through `@neondatabase/serverless` (`db/migrations/001_postgres.sql`) via `api/index.js`, and Vercel Cron calls `GET /api/cron/reminders` daily (`vercel.json`).
- **Local / Persistent Disk (`SQLite`)**: When `DATABASE_URL` is unset, the app uses `better-sqlite3` under `DATA_DIR` with WAL mode and `VACUUM INTO` backups.

---

## Environment Setup
Copy `.env.example` to `.env` and configure:
- `DATABASE_URL`: **Required on Vercel / serverless** — Postgres connection string (`postgres://...`). Omit locally to use SQLite under `DATA_DIR`.
- `CRON_SECRET`: **Required in production** — Bearer token protecting `GET /api/cron/reminders`.
- `DATA_DIR`: Local SQLite directory when `DATABASE_URL` is unset (defaults to `./data`).
- `DATA_ENCRYPTION_KEY`: **Required in production** — 32-byte key (64 hex chars or 44-char base64) for AES-256-GCM medical record encryption.
- `ADMIN_EMAIL` / `ADMIN_PASSWORD`: **Required in production** (password min 10 chars). Admin account is bootstrapped on first boot.
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`: For Web Push reminders (generated automatically in local dev if unset).
- `RESEND_API_KEY` / `MAIL_FROM` (or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`): For instant new-lead alerts to `ADMIN_EMAIL` and reminder emails. Note: on Resend's free tier without a verified domain, mail can only be sent to the account owner's own email, so sign up to Resend with the same address used as `ADMIN_EMAIL` until a domain is verified.
- `SITE_URL`: Public URL of the app (e.g. `https://diksha-fitness.vercel.app`) used in lead email links and WhatsApp invite templates.
- `TRAINER_WHATSAPP`: Optional trainer WhatsApp number using digits only with country code and no `+` sign (e.g., `919876543210`). When unset, WhatsApp buttons and the in-app `"Message Diksha"` link stay hidden; when set, links open `https://wa.me/<digits>?text=...` in a new tab.
- `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET`: Optional Cloudflare Turnstile keys for callback form spam protection.
- `SEED_DEMO=1`: Local development only — seeds sample demo stories tagged `SAMPLE STORY`. Leave unset (`0`) in production.

Run locally:
```bash
npm install
SEED_DEMO=1 ADMIN_EMAIL=diksha@dikshafit.com ADMIN_PASSWORD=StrongPassword#2026 npm start
```

Run full automated verification suite:
```bash
npm test
```

---

## How Diksha Uses It (10-Step Guide)
1. **Sign In as Admin**: Open the site, click **Sign In**, and enter your `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
2. **Review New Clients**: Open the **Client Roster**; check `NEEDS CLEARANCE` and `Review pace` / `Possible disengagement` flags.
3. **Inspect Medical History**: Click **Inspect → Medical History Form** to review all 25+ intake fields and clinical alerts.
4. **Set Goals & 4-Week / 8-Week Sessions**: Go to **4-Session Plan, Time & Clips**, customize each day, time, focus, and clip preset/URL, and save to generate 8 weeks of real dated sessions.
5. **Generate Daily Gym Check-In Code**: Click **Generate Gym Check-In Code** in the verification queue and display it at the gym so clients can verify their own session.
6. **Verify Sessions in One Tap**: Confirm online or pending-verification client sessions under **Today’s & Pending Sessions** to award +100 XP.
7. **Check Reminder Logs & Nudge**: Open a client's **Reminders & Nudge** tab to see delivered push/email reminders or send an ad-hoc nudge.
8. **Feature Client of the Week**: In **Consistency Board & Client of the Week**, feature any publicly consented client (`consent_public = true`).
9. **Export One Excel File Per Client**: Click **Export .xlsx** on any client row (or inside client details) for an 8-sheet styled workbook (`FirstName_LastName_YYYY-MM-DD.xlsx`).
10. **Batch Export Selected Clients**: Tick checkboxes in the roster and click **Export selected (.zip)** to download individual `.xlsx` files bundled in one archive.
