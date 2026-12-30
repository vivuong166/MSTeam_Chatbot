import assert from "node:assert/strict";
import test from "node:test";
import { ReplyAdmission } from "./replyAdmission";
import { AppError } from "../utils/appError";

test("limits bursts and concurrent local requests, and releases slots after failure", () => {
  let now = 100_000;
  const gate = new ReplyAdmission(() => now, { perKeyPerMinute: 2, globalPerMinute: 3, perKeyConcurrent: 1, globalConcurrent: 2 });
  const releaseA = gate.enter("a");
  assert.throws(() => gate.enter("a"), (error: unknown) => error instanceof AppError && error.status === 429);
  const releaseB = gate.enter("b");
  assert.throws(() => gate.enter("c"), (error: unknown) => error instanceof AppError && error.code === "LOCAL_RATE_LIMIT");
  releaseA(); releaseA();
  const releaseAgain = gate.enter("a");
  assert.throws(() => gate.enter("c"), (error: unknown) => error instanceof AppError && error.status === 429);
  releaseAgain(); releaseB();
  now += 60_001;
  const releaseAfterWindow = gate.enter("c");
  releaseAfterWindow();
});
