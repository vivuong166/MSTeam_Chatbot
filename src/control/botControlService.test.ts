import assert from "node:assert/strict";
import test from "node:test";
import { BotControlService } from "./botControlService";
import type { StoredBotControlSettings, StoredBotControlState } from "../repositories/botControlRepository";

class FakeBotControlStore {
  private state: StoredBotControlState | null = null;

  async get(): Promise<StoredBotControlState | null> {
    return this.state;
  }

  async save(
    _botInstanceId: string,
    settings: StoredBotControlSettings
  ): Promise<StoredBotControlState> {
    this.state = { ...settings, updatedAt: new Date().toISOString() };
    return this.state;
  }
}

test("persists pause and resume state for one bot instance", async () => {
  const control = new BotControlService(true, new FakeBotControlStore(), "test-bot");

  assert.equal((await control.getStatus()).autoReply, true);
  assert.equal((await control.setAutoReply(false)).mode, "manual");
  assert.equal((await control.getStatus()).mode, "manual");
  assert.equal((await control.setAutoReply(true)).mode, "automatic");
});

test("persists runtime settings used by the next reply", async () => {
  const control = new BotControlService(true, new FakeBotControlStore(), "test-bot");

  const status = await control.setSettings({
    testOnly: true,
    responseProfile: "detailed",
    maxOutputTokens: 4096,
    dailyTokenLimitPerUser: 50_000,
    dailyTokenLimitGlobal: 200_000
  });

  assert.equal(status.mode, "test_only");
  assert.equal(status.responseProfile, "detailed");
  assert.equal(status.maxOutputTokens, 4096);
  assert.equal(status.dailyTokenLimitPerUser, 50_000);
  assert.equal(status.dailyTokenLimitGlobal, 200_000);
  assert.deepEqual(await control.getRuntimeSettings(), {
    autoReply: true,
    testOnly: true,
    responseProfile: "detailed",
    maxOutputTokens: 4096,
    dailyTokenLimitPerUser: 50_000,
    dailyTokenLimitGlobal: 200_000
  });
});
