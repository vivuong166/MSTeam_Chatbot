CREATE TABLE IF NOT EXISTS gemini_control (
  bot_instance_id TEXT PRIMARY KEY,
  primary_model TEXT NOT NULL,
  fallback_models JSONB NOT NULL DEFAULT '[]',
  auto_fallback BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE IF NOT EXISTS gemini_call_log (
  id BIGSERIAL PRIMARY KEY,
  bot_instance_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  outcome TEXT NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS gemini_call_log_date_idx ON gemini_call_log (bot_instance_id, created_at);
