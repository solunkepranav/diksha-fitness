-- Phase 4 additions: Client of the Week & league transition tracking
ALTER TABLE client_profiles ADD COLUMN featured_week_at TEXT;
ALTER TABLE client_profiles ADD COLUMN prev_league TEXT;
