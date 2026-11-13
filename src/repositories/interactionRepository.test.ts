import assert from "node:assert/strict";
import test from "node:test";
import { InteractionRepository } from "./interactionRepository";

test("persists prompt, tool summary, model usage, and outcome when completing an interaction", async () => {
  const calls: Array<{ text: string; values?: unknown[] }> = [];
  const database = {
    async query(text: string, values?: unknown[]) {
      calls.push({ text, values });
      return { rows: [] };
    }
  };
  const repository = new InteractionRepository(database as never);

  await repository.complete("interaction-1", {
    reply: "Phản hồi",
    intent: "course_search",
    toolUsed: "search_courses",
    audit: {
      status: "success",
      finalPrompt: { contents: [{ role: "user", parts: [{ text: "Câu hỏi" }] }] },
      toolRequest: { query: "IT4735" },
      toolResponseSummary: { courses: [{ courseCode: "IT4735" }] },
      modelName: "gemini-test",
      promptTokens: 11,
      completionTokens: 7,
      totalTokens: 18
    }
  }, 42);

  assert.match(calls[0].text, /final_prompt/);
  assert.match(calls[0].text, /total_tokens/);
  assert.deepEqual(calls[0].values?.slice(9), ["gemini-test", 11, 7, 18, "success"]);
});
