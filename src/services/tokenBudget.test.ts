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
