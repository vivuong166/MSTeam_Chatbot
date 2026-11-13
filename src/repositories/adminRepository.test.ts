import assert from "node:assert/strict";
import test from "node:test";
import { AdminRepository } from "./adminRepository";

test("maps KPI aggregates and computes rates safely", async () => {
  const database = {
    async query() {
      return {
        rows: [{
          totalInteractions: "10",
          uniqueUsers: "4",
          toolCalls: "6",
          successfulToolCalls: "5",
          successfulAnswers: "8",
          totalTokens: "1000",
          averageTokens: "100",
          p50LatencyMs: "120",
          p95LatencyMs: "450",
          courseQuestionCount: "6"
        }]
      };
    }
  };
  const repository = new AdminRepository(database as never);

  const result = await repository.getKpis({
    from: "2026-11-01",
    to: "2026-11-01",
    timezone: "Asia/Ho_Chi_Minh"
  });

  assert.equal(result.totalInteractions, 10);
  assert.equal(result.tool.successRate, 5 / 6);
  assert.equal(result.answers.successRate, 0.8);
  assert.equal(result.latencyMs.p95, 450);
});

test("maps interaction rows without returning raw prompt content", async () => {
  const database = {
    async query() {
      return {
        rows: [{
          id: "interaction-1",
          requestId: "request-1",
          source: "api",
          userKey: "week8-test",
          sourceMessageId: "message-1",
          userMessage: "REST API là gì?",
          assistantAnswer: "Phản hồi",
          intent: "general",
          toolUsed: "none",
          modelName: "gemini-test",
          promptTokens: "10",
          completionTokens: "5",
          totalTokens: "15",
          latencyMs: "123",
          status: "success",
          errorCode: null,
          hasFinalPrompt: true,
          createdAt: "2026-11-13T10:00:00.000Z"
        }]
      };
    }
  };
  const repository = new AdminRepository(database as never);

  const result = await repository.listInteractions(50, "success");

  assert.equal(result[0].totalTokens, 15);
  assert.equal(result[0].hasFinalPrompt, true);
  assert.equal("finalPrompt" in result[0], false);
});
