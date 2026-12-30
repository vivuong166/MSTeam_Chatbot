import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { MessageRepository } from "./messageRepository";

test("reads and writes messages by server-provided conversation ID", async () => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const db = { async query(sql: string, values: unknown[]) { calls.push({ sql, values }); return { rows: [] }; } };
  const repo = new MessageRepository(db as unknown as Pick<Pool, "query">);
  await repo.add("conversation-a", "user", "example");
  await repo.getRecent("conversation-a");
  assert.match(calls[0].sql, /conversation_id/);
  assert.deepEqual(calls[0].values, ["conversation:conversation-a", "conversation-a", "user", "example"]);
  assert.match(calls[1].sql, /WHERE conversation_id = \$1/);
  assert.match(calls[1].sql, /ORDER BY created_at DESC, id DESC/);
  assert.deepEqual(calls[1].values, ["conversation-a", 10]);
  assert.doesNotMatch(calls[1].sql, /WHERE user_id/);
});
