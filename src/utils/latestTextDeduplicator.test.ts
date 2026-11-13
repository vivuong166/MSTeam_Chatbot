import assert from "node:assert/strict";
import test from "node:test";
import { LatestTextDeduplicator } from "./latestTextDeduplicator";

test("deduplicates a replayed message while retaining distinct consecutive messages", () => {
  const deduplicator = new LatestTextDeduplicator();

  for (let index = 1; index <= 10; index += 1) {
    assert.equal(deduplicator.isDuplicate(`message-${index}`), false);
  }
  assert.equal(deduplicator.isDuplicate("message-3"), true);
});

test("allows a message again after the deduplication TTL", () => {
  let now = 1_000;
  const deduplicator = new LatestTextDeduplicator(100, 10, () => now);

  assert.equal(deduplicator.isDuplicate("message-1"), false);
  now = 1_101;
  assert.equal(deduplicator.isDuplicate("message-1"), false);
});
