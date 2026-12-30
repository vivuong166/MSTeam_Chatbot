import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { ConversationContextRepository, validateConversationContext } from "./conversationContextRepository";
import { AppError } from "../utils/appError";

test("validates stored context and rejects malformed course or pending data", () => {
  const valid = { courses: ["IT4060"], pending: { kind: "course", question: "Vẽ cây môn này", candidates: ["IT4060"] },
    program: { name: "Kỹ thuật Máy tính", file: "program.xlsx", version: "v2023" } };
  assert.deepEqual(validateConversationContext(valid), valid);
  const scenario = { courses: ["IT3030"], conditionTargets: ["IT4210", "IT4735"],
    pending: { kind: "scenario", candidates: ["IT4210", "IT4735"], studied: ["IT3030"] } };
  assert.deepEqual(validateConversationContext(scenario), scenario);
  assert.deepEqual(validateConversationContext({ courses: [], pending: { kind: "direction", code: "IT1010" } }),
    { courses: [], pending: { kind: "direction", code: "IT1010" } });
  assert.deepEqual(validateConversationContext({ courses: [], pending: { kind: "scope", question: "IT1010", codes: ["IT1010"], includeForward: true } }),
    { courses: [], pending: { kind: "scope", question: "IT1010", codes: ["IT1010"], includeForward: true } });
  for (const invalid of [{ courses: ["bad-code"] }, { courses: ["IT4060", "IT4060"] },
    { courses: [], pending: { kind: "scope", question: "x", codes: [] } },
    { courses: [], conditionTargets: ["IT4210", "IT4210"] },
    { courses: [], pending: { kind: "scenario", candidates: ["IT4210"], studied: ["IT3030"] } },
    { courses: [], program: { name: "A", file: "x", version: 123 } }]) {
    assert.throws(() => validateConversationContext(invalid));
  }
});

test("reads and writes only the supplied server conversation ID", async () => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const db = { async query(sql: string, values: unknown[]) {
    calls.push({ sql, values }); return { rows: sql.startsWith("SELECT") ? [{ state: { courses: ["IT4060"] } }] : [] };
  } };
  const repository = new ConversationContextRepository(db as unknown as Pick<Pool, "query">);
  assert.deepEqual(await repository.get("conversation-a"), { courses: ["IT4060"] });
  await repository.save("conversation-b", { courses: ["IT4735"] });
  assert.deepEqual(calls[0].values, ["conversation-a"]);
  assert.equal(calls[1].values[0], "conversation-b");
  assert.deepEqual(JSON.parse(calls[1].values[1] as string), { courses: ["IT4735"] });
});

test("fails closed when context storage is unavailable", async () => {
  const db = { async query() { throw new Error("missing table"); } };
  const repository = new ConversationContextRepository(db as unknown as Pick<Pool, "query">);
  await assert.rejects(repository.get("conversation-a"), (error: unknown) => error instanceof AppError && error.status === 503);
  await assert.rejects(repository.save("conversation-a", { courses: [] }), (error: unknown) => error instanceof AppError && error.status === 503);
});
