import assert from "node:assert/strict";
import test from "node:test";
import { TokenBudget } from "./tokenBudget";

test("allows Gemini generation while the user is below the daily token limit", async () => {
  const budget = new TokenBudget({
    tokenLimit: 100,
    usageStore: { async getDailyTotalTokens() { return 99; } }
  });

  assert.equal(await budget.canGenerate("conversation-1"), true);
});

test("blocks Gemini generation once the daily token limit is reached", async () => {
  const budget = new TokenBudget({
    tokenLimit: 100,
    usageStore: { async getDailyTotalTokens() { return 100; } }
  });

  assert.equal(await budget.canGenerate("conversation-1"), false);
});

test("blocks Gemini generation once the global daily token limit is reached", async () => {
  const budget = new TokenBudget({
    usageStore: {
      async getDailyTotalTokens() { return 0; },
      async getGlobalDailyTotalTokens() { return 500; }
    }
  });

  assert.equal(await budget.canGenerateGlobally(500), false);
  assert.equal(await budget.canGenerateGlobally(501), true);
});

test("counts tokens already spent in the current turn before a second model call", async () => {
  const budget = new TokenBudget({ usageStore: { async getDailyTotalTokens() { return 90; },
    async getGlobalDailyTotalTokens() { return 190; } } });
  assert.equal(await budget.canGenerate("conversation-1", 100, 9), true);
  assert.equal(await budget.canGenerate("conversation-1", 100, 10), false);
  assert.equal(await budget.canGenerateGlobally(200, 10), false);
});
