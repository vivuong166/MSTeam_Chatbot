CREATE TABLE IF NOT EXISTS gemini_display_limits (
  bot_instance_id TEXT NOT NULL,
  model TEXT NOT NULL,
  daily_limit INTEGER NOT NULL CHECK (daily_limit > 0),
  PRIMARY KEY (bot_instance_id, model)
);
