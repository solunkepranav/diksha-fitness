# Hosting & Persistence Verification (Phase 6)

Verified on `https://diksha-fitness.vercel.app` (`2026-12-13`).

## Live Verification Results (`https://diksha-fitness.vercel.app`)
1. `GET /api/health` → `200 OK` (`{"ok":true,"dialect":"postgres","today":"2026-12-13"}`)
2. `POST /api/auth/signup` → `201 Created` (new client created)
3. `POST /api/auth/login` → `200 OK` (`role: "client"`, `userIdMatch: true`)
4. `POST /api/clients/:id/checklist/toggle` → `200 OK`, confirmed persisted on subsequent `GET /api/me` (`persistedDone: true`)
5. `PUT /api/clients/:id/reminder-preferences` → `200 OK`, confirmed persisted on subsequent `GET /api/me` (`morningTime: "06:30"`, `preSessionMin: 30`)
6. `DELETE /api/clients/:id` → `200 OK` (temporary verification account cleanly erased)

## Hosting Options Comparison
- **Option (A) — Render / Railway / Fly with Persistent Volume + SQLite**
  - Uses `better-sqlite3` on a mounted disk and runs the in-process 1-minute `setInterval` reminder worker continuously (`NODE_ENV=production` without `VERCEL`).
  - Best if exact minute-by-minute pre-session push reminders are required without an external cron service.
- **Option (B) — Vercel Serverless + Hosted Postgres (`neon-cyan-ball`) + Scheduled Cron (Active)**
  - **Currently active & verified** on `https://diksha-fitness.vercel.app` via `DATABASE_URL` (Neon Postgres free tier) and `vercel.json` cron (`"path": "/api/cron/reminders"`, `"schedule": "0 1 * * *"`).
  - Zero ephemeral SQLite data loss: sign-up, sessions, checklists, measurements, and reminder preferences persist across cold starts.
  - **Trade-off to note**: Vercel Hobby crons run once daily (`0 1 * * *`), whereas pre-session reminders (`30`/`60`/`120` min before a session) need either an always-on worker (Option A) or a 1-minute external scheduler (e.g., Upstash QStash / GitHub Actions / cron-job.org) calling `GET /api/cron/reminders` with `Authorization: Bearer $CRON_SECRET`.

## Recommendation
Keep **Option (B) (Vercel + Neon Postgres)** since zero data loss is already verified in production and hosting cost is \$0; add a lightweight free 5–15 minute external cron trigger to `/api/cron/reminders` (or switch to Option A later) if real-time minute-level pre-session alerts are needed before sessions.
