BEGIN;

-- Existing conversations and messages have no verified ownership evidence.
-- Leave them in place as legacy data; do not automatically assign an owner.
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS identity_scope TEXT NOT NULL DEFAULT 'legacy';

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES conversations(id);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages(conversation_id, created_at DESC)
  WHERE conversation_id IS NOT NULL;

COMMIT;
