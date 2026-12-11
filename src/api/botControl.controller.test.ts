import assert from "node:assert/strict";
import test from "node:test";
import { parseSettingsUpdate } from "./botControl.controller";
import { AppError } from "../utils/appError";

test("accepts bounded runtime settings for the bot control panel", () => {
  assert.deepEqual(
    parseSettingsUpdate({
      autoReply: true,
      testOnly: false,
      responseProfile: "detailed",
      maxOutputTokens: 4096,
      dailyTokenLimitPerUser: 50_000,
      dailyTokenLimitGlobal: 200_000
    }),
    {
      autoReply: true,
      testOnly: false,
      responseProfile: "detailed",
      maxOutputTokens: 4096,
      dailyTokenLimitPerUser: 50_000,
      dailyTokenLimitGlobal: 200_000
    }
  );
});

test("rejects an unsafe or malformed runtime setting", () => {
  assert.throws(
    () => parseSettingsUpdate({ maxOutputTokens: 20_000 }),
    (error: unknown) => error instanceof AppError && error.code === "INVALID_REQUEST"
  );
  assert.throws(
    () => parseSettingsUpdate({ unknown: true } as never),
    (error: unknown) => error instanceof AppError && error.code === "INVALID_REQUEST"
  );
});
