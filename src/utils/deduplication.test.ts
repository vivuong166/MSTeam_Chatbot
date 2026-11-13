import assert from "node:assert/strict";
import test from "node:test";
import { createDeduplicationKey } from "./deduplication";

test("uses a stable key for the same source message ID", () => {
  const first = createDeduplicationKey({
    source: "teams",
    userKey: "teams:user-1",
    messageId: "message-123",
    text: "Vẽ cây IT3030",
    now: 1
  });
  const second = createDeduplicationKey({
    source: "teams",
    userKey: "teams:user-1",
    messageId: "message-123",
    text: "Nội dung đã thay đổi không được dùng khi có message ID",
    now: 9_999_999
  });

  assert.equal(first, second);
});

test("uses a content hash only within the same fallback time bucket", () => {
  const input = { source: "api" as const, userKey: "anonymous:abc", text: "REST API là gì?" };

  assert.equal(
    createDeduplicationKey({ ...input, now: 10_000 }),
    createDeduplicationKey({ ...input, now: 299_999 })
  );
  assert.notEqual(
    createDeduplicationKey({ ...input, now: 10_000 }),
    createDeduplicationKey({ ...input, now: 300_000 })
  );
});
