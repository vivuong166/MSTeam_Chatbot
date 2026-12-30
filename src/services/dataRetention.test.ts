import assert from "node:assert/strict";
import test from "node:test";
import { DataRetention } from "./dataRetention";

test("expires only local-v1 rows at the approved 30-day cutoff", async () => {
  const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];
  const retention = new DataRetention({ async query(sql: string, values?: unknown[]) {
    calls.push({ sql, values }); return { rows: [] };
  } } as never);
  await retention.purgeExpired(new Date("2026-12-13T00:00:00Z"));
  assert.equal(calls.length, 4);
  assert.ok(calls.every(call => call.sql.includes("identity_scope = 'local-v1'")));
  assert.ok(calls.every(call => (call.values?.[0] as Date).toISOString() === "2026-11-13T00:00:00.000Z"));
  assert.match(calls[1].sql, /status <> 'processing'/);
});

test("manual deletion is scoped to one local conversation in one transaction", async () => {
  const calls: Array<{ sql: string; values: unknown[] | undefined }> = [];
  const client = { async query(sql: string, values?: unknown[]) {
    calls.push({ sql, values });
    return { rowCount: sql.startsWith("SELECT id") ? 1 : 0, rows: sql.startsWith("SELECT id") ? [{ id: "conversation-a" }] : [] };
  }, release() {} };
  const retention = new DataRetention({ async connect() { return client; } } as never);
  assert.equal(await retention.deleteLocalConversation("conversation-a"), true);
  assert.equal(calls[0].sql, "BEGIN");
  assert.match(calls[1].sql, /identity_scope = 'local-v1' FOR UPDATE/);
  assert.ok(calls.slice(1, -1).every(call => call.values?.[0] === "conversation-a"));
  assert.equal(calls.at(-1)?.sql, "COMMIT");
});
