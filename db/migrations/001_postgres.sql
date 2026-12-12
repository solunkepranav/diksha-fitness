-- Diksha Fitness v2 Postgres Schema (Neon / Supabase compatible)

CREATE TABLE IF NOT EXISTS schema_migrations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('client', 'admin')),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  email_verified INTEGER NOT NULL DEFAULT 0,
  must_reset_password INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  window_start TEXT NOT NULL,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_client_id TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',
  ip TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS client_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  telephone TEXT NOT NULL DEFAULT '',
  dob TEXT NOT NULL DEFAULT '',
  height_cm TEXT NOT NULL DEFAULT '',
  emergency_contact TEXT NOT NULL DEFAULT '',
  emergency_relationship TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  emergency_phone TEXT NOT NULL DEFAULT '',
  physician_name TEXT NOT NULL DEFAULT '',
  physician_specialty TEXT NOT NULL DEFAULT '',
  physician_address TEXT NOT NULL DEFAULT '',
  physician_phone TEXT NOT NULL DEFAULT '',
  medical_enc TEXT NOT NULL,
  medical_iv TEXT NOT NULL,
  medical_tag TEXT NOT NULL,
  needs_clearance INTEGER NOT NULL DEFAULT 0,
  clearance_flags_json TEXT NOT NULL DEFAULT '[]',
  consent_at TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  consent_public INTEGER NOT NULL DEFAULT 0,
  public_quote TEXT,
  primary_goal TEXT NOT NULL DEFAULT 'Fat Loss & Lean Tone',
  starting_weight_kg DOUBLE PRECISION NOT NULL,
  target_weight_kg DOUBLE PRECISION NOT NULL,
  weekly_sessions_target INTEGER NOT NULL DEFAULT 4,
  preferred_time TEXT NOT NULL DEFAULT '07:00 AM',
  recurring_plan_json TEXT NOT NULL DEFAULT '[]',
  trainer_notes TEXT NOT NULL DEFAULT '',
  duration_months INTEGER NOT NULL DEFAULT 1,
  hide_weight_numbers INTEGER NOT NULL DEFAULT 0,
  leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
  display_alias TEXT,
  avatar_monogram TEXT,
  league TEXT NOT NULL DEFAULT 'Starter',
  xp_total INTEGER NOT NULL DEFAULT 0,
  level_num INTEGER NOT NULL DEFAULT 1,
  streak_current INTEGER NOT NULL DEFAULT 0,
  streak_best INTEGER NOT NULL DEFAULT 0,
  rest_token_week TEXT,
  last_active_date TEXT,
  featured_week_at TEXT,
  prev_league TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_alias_lower ON client_profiles (LOWER(display_alias)) WHERE display_alias IS NOT NULL;

CREATE TABLE IF NOT EXISTS medical_history_versions (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_num INTEGER NOT NULL,
  medical_enc TEXT NOT NULL,
  medical_iv TEXT NOT NULL,
  medical_tag TEXT NOT NULL,
  needs_clearance INTEGER NOT NULL DEFAULT 0,
  clearance_flags_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (client_id, version_num)
);

CREATE TABLE IF NOT EXISTS clips (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  preset_key TEXT NOT NULL,
  video_url TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  duration_sec INTEGER NOT NULL DEFAULT 45,
  cues TEXT NOT NULL DEFAULT '',
  is_rest_day INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at TEXT NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 45,
  title TEXT NOT NULL,
  plan_json TEXT NOT NULL DEFAULT '{}',
  mode TEXT NOT NULL DEFAULT 'gym' CHECK (mode IN ('gym', 'online')),
  location TEXT NOT NULL DEFAULT 'Diksha Studio',
  clip_id TEXT REFERENCES clips(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'pending_verification', 'completed', 'missed', 'cancelled', 'rescheduled')),
  checkin_code_used TEXT,
  verified_by_trainer INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  trainer_note TEXT NOT NULL DEFAULT '',
  rescheduled_to_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  reschedule_requested_at TEXT,
  reschedule_note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (client_id, starts_at)
);

