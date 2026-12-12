const fs = require('node:fs');
const path = require('node:path');

const BADGE_GLYPHS = {
  dumbbell: '<line x1="18" y1="32" x2="46" y2="32"/><rect x="12" y="22" width="6" height="20" rx="1"/><rect x="46" y="22" width="6" height="20" rx="1"/><line x1="8" y1="26" x2="8" y2="38"/><line x1="56" y1="26" x2="56" y2="38"/>',
  kettlebell: '<path d="M24 24v-4a8 8 0 0 1 16 0v4"/><path d="M18 30a14 14 0 0 1 28 0l-2 16a6 6 0 0 1-6 5H26a6 6 0 0 1-6-5l-2-16z"/><circle cx="32" cy="36" r="4"/>',
  flame: '<path d="M32 10c6 10 14 15 14 26a14 14 0 1 1-28 0c0-6 3-11 7-15 1 4 3 6 5 7 0-7 2-13 2-18z"/><path d="M32 34c3 3 5 6 5 10a5 5 0 0 1-10 0c0-3 2-6 5-10z"/>',
  calendar: '<rect x="14" y="18" width="36" height="34" rx="2"/><line x1="14" y1="28" x2="50" y2="28"/><line x1="24" y1="13" x2="24" y2="21"/><line x1="40" y1="13" x2="40" y2="21"/><path d="M24 39l5 5 11-11"/>',
  sunrise: '<line x1="10" y1="46" x2="54" y2="46"/><path d="M20 46a12 12 0 0 1 24 0"/><line x1="32" y1="16" x2="32" y2="26"/><line x1="18" y1="24" x2="23" y2="29"/><line x1="46" y1="24" x2="41" y2="29"/><line x1="12" y1="36" x2="17" y2="36"/><line x1="52" y1="36" x2="47" y2="36"/>',
  bolt: '<polygon points="35 12 18 35 30 35 27 52 46 28 34 28 35 12"/>',
  scale: '<rect x="14" y="14" width="36" height="36" rx="4"/><path d="M22 30a10 10 0 0 1 20 0"/><line x1="32" y1="30" x2="37" y2="22"/>',
  'tape-measure': '<circle cx="28" cy="32" r="14"/><circle cx="28" cy="32" r="5"/><path d="M28 46h22v-6H36"/><line x1="40" y1="40" x2="40" y2="43"/><line x1="45" y1="40" x2="45" y2="43"/>',
  'water-drop': '<path d="M32 12c8 12 14 20 14 28a14 14 0 0 1-28 0c0-8 6-16 14-28z"/><path d="M25 40a7 7 0 0 0 7 7"/>',
  shoe: '<path d="M16 42h32v6H16z"/><path d="M16 42V26l8 4 8-8 10 10 6 4v6"/>',
  medal: '<path d="M22 12l6 12h8l6-12"/><circle cx="32" cy="38" r="12"/><circle cx="32" cy="38" r="6"/>',
  crown: '<polygon points="12 46 16 22 26 32 32 16 38 32 48 22 52 46 12 46"/><line x1="12" y1="50" x2="52" y2="50"/>',
  mountain: '<polygon points="10 48 28 18 40 36 46 28 54 48 10 48"/><polyline points="22 28 28 31 34 27"/>',
  'heart-pulse': '<path d="M32 50S14 38 14 25a9 9 0 0 1 18-2 9 9 0 0 1 18 2c0 13-18 25-18 25z"/><polyline points="20 31 27 31 30 24 34 38 37 31 44 31"/>',
  lotus: '<path d="M32 16c5 8 5 18 0 26-5-8-5-18 0-26z"/><path d="M32 42c-10-2-16-10-16-18 7 2 13 8 16 18z"/><path d="M32 42c10-2 16-10 16-18-7 2-13 8-16 18z"/><line x1="18" y1="48" x2="46" y2="48"/>',
  clock: '<circle cx="32" cy="32" r="18"/><polyline points="32 21 32 32 40 37"/>',
  trophy: '<path d="M20 16h24v12a12 12 0 0 1-24 0V16z"/><path d="M20 20h-6a4 4 0 0 0 0 8h6"/><path d="M44 20h6a4 4 0 0 1 0 8h-6"/><line x1="32" y1="40" x2="32" y2="48"/><line x1="22" y1="48" x2="42" y2="48"/>',
  star: '<polygon points="32 12 38 25 52 27 42 37 44 51 32 44 20 51 22 37 12 27 26 25 32 12"/>',
  check: '<circle cx="32" cy="32" r="18"/><polyline points="22 33 29 40 43 25"/>',
  ring: '<circle cx="32" cy="32" r="17"/><polygon points="28 24 42 32 28 40 28 24"/>',
};

