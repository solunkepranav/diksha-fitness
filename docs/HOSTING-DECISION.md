# Hosting & Persistence Verification (Phase 6 & Free Reminder Scheduling)

Verified on `https://diksha-fitness.vercel.app` (`2026-12-13`).

## Live Verification Results (`https://diksha-fitness.vercel.app`)
1. `GET /api/health` → `200 OK` (`{"ok":true,"dialect":"postgres","today":"2026-12-13"}`)
2. `POST /api/auth/signup` → `201 Created`
3. `POST /api/auth/login` → `200 OK` (`role: "client"`, `userIdMatch: true`)
4. `POST /api/clients/:id/checklist/toggle` → `200 OK`, confirmed persisted on `GET /api/me`
5. `PUT /api/clients/:id/reminder-preferences` → `200 OK`, confirmed persisted on `GET /api/me`
6. `DELETE /api/clients/:id` → `200 OK` (temporary verification account cleaned up)

## Hosting Options Comparison
- **Option (A) — Render / Railway / Fly with Persistent Volume + SQLite**
  - Uses `better-sqlite3` on a mounted disk and runs the in-process 1-minute `setInterval` reminder worker continuously.
- **Option (B) — Vercel Serverless + Neon Postgres (`neon-cyan-ball`) + 5-Minute External Cron (Selected)**
  - Runs on Vercel free tier with Neon Postgres (`DATABASE_URL`) and zero ephemeral-disk data loss.
  - `GET /api/cron/reminders` is protected by `Authorization: Bearer <CRON_SECRET>` and uses a 10-minute catch-up window + `reminder_log` deduplication (`ON CONFLICT DO NOTHING`) so calling it every **5 minutes** is safe and idempotent.
  - Lightweight 5-minute runs only evaluate due reminders and past sessions; weekly goal closing and leaderboard recalculation run automatically during the `01:00–01:15 UTC` daily window (or when `?full=1` is passed).

## Free 5-Minute Reminder Scheduler Setup (Recommended for Vercel Hobby)

Vercel Hobby limits built-in `vercel.json` crons to once per day (`0 1 * * *`). To trigger morning, pre-session, and missed-session reminders within 5 minutes of their exact `Asia/Kolkata` schedule at **$0/month**, configure either option below:

### Option 1: cron-job.org (Free)
1. Sign up at `https://cron-job.org` and click **Create cronjob**.
2. Set **URL** to `https://diksha-fitness.vercel.app/api/cron/reminders`.
3. Set **Execution schedule** to **Every 5 minutes** (`*/5 * * * *`), timezone `Asia/Kolkata`.
4. Under **Advanced → Headers**, add header `Authorization` with value `Bearer <your CRON_SECRET from Vercel env>`.
5. Save and verify the HTTP `200` response (`{"ok":true,"dialect":"postgres",...}`).

### Option 2: GitHub Actions Schedule (Free on Public/Private Repo Quotas)
Create `.github/workflows/reminders-cron.yml` in the repository with a `schedule: - cron: '*/5 * * * *'` job that sends `curl -fsS -H "Authorization: Bearer ${{ secrets.CRON_SECRET }}" https://diksha-fitness.vercel.app/api/cron/reminders`. Note that GitHub Actions `schedule` can lag 3–10 minutes during busy hours; the 10-minute idempotent catch-up window handles this without missing or duplicating reminders.
