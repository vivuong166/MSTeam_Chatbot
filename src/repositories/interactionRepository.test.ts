import assert from "node:assert/strict";
import test from "node:test";
import { InteractionRepository } from "./interactionRepository";

test("does not persist raw prompt while retaining tool summary, model usage, and outcome", async () => {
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
  assert.equal(calls[0].values?.[6], null);
  assert.match(calls[0].text, /total_tokens/);
  assert.deepEqual(calls[0].values?.slice(9), ["gemini-test", 11, 7, 18, "success"]);
});
