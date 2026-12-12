# Product Requirements: Diksha Fitness

## Users
- **Visitor**: prospective client on the public site.
- **Client**: signed-up user with a personal profile and plan.
- **Admin (Diksha)**: sees everything, manages sessions, exports Excel.

## Core features

### A. Public portfolio (no login)
- Full-screen motion hero with Diksha's name, one-line promise, "Start your transformation" CTA.
- About Diksha (credentials, story, philosophy). Placeholders until she supplies content.
- Programs (e.g. Weight loss, Strength, Beginner, Online/1:1). Each: who it is for, sessions per week, what is included.
- Transformations: before/after + stats (e.g. "85 kg → 69 kg in 5 months"), shown **only with client consent**.
- Testimonials, FAQ, Contact/booking form (stores a `lead`), WhatsApp click-to-chat button, Instagram link.
- **Quote of the day** visible on the home page.
- Scroll-driven motion between sections (see `docs/06-motion-brief.md`).

### B. Client sign-up & onboarding
1. Sign up (email + password, and Google). Verify email.
2. Consent screen.
3. Multi-step intake form from `docs/08-intake-form.md` (the medical history review form). Save progress per step; allow resume.
4. Goals step: start weight, **target weight**, target date (optional), goal type, preferred session days/times, sessions per week (default 4).
5. Reminder preferences (push / email / WhatsApp link), reminder time of day, timezone.
6. Land on the dashboard.

### C. Client dashboard
- Greeting + **quote of the day**.
- **Today card**: if a session is today, show what Diksha will do in it (focus, exercises, duration) and the **time**; else show today's checklist and daily workout clip.
- **Weekly sessions ring** (e.g. 3 / 4 done).
- **Goal progress bar**: start → current → target (e.g. 85 → 69 → 65 kg, % complete).
- Charts: weight over time, measurements, sessions per week, streak calendar (monochrome).
- **Daily checklist**: workout clip watched/done, water, steps, protein/meals, sleep, custom items Diksha adds per client. Ticking earns XP.
- Badges wall, level, XP bar, streak counter.
- Log measurements (weight, waist, hips, chest, arms, thighs, optional progress photo, private).
- Profile page: edit details, medical history (versioned), goals, reminder settings, download/delete data.

### D. Sessions & reminders
- Diksha schedules sessions per client (or recurring weekly: default 4 per week). Fields: date/time, title, plan, mode (gym / online), clip(s).
- Reminder engine per `docs/04-reminders.md`: on session day, tell the client **what today's session is and the time**, with the **workout clip embedded/linked**; plus a daily clip nudge on non-session days; plus missed-session follow-up.

### E. Admin dashboard (Diksha only)
- Client list: search, filter (active / at risk / needs clearance), columns: name, current weight, goal progress, sessions this week, streak, last active.
- Client detail: everything above + notes (private), edit plan, schedule sessions, assign checklist items and clips.
- **Per-client Excel export** (button on client page) and optional "export all clients" which yields a **zip of individual Excel files** (never one merged sheet). Spec in `docs/05-excel-export.md`.
- Content tools: manage workout clips, quotes, badges catalog, testimonials (with consent flag), leads.

## Acceptance criteria
1. Public site loads in < 3 s on mobile 4G and is fully black & white.
2. A new user can sign up, complete consent + intake + goals, and reach the dashboard.
3. A different user can never read another user's data (RLS test).
4. Diksha can export a client's `.xlsx` containing all sheets in `docs/05-excel-export.md`.
5. A session scheduled for today produces a reminder containing the session title, time and a clip link at the configured time (test with a dev trigger).
6. Completing checklist items awards XP, updates streak, and unlocks at least the first 5 badges.
7. Quote of the day changes at local midnight and never repeats within 60 days.
8. Reduced-motion setting disables scroll-jacking.
9. Lighthouse mobile ≥ 85 on home.

## Out of scope for v1
Payments, native apps, public leaderboards, nutrition database, AI coach. (Mention as v2 ideas in `docs/PROGRESS.md`.)