const BADGE_CATALOG = [
  // Getting Started (5)
  { id: 'profile-complete', name: 'Profile Complete', description: 'Completed medical intake, consent, and personal baseline.', category: 'Getting Started', tier: 1, icon_name: 'check', frame_shape: 'shield', rule: { type: 'profile_complete', target: 1 } },
  { id: 'day-one', name: 'Day One', description: 'Logged your very first daily checklist item.', category: 'Getting Started', tier: 1, icon_name: 'check', frame_shape: 'circle', rule: { type: 'checklist_total', target: 1 } },
  { id: 'first-step', name: 'First Step', description: 'Completed your first verified coaching session.', category: 'Getting Started', tier: 1, icon_name: 'shoe', frame_shape: 'circle', rule: { type: 'sessions_completed', target: 1 } },
  { id: 'first-measure', name: 'First Measure', description: 'Logged your baseline body measurement.', category: 'Getting Started', tier: 1, icon_name: 'tape-measure', frame_shape: 'diamond', rule: { type: 'measurements_count', target: 1 } },
  { id: 'reminder-set', name: 'Reminder Set', description: 'Configured quiet reminders for your training days.', category: 'Getting Started', tier: 1, icon_name: 'clock', frame_shape: 'circle', rule: { type: 'reminder_configured', target: 1 } },

  // Consistency (9)
  { id: 'streak-7', name: '7-Day Streak', description: 'Kept your daily rhythm alive for 7 straight days.', category: 'Consistency', tier: 1, icon_name: 'flame', frame_shape: 'hexagon', rule: { type: 'streak_best', target: 7 } },
  { id: 'streak-14', name: '14-Day Streak', description: 'Two full weeks of disciplined daily action.', category: 'Consistency', tier: 2, icon_name: 'flame', frame_shape: 'hexagon', rule: { type: 'streak_best', target: 14 } },
  { id: 'streak-30', name: '30-Day Streak', description: 'Thirty consecutive days of movement and habits.', category: 'Consistency', tier: 3, icon_name: 'flame', frame_shape: 'hexagon', rule: { type: 'streak_best', target: 30 } },
  { id: 'streak-60', name: '60-Day Streak', description: 'Two months unbroken — consistency is automatic.', category: 'Consistency', tier: 3, icon_name: 'flame', frame_shape: 'hexagon', rule: { type: 'streak_best', target: 60 } },
  { id: 'streak-100', name: '100-Day Streak', description: 'One hundred days of unstoppable steady effort.', category: 'Consistency', tier: 4, icon_name: 'crown', frame_shape: 'hexagon', rule: { type: 'streak_best', target: 100 } },
  { id: 'perfect-week', name: 'Perfect Week', description: 'Completed every planned session in a Mon–Sun week.', category: 'Consistency', tier: 2, icon_name: 'calendar', frame_shape: 'shield', rule: { type: 'perfect_weeks', target: 1 } },
  { id: 'month-strong', name: 'Month Strong', description: 'Logged 4 perfect weeks of planned sessions.', category: 'Consistency', tier: 3, icon_name: 'calendar', frame_shape: 'shield', rule: { type: 'perfect_weeks', target: 4 } },
  { id: 'quarter-club', name: 'Quarter Club', description: 'Logged 12 perfect weeks — a full quarter of mastery.', category: 'Consistency', tier: 4, icon_name: 'trophy', frame_shape: 'shield', rule: { type: 'perfect_weeks', target: 12 } },
  { id: 'rest-wisely', name: 'Rest Wisely', description: 'Protected your streak cleanly using a weekly Rest Token.', category: 'Consistency', tier: 1, icon_name: 'lotus', frame_shape: 'circle', rule: { type: 'rest_token_used', target: 1 } },

  // Sessions (6)
  { id: 'sessions-1', name: 'Show Up', description: 'Verified 1 session on the gym floor or online.', category: 'Sessions', tier: 1, icon_name: 'dumbbell', frame_shape: 'circle', rule: { type: 'sessions_completed', target: 1 } },
  { id: 'sessions-10', name: '10 Sessions', description: 'Completed 10 verified coached sessions.', category: 'Sessions', tier: 2, icon_name: 'dumbbell', frame_shape: 'circle', rule: { type: 'sessions_completed', target: 10 } },
  { id: 'sessions-25', name: '25 Sessions', description: 'Completed 25 verified sessions with Diksha.', category: 'Sessions', tier: 2, icon_name: 'kettlebell', frame_shape: 'hexagon', rule: { type: 'sessions_completed', target: 25 } },
  { id: 'sessions-50', name: '50 Sessions', description: 'Half-century of verified training hours.', category: 'Sessions', tier: 3, icon_name: 'kettlebell', frame_shape: 'hexagon', rule: { type: 'sessions_completed', target: 50 } },
  { id: 'sessions-100', name: '100 Sessions', description: 'Century club — 100 verified sessions.', category: 'Sessions', tier: 4, icon_name: 'mountain', frame_shape: 'shield', rule: { type: 'sessions_completed', target: 100 } },
  { id: 'sessions-200', name: '200 Sessions', description: 'Two hundred sessions of elite physical discipline.', category: 'Sessions', tier: 4, icon_name: 'crown', frame_shape: 'diamond', rule: { type: 'sessions_completed', target: 200 } },

  // Habits (13)
  { id: 'water-7', name: 'Hydration Hero I', description: 'Hit your daily water target on 7 days.', category: 'Habits', tier: 1, icon_name: 'water-drop', frame_shape: 'circle', rule: { type: 'item_days', itemId: 'chk-water', target: 7 } },
  { id: 'water-30', name: 'Hydration Hero II', description: 'Hit your daily water target on 30 days.', category: 'Habits', tier: 3, icon_name: 'water-drop', frame_shape: 'circle', rule: { type: 'item_days', itemId: 'chk-water', target: 30 } },
  { id: 'steps-7', name: 'Step Master I', description: 'Hit 8,500+ daily steps on 7 days.', category: 'Habits', tier: 1, icon_name: 'shoe', frame_shape: 'diamond', rule: { type: 'item_days', itemId: 'chk-steps', target: 7 } },
  { id: 'steps-30', name: 'Step Master II', description: 'Hit 8,500+ daily steps on 30 days.', category: 'Habits', tier: 3, icon_name: 'shoe', frame_shape: 'diamond', rule: { type: 'item_days', itemId: 'chk-steps', target: 30 } },
  { id: 'protein-7', name: 'Protein Pro I', description: 'Hit your daily protein target on 7 days.', category: 'Habits', tier: 1, icon_name: 'bolt', frame_shape: 'hexagon', rule: { type: 'item_days', itemId: 'chk-protein', target: 7 } },
  { id: 'protein-30', name: 'Protein Pro II', description: 'Hit your daily protein target on 30 days.', category: 'Habits', tier: 3, icon_name: 'bolt', frame_shape: 'hexagon', rule: { type: 'item_days', itemId: 'chk-protein', target: 30 } },
  { id: 'mobility-7', name: 'Recovery Keeper', description: 'Completed post-session mobility & recovery 7 times.', category: 'Habits', tier: 2, icon_name: 'lotus', frame_shape: 'circle', rule: { type: 'item_days', itemId: 'chk-mobility', target: 7 } },
  { id: 'clean-sweep-1', name: 'Clean Sweep I', description: 'Completed 100% of your daily checklist on 1 day.', category: 'Habits', tier: 1, icon_name: 'star', frame_shape: 'shield', rule: { type: 'full_checklist_days', target: 1 } },
  { id: 'clean-sweep-7', name: 'Clean Sweep II', description: 'Completed 100% of your daily checklist on 7 days.', category: 'Habits', tier: 2, icon_name: 'star', frame_shape: 'shield', rule: { type: 'full_checklist_days', target: 7 } },
  { id: 'clean-sweep-30', name: 'Clean Sweep III', description: 'Completed 100% of your daily checklist on 30 days.', category: 'Habits', tier: 4, icon_name: 'star', frame_shape: 'shield', rule: { type: 'full_checklist_days', target: 30 } },
  { id: 'clips-20', name: 'Clip Crusher I', description: 'Watched 20 daily warm-up or mobility clips.', category: 'Habits', tier: 2, icon_name: 'ring', frame_shape: 'diamond', rule: { type: 'clips_watched', target: 20 } },
  { id: 'clips-50', name: 'Clip Crusher II', description: 'Watched 50 daily warm-up or mobility clips.', category: 'Habits', tier: 3, icon_name: 'ring', frame_shape: 'diamond', rule: { type: 'clips_watched', target: 50 } },
  { id: 'clips-100', name: 'Clip Crusher III', description: 'Watched 100 daily warm-up or mobility clips.', category: 'Habits', tier: 4, icon_name: 'trophy', frame_shape: 'diamond', rule: { type: 'clips_watched', target: 100 } },

  // Time of Day (3)
  { id: 'early-bird', name: 'Early Bird', description: 'Completed 5 verified sessions before 8:00 AM local time.', category: 'Time of Day', tier: 2, icon_name: 'sunrise', frame_shape: 'circle', rule: { type: 'sessions_before_hour', hour: 8, target: 5 } },
  { id: 'night-owl', name: 'Night Owl', description: 'Completed 5 verified sessions at or after 7:00 PM local time.', category: 'Time of Day', tier: 2, icon_name: 'clock', frame_shape: 'circle', rule: { type: 'sessions_after_hour', hour: 19, target: 5 } },
  { id: 'weekend-warrior', name: 'Weekend Warrior', description: 'Completed 5 verified sessions on Saturdays or Sundays.', category: 'Time of Day', tier: 2, icon_name: 'bolt', frame_shape: 'hexagon', rule: { type: 'weekend_sessions', target: 5 } },

  // Progress (7, neutral wording toward goal)
  { id: 'delta-2', name: 'First 2 kg Shift', description: 'Moved 2 kg toward your personal target.', category: 'Progress', tier: 1, icon_name: 'scale', frame_shape: 'diamond', rule: { type: 'goal_kg_delta', target: 2 } },
  { id: 'delta-5', name: '5 kg Milestone', description: 'Moved 5 kg toward your personal target.', category: 'Progress', tier: 2, icon_name: 'scale', frame_shape: 'diamond', rule: { type: 'goal_kg_delta', target: 5 } },
  { id: 'delta-10', name: '10 kg Milestone', description: 'Moved 10 kg toward your personal target.', category: 'Progress', tier: 3, icon_name: 'medal', frame_shape: 'diamond', rule: { type: 'goal_kg_delta', target: 10 } },
  { id: 'goal-halfway', name: 'Halfway Mark', description: 'Reached 50% of your target path.', category: 'Progress', tier: 2, icon_name: 'mountain', frame_shape: 'shield', rule: { type: 'goal_pct', target: 50 } },
  { id: 'goal-almost', name: 'Almost There', description: 'Reached 90% of your target path.', category: 'Progress', tier: 3, icon_name: 'mountain', frame_shape: 'shield', rule: { type: 'goal_pct', target: 90 } },
  { id: 'goal-reached', name: 'Goal Reached', description: 'Reached 100% of your target milestone.', category: 'Progress', tier: 4, icon_name: 'trophy', frame_shape: 'diamond', rule: { type: 'goal_pct', target: 100 } },
  { id: 'maintainer-30', name: 'Maintainer', description: 'Held within ±1 kg of your target for 30 days.', category: 'Progress', tier: 4, icon_name: 'heart-pulse', frame_shape: 'shield', rule: { type: 'maintained_days', target: 30 } },

  // Resilience (2)
  { id: 'comeback', name: 'Comeback', description: 'Returned cleanly after 7+ days away.', category: 'Resilience', tier: 2, icon_name: 'heart-pulse', frame_shape: 'circle', rule: { type: 'comeback_events', target: 1 } },
  { id: 'back-stronger', name: 'Back Stronger', description: 'Returned from a break and completed a perfect week.', category: 'Resilience', tier: 3, icon_name: 'medal', frame_shape: 'hexagon', rule: { type: 'back_stronger', target: 1 } },

  // Community (3, unlocked via leaderboard/challenges)
  { id: 'podium', name: 'Podium', description: 'Finished top 3 in a weekly consistency board.', category: 'Community', tier: 3, icon_name: 'trophy', frame_shape: 'shield', rule: { type: 'podium_week', target: 1 } },
  { id: 'top-10-month', name: 'Top 10 Month', description: 'Finished top 10 in a monthly consistency board.', category: 'Community', tier: 2, icon_name: 'medal', frame_shape: 'hexagon', rule: { type: 'top_10_month', target: 1 } },
  { id: 'rising-star', name: 'Rising Star', description: 'Climbed the most ranks on a weekly board.', category: 'Community', tier: 3, icon_name: 'star', frame_shape: 'diamond', rule: { type: 'rising_star', target: 1 } },
];

function writeBadgeSvgFiles(outDir = path.join(__dirname, '..', '..', 'public', 'icons', 'badges')) {
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  for (const [name, inner] of Object.entries(BADGE_GLYPHS)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>\n`;
    fs.writeFileSync(path.join(outDir, `${name}.svg`), svg, 'utf8');
  }
  return Object.keys(BADGE_GLYPHS).length;
}

module.exports = {
  BADGE_GLYPHS,
  BADGE_CATALOG,
  writeBadgeSvgFiles,
};
