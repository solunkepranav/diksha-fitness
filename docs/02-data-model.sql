-- Supabase / Postgres schema. Put in supabase/migrations/0001_init.sql
create extension if not exists "pgcrypto";

create type user_role as enum ('client','admin');
create type yn_unknown as enum ('yes','no','unknown');

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role user_role not null default 'client',
  full_name text not null,
  phone text, dob date, height_cm numeric(5,1),
  address text, timezone text not null default 'Asia/Kolkata',
  language text not null default 'en',
  avatar_url text,
  consent_at timestamptz, consent_version text,
  onboarding_step int not null default 0, onboarding_done boolean not null default false,
  needs_clearance boolean not null default false,
  created_at timestamptz not null default now()
);

create table emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  name text, relationship text, phone text, address text
);

create table physicians (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  name text, specialty text, phone text, address text
);

-- Versioned: insert a new row when answers change; latest row wins.
create table medical_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  under_doctor_care boolean, under_doctor_care_notes text,
  last_physical_date date, last_physical_unknown boolean default false,
  had_stress_test yn_unknown, stress_test_result text check (stress_test_result in ('normal','abnormal')),
  takes_medication boolean, recently_hospitalized boolean, hospitalized_notes text,
  smokes boolean, pregnant boolean, alcohol_gt3_week boolean, stress_high boolean, active_most_days boolean,
  high_bp boolean, high_cholesterol boolean, diabetes boolean,
  fam_heart_attack_u55 boolean, fam_stroke_u55 boolean, fam_high_bp_u55 boolean,
  injuries text, surgeries text, allergies text, food_pref text,
  sleep_hours numeric(3,1), water_litres numeric(3,1), occupation text,
  experience text, equipment text, why_now text, biggest_obstacle text,
  created_at timestamptz not null default now()
);

create table medications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  medicine text not null, reason text
);

create table goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  goal_type text not null default 'weight_loss',  -- weight_loss | muscle_gain | strength | general
  start_weight_kg numeric(5,1), target_weight_kg numeric(5,1),
  start_date date not null default current_date, target_date date,
  sessions_per_week int not null default 4,
  active boolean not null default true
);

create table measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  measured_on date not null default current_date,
  weight_kg numeric(5,1), waist_cm numeric(5,1), hips_cm numeric(5,1),
  chest_cm numeric(5,1), arm_cm numeric(5,1), thigh_cm numeric(5,1),
  body_fat_pct numeric(4,1), photo_path text, note text,
  unique (user_id, measured_on)
);

create table workout_clips (
  id uuid primary key default gen_random_uuid(),
  title text not null, description text,
  video_url text not null, poster_url text,
  duration_sec int, focus text,   -- e.g. 'legs','upper','cardio','mobility'
  created_at timestamptz not null default now()
);

create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  starts_at timestamptz not null, duration_min int not null default 60,
  title text not null,                 -- "Leg day + core"
  plan text,                           -- what Diksha will do today
  mode text not null default 'gym',    -- gym | online
  location text, meeting_url text,
  clip_id uuid references workout_clips(id),
  status text not null default 'scheduled', -- scheduled|completed|missed|cancelled
  completed_at timestamptz, trainer_note text,
  recurrence_id uuid
);
create index on sessions (user_id, starts_at);

create table checklist_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade, -- null = default for everyone
  label text not null, kind text not null default 'habit', -- workout_clip|habit|water|steps|sleep|custom
  xp int not null default 10, active boolean not null default true, sort int default 0
);

create table checklist_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  template_id uuid not null references checklist_templates(id) on delete cascade,
  log_date date not null, done_at timestamptz not null default now(),
  unique (user_id, template_id, log_date)
);

create table xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  amount int not null, reason text not null, ref_id uuid,
  created_at timestamptz not null default now()
);

create table badges (
  code text primary key, name text not null, description text not null,
  icon text not null,  -- monochrome SVG name
  rule jsonb not null  -- e.g. {"type":"streak","days":7}
);

create table user_badges (
  user_id uuid not null references profiles(id) on delete cascade,
  badge_code text not null references badges(code),
  earned_at timestamptz not null default now(),
  primary key (user_id, badge_code)
);

create table quotes (
  id serial primary key, text text not null, author text,
  active boolean not null default true, last_shown date
);

create table reminder_settings (
  user_id uuid primary key references profiles(id) on delete cascade,
  push boolean default true, email boolean default true, whatsapp_link boolean default false,
  morning_time time default '07:00', pre_session_minutes int default 60,
  daily_clip_nudge boolean default true, quiet_start time default '22:00', quiet_end time default '06:00'
);

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null
);

create table reminder_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  session_id uuid references sessions(id) on delete set null,
  kind text not null,  -- session_morning|session_pre|daily_clip|missed_followup
  channel text not null, sent_at timestamptz not null default now(), status text default 'sent',
  unique (user_id, session_id, kind, channel)
);

create table trainer_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  note text not null, created_at timestamptz default now()
);

create table testimonials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete set null,
  display_name text not null, quote text, duration_months int,
  start_weight_kg numeric(5,1), end_weight_kg numeric(5,1),
  before_path text, after_path text,
  consent_public boolean not null default false, published boolean not null default false
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text, email text, goal text, message text,
  created_at timestamptz default now()
);

-- ---------- RLS ----------
create or replace function is_admin() returns boolean language sql stable security definer as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'admin') $$;

-- Owner-or-admin tables
do $$
declare t text;
begin
  foreach t in array array['profiles','emergency_contacts','physicians','medical_history','medications',
    'goals','measurements','sessions','checklist_logs','xp_events','user_badges','reminder_settings',
    'push_subscriptions','reminder_log']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

create policy "own profile" on profiles for select using (id = auth.uid() or is_admin());
create policy "update own profile" on profiles for update using (id = auth.uid() or is_admin())
  with check ((id = auth.uid() and role = 'client') or is_admin());   -- clients cannot self-promote
create policy "insert own profile" on profiles for insert with check (id = auth.uid() and role = 'client');

-- Repeat this pattern for every table that has user_id (generate in a loop in the migration):
-- create policy "owner all" on <table> for all using (user_id = auth.uid() or is_admin())
--   with check (user_id = auth.uid() or is_admin());
-- Exceptions: sessions + xp_events + user_badges + reminder_log are INSERT/UPDATE by admin or server only (clients may update checklist_logs and read the rest).

-- Public/readable content
alter table quotes enable row level security;
create policy "read quotes" on quotes for select using (true);
create policy "admin quotes" on quotes for all using (is_admin());
alter table badges enable row level security;
create policy "read badges" on badges for select using (true);
alter table workout_clips enable row level security;
create policy "auth read clips" on workout_clips for select using (auth.role() = 'authenticated');
create policy "admin clips" on workout_clips for all using (is_admin());
alter table testimonials enable row level security;
create policy "public testimonials" on testimonials for select using (published and consent_public);
create policy "admin testimonials" on testimonials for all using (is_admin());
alter table leads enable row level security;
create policy "anyone can submit lead" on leads for insert with check (true);
create policy "admin reads leads" on leads for select using (is_admin());
