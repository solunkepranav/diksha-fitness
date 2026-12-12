# Reminder engine

Goal (from Diksha): the client must never miss a session. A reminder on session day tells them **what today's session is, and at what time**, and includes the **workout clip**. Typically 4 sessions per week.

## Reminder types
| kind | When | Content |
|---|---|---|
| `session_morning` | Session day at client's `morning_time` (default 07:00) | "Today: {title} at {time}. Diksha will cover: {plan summary}. Warm up with this clip: {clip}." |
| `session_pre` | `pre_session_minutes` before start (default 60) | "{title} starts at {time} in {location / online link}. Bring water + towel." |
| `daily_clip` | Non-session days at `morning_time` | "Rest-day move: {clip title} ({duration}). Tick it off to keep your streak." Also quote of the day. |
| `missed_followup` | 2 h after a session start if still `scheduled` | "We missed you today. Reschedule?" with a one-tap reschedule request to Diksha. No guilt language. |
| `streak_save` | 8 pm if streak ≥ 3 and nothing done today | "Your {n}-day streak is waiting. 2-minute clip?" |

## Channels
1. **Web Push** (PWA, installable; works on Android and iOS 16.4+ when added to Home Screen). Use `web-push` library + VAPID keys.
2. **Email** via Resend (fallback).
3. **WhatsApp**: v1 = a "Message Diksha on WhatsApp" deep link (`https://wa.me/<number>`) and a one-click **"Add session to calendar" (.ics)** file. Official WhatsApp Business API automation is a v2 option (needs Meta approval + paid templates); leave an adapter interface `lib/reminders/channels/whatsapp.ts` stubbed.
Respect quiet hours and per-channel toggles in `reminder_settings`.

## Scheduling
- Vercel Cron (or Supabase `pg_cron` + Edge Function) hits `/api/cron/reminders` **every 5 minutes**.
- The job: find due reminders in the next 5-min window per user timezone, skip those already in `reminder_log` (unique key prevents duplicates), send, log.
- Dev route `/api/dev/trigger-reminder?user=&kind=` (disabled in production) for testing acceptance criterion #5.

## Clip inside the reminder
- Push: notification deep-links to `/today`, where the clip autoplays muted with a poster.
- Email: thumbnail image linking to the clip page (do not embed `<video>` in email).
- Each session can carry one primary clip; Diksha picks it when scheduling. If none is set, fall back to a clip matching the session's `focus`.

## Admin controls
Diksha can: see the reminder log per client, send an ad-hoc nudge, bulk-create a recurring weekly schedule (e.g. Mon/Tue/Thu/Sat 7:00 am for 12 weeks).