CREATE TABLE IF NOT EXISTS gym_checkin_codes (
  id TEXT PRIMARY KEY,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  valid_from TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  regenerated_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS checklist_items (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  category TEXT NOT NULL,
  xp_amount INTEGER NOT NULL DEFAULT 10,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS checklist_logs (
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES checklist_items(id) ON DELETE CASCADE,
  log_date TEXT NOT NULL,
  done_at TEXT NOT NULL,
  PRIMARY KEY (client_id, item_id, log_date)
);

CREATE TABLE IF NOT EXISTS measurements (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recorded_date TEXT NOT NULL,
  weight_kg DOUBLE PRECISION NOT NULL,
  waist_cm DOUBLE PRECISION,
  chest_cm DOUBLE PRECISION,
  hip_cm DOUBLE PRECISION,
  arm_cm DOUBLE PRECISION,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS xp_events (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  event_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (client_id, reason, ref_id)
);

CREATE TABLE IF NOT EXISTS daily_activity (
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_date TEXT NOT NULL,
  had_checklist INTEGER NOT NULL DEFAULT 0,
  had_session INTEGER NOT NULL DEFAULT 0,
  had_clip INTEGER NOT NULL DEFAULT 0,
  used_rest_token INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (client_id, activity_date)
);

CREATE TABLE IF NOT EXISTS badges (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 1,
  icon_name TEXT NOT NULL,
  frame_shape TEXT NOT NULL DEFAULT 'circle',
  rule_json TEXT NOT NULL DEFAULT '{}',
  sort_order INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS user_badges (
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_id TEXT NOT NULL REFERENCES badges(id) ON DELETE CASCADE,
  earned_at TEXT NOT NULL,
  PRIMARY KEY (client_id, badge_id)
);

CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
  id TEXT PRIMARY KEY,
  board_type TEXT NOT NULL,
  period_key TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sessions_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  checklist_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  streak_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  clip_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  consistency_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  rank_num INTEGER NOT NULL,
  prev_rank INTEGER,
  computed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  metric TEXT NOT NULL,
  target_value INTEGER NOT NULL,
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL,
  is_team INTEGER NOT NULL DEFAULT 0,
  badge_id TEXT REFERENCES badges(id) ON DELETE SET NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS challenge_members (
  challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_name TEXT,
  progress_value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (challenge_id, client_id)
);

CREATE TABLE IF NOT EXISTS reminder_preferences (
  client_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push_enabled INTEGER NOT NULL DEFAULT 1,
  email_enabled INTEGER NOT NULL DEFAULT 1,
  morning_time TEXT NOT NULL DEFAULT '07:00',
  pre_session_min INTEGER NOT NULL DEFAULT 60,
  rest_day_nudge INTEGER NOT NULL DEFAULT 0,
  streak_nudge INTEGER NOT NULL DEFAULT 0,
  quiet_start TEXT NOT NULL DEFAULT '22:00',
  quiet_end TEXT NOT NULL DEFAULT '06:00'
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reminder_log (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  UNIQUE (client_id, session_id, kind, channel)
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_email_verifications_user ON email_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log(actor_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_log_target ON audit_log(target_client_id, created_at);
CREATE INDEX IF NOT EXISTS idx_med_versions_client ON medical_history_versions(client_id, version_num);
CREATE INDEX IF NOT EXISTS idx_sessions_client_starts ON sessions(client_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_sessions_status_starts ON sessions(status, starts_at);
CREATE INDEX IF NOT EXISTS idx_checkin_codes_session ON gym_checkin_codes(session_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_checklist_items_client ON checklist_items(client_id, active);
CREATE INDEX IF NOT EXISTS idx_checklist_logs_date ON checklist_logs(client_id, log_date);
CREATE INDEX IF NOT EXISTS idx_measurements_client_date ON measurements(client_id, recorded_date, created_at);
CREATE INDEX IF NOT EXISTS idx_xp_events_client_date ON xp_events(client_id, event_date);
CREATE INDEX IF NOT EXISTS idx_daily_activity_client ON daily_activity(client_id, activity_date);
CREATE INDEX IF NOT EXISTS idx_leaderboard_board ON leaderboard_snapshots(board_type, period_key, rank_num);
CREATE INDEX IF NOT EXISTS idx_reminder_log_client ON reminder_log(client_id, sent_at);
