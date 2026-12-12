# Gamification (monochrome, consistency-first)

Principle: reward **showing up**, not just the number on the scale. Never shame. No public leaderboards in v1.

## XP
| Action | XP |
|---|---|
| Complete a session (Diksha marks it, or client checks in) | 100 |
| Do the daily workout clip | 30 |
| Each checklist item | 10 (Diksha can set per item) |
| Full checklist day bonus | 20 |
| Log measurements | 25 |
| Weekly sessions goal met (e.g. 4/4) | 150 |
Level = floor(sqrt(total_xp / 100)) + 1. Level names (text only): Starter, Mover, Regular, Athlete, Elite, Icon.

## Streaks
- Daily streak = at least one checklist item **or** a session that day. One "rest token" per week keeps a streak alive (rest days are healthy).
- Show streak flame as a **black/white icon** with count; a grey broken state is neutral, with a "Start again today" CTA.

## Progress bars & rings (all B&W)
1. **Goal bar**: start → current → target. Example: 85 → 69 → 65 kg = (85-69)/(85-65) = 80%. Handle gain goals too (reverse direction).
2. **Weekly session ring**: completed / planned this week.
3. **XP bar** to next level.
4. **Streak calendar**: filled square = active day, outline = none.

## Badge catalog (seed in `badges`)
First Step (profile done) · Day One (first checklist) · Show Up (first session) · 7-Day Streak · 30-Day Streak · 100-Day Streak · Perfect Week (all sessions in a week) · Month Strong (4 perfect weeks) · Clip Crusher (20 clips done) · First 5 (5 kg lost/gained toward goal) · First 10 · Halfway (50% of goal) · Almost There (90%) · Goal Reached · Measured (10 logs) · Early Bird (5 sessions before 8 am) · Comeback (return after 7+ days away).
Badge art: simple geometric monochrome SVG (circle/hexagon outline, bold glyph). Unlock animation: ink-fill from centre, 600 ms, reduced-motion = instant.

## Safety guardrails
- Do not award XP for weight lost per week beyond a healthy pace; reward *logging* instead. If a client's loss exceeds ~1 kg/week for 4+ weeks, show Diksha an admin flag "Review pace" (no client-facing alert).
- Allow the client to hide weight numbers (show only % progress).
- Celebrate non-scale wins: strength, energy, measurements, consistency.

## Implementation
`lib/xp.ts` with pure functions + tests: `awardXp`, `computeLevel`, `computeStreak`, `evaluateBadges`. Run evaluation in a Postgres function or server action after each log.
