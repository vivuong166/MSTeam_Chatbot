import assert from "node:assert/strict";
import test from "node:test";
import { ConversationTurnQueue } from "./conversationTurnQueue";

test("serializes one conversation while allowing another to proceed", async () => {
  const queue = new ConversationTurnQueue();
  const order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const first = queue.run("a", async () => { order.push("a1-start"); await gate; order.push("a1-end"); });
  const second = queue.run("a", async () => { order.push("a2"); });
  const other = queue.run("b", async () => { order.push("b1"); });
  await other;
  assert.deepEqual(order, ["a1-start", "b1"]);
  release();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["a1-start", "b1", "a1-end", "a2"]);
});

test("releases a conversation queue when a turn fails", async () => {
  const queue = new ConversationTurnQueue();
  const failed = queue.run("a", async () => { throw new Error("failed"); });
  const next = queue.run("a", async () => "next");
  await assert.rejects(failed, /failed/);
  assert.equal(await next, "next");
});
