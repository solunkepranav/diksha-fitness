ALTER TABLE reminder_preferences ADD COLUMN channel TEXT NOT NULL DEFAULT 'push';
ALTER TABLE reminder_preferences ADD COLUMN pre_session_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reminder_preferences ADD COLUMN whatsapp_opt_in_at TEXT;
ALTER TABLE reminder_preferences ADD COLUMN whatsapp_opt_out_at TEXT;
ALTER TABLE reminder_preferences ADD COLUMN whatsapp_number TEXT NOT NULL DEFAULT '';

UPDATE reminder_preferences SET email_enabled = 0;

ALTER TABLE reminder_log ADD COLUMN status TEXT NOT NULL DEFAULT 'sent';
ALTER TABLE reminder_log ADD COLUMN error TEXT NOT NULL DEFAULT '';
ALTER TABLE reminder_log ADD COLUMN provider_message_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_reminder_log_provider_msg ON reminder_log(provider_message_id);
CREATE INDEX IF NOT EXISTS idx_reminder_log_client_sent ON reminder_log(client_id, sent_at);

ALTER TABLE sessions ADD COLUMN confirmed_at TEXT;
ALTER TABLE sessions ADD COLUMN missed_dismissed_at TEXT;
