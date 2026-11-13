CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('teams', 'api')),
  user_key TEXT NOT NULL,
  identity_type TEXT NOT NULL CHECK (identity_type IN ('teams', 'anonymous')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source, user_key)
);

CREATE TABLE IF NOT EXISTS chat_interactions (
  id UUID PRIMARY KEY,
  request_id UUID NOT NULL UNIQUE,
  conversation_id UUID NOT NULL REFERENCES conversations(id),
  source TEXT NOT NULL CHECK (source IN ('teams', 'api')),
  source_message_id TEXT,
  deduplication_key TEXT NOT NULL UNIQUE,
  user_message TEXT NOT NULL,
  assistant_answer TEXT,
  intent TEXT,
  tool_name TEXT,
  course_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  final_prompt JSONB,
  tool_request JSONB,
  tool_response_summary JSONB,
  model_name TEXT,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  status TEXT NOT NULL CHECK (status IN ('processing', 'success', 'failed', 'tool_error', 'model_error', 'rate_limited')),
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interactions_conversation_created
  ON chat_interactions(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interactions_created
  ON chat_interactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_user_created
  ON messages(user_id, created_at DESC);
