ALTER TABLE leads ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS contacted_at TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'callback_form';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS consent_at TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS phone_normalized TEXT NOT NULL DEFAULT '';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS ip_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS notified_at TEXT;

UPDATE leads SET status = 'new' WHERE status IS NULL OR status = '';
UPDATE leads SET source = 'callback_form' WHERE source IS NULL OR source = '';

CREATE INDEX IF NOT EXISTS idx_leads_status_created ON leads(status, created_at);
CREATE INDEX IF NOT EXISTS idx_leads_phone_created ON leads(phone_normalized, created_at);
CREATE INDEX IF NOT EXISTS idx_leads_ip_created ON leads(ip_hash, created_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
