import assert from "node:assert/strict";
import test from "node:test";
import { GeminiClient } from "./geminiClient";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

test("uses runtime output settings and excludes Gemini thought parts", async () => {
  let requestBody: Record<string, unknown> | undefined;
  const client = new GeminiClient({
    apiKey: "test-key",
    model: "gemini-test",
    fetch: async (_input, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return jsonResponse({
        candidates: [{
          finishReason: "STOP",
          content: {
            parts: [
              { text: "internal planning", thought: true },
              { text: "Câu trả lời hoàn chỉnh." }
            ]
          }
        }],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          thoughtsTokenCount: 17,
          totalTokenCount: 32
        }
      });
    }
  });

  const result = await client.generate([], "IT4210 học gì?", {
    maxOutputTokens: 2048,
    responseProfile: "detailed"
  });

  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.reply, "Câu trả lời hoàn chỉnh.");
  assert.equal(result.promptLog?.maxOutputTokens, 2048);
  assert.equal(result.promptLog?.responseProfile, "detailed");
  assert.equal(result.usage?.thinkingTokens, 17);
  assert.deepEqual((requestBody?.generationConfig as { maxOutputTokens?: number }).maxOutputTokens, 2048);
});

test("does not send a sentence cut by Gemini MAX_TOKENS", async () => {
  const client = new GeminiClient({
    apiKey: "test-key",
    model: "gemini-test",
    fetch: async () => jsonResponse({
      candidates: [{
        finishReason: "MAX_TOKENS",
        content: { parts: [{ text: "Câu trả lời bị cắt" }] }
      }],
      usageMetadata: { candidatesTokenCount: 22, thoughtsTokenCount: 574, totalTokenCount: 596 }
    })
  });

  const result = await client.generate([], "IT4210 học gì?", { maxOutputTokens: 600 });

  assert.equal(result.ok, false);
  if (result.ok) {
    return;
  }
  assert.equal(result.code, "OUTPUT_TRUNCATED");
  assert.match(result.reply, /Max output tokens/i);
});

test("preserves line breaks in generated text", async () => {
  const client = new GeminiClient({ apiKey: "test-key", model: "gemini-test",
    fetch: async () => jsonResponse({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Dòng đầu\r\n- Dòng hai" }] } }] }) });
  const result = await client.generate([], "test");
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.reply, "Dòng đầu\n- Dòng hai");
});

test("requests a bounded structured interpretation from Gemini", async () => {
  let requestBody: Record<string, unknown> | undefined;
  let hasTimeout = false;
  const client = new GeminiClient({ apiKey: "test-key", model: "gemini-3.5-flash",
    fetch: async (_input, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      hasTimeout = Boolean(init?.signal);
      return jsonResponse({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }] });
    } });
  const result = await client.generate([], JSON.stringify({ question: "IT3030?", currentCourses: [] }), { purpose: "understanding" });
  assert.equal(result.ok, true);
  const config = requestBody?.generationConfig as { responseMimeType?: string; responseJsonSchema?: { required?: string[] }; thinkingConfig?: { thinkingLevel?: string } };
  assert.equal(config.responseMimeType, "application/json");
  assert.ok(config.responseJsonSchema?.required?.includes("intent"));
  assert.equal(config.thinkingConfig?.thinkingLevel, "LOW");
  assert.equal(hasTimeout, true);
});

test("distinguishes provider rate limits and timeouts for safe fallback", async () => {
  const limited = new GeminiClient({ apiKey: "test-key", model: "gemini-test",
    fetch: async () => jsonResponse({ error: { message: "provider limit" } }, 429) });
  const limitedResult = await limited.generate([], "test", { purpose: "understanding" });
  assert.equal(limitedResult.ok, false);
  if (!limitedResult.ok) assert.equal(limitedResult.code, "MODEL_RATE_LIMITED");
  const timedOut = new GeminiClient({ apiKey: "test-key", model: "gemini-test",
    fetch: async () => { const error = new Error("timeout"); error.name = "TimeoutError"; throw error; } });
  const timeoutResult = await timedOut.generate([], "test", { purpose: "understanding" });
  assert.equal(timeoutResult.ok, false);
  if (!timeoutResult.ok) assert.equal(timeoutResult.code, "MODEL_TIMEOUT");
});
