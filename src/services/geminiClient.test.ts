import assert from "node:assert/strict";
import test from "node:test";
import { GeminiClient, RoutedGeminiClient } from "./geminiClient";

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

test("planner requests structured JSON while grounded answer accepts prose", async () => {
  const bodies: Record<string, unknown>[] = [];
  const client = new GeminiClient({ apiKey: "test-key", model: "gemini-test",
    fetch: async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return jsonResponse({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{}" }] } }] });
    } });
  await client.generate([], "{}", { purpose: "planning" });
  await client.generate([], "{}", { purpose: "grounded_answer" });
  const planning = bodies[0].generationConfig as { responseMimeType?: string; responseJsonSchema?: { required?: string[] } };
  const answer = bodies[1].generationConfig as { responseMimeType?: string; responseJsonSchema?: unknown };
  assert.equal(planning.responseMimeType, "application/json");
  assert.ok(planning.responseJsonSchema?.required?.includes("courseCodes"));
  assert.equal(answer.responseMimeType, undefined);
  assert.equal(answer.responseJsonSchema, undefined);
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

test("uses only selected fallback after a provider 429 and records each call", async () => {
  const calls: string[] = [];
  const recorded: { model: string; outcome: string }[] = [];
  const client = new RoutedGeminiClient({
    async settings() { return { primaryModel: "gemini-primary", fallbackModels: ["gemini-backup"], autoFallback: true }; },
    async record(call) { recorded.push(call); }
  }, model => ({ async generate() {
    calls.push(model);
    return model === "gemini-primary" ? { ok: false as const, code: "MODEL_RATE_LIMITED" as const, reply: "429" }
      : { ok: true as const, reply: "ok", modelName: model };
  } }));
  const result = await client.generate([], "hello");
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ["gemini-primary", "gemini-backup"]);
  assert.deepEqual(recorded.map(item => item.outcome), ["MODEL_RATE_LIMITED", "success"]);
});

test("keeps the successful backup active and attributes calls to it until routing is reset", async () => {
  const calls: string[] = [];
  const recorded: { model: string; tokens: number }[] = [];
  const selected: string[] = [];
  const client = new RoutedGeminiClient({
    async settings() { return { primaryModel: "gemini-primary", fallbackModels: ["gemini-backup"], autoFallback: true }; },
    async record(call) { recorded.push(call); },
    selectModel(model) { selected.push(model); }
  }, model => ({ async generate() {
    calls.push(model);
    return model === "gemini-primary" ? { ok: false as const, code: "MODEL_RATE_LIMITED" as const, reply: "429" }
      : { ok: true as const, reply: "ok", modelName: model,
        usage: { promptTokens: 5, completionTokens: 2, thinkingTokens: 0, totalTokens: 7 } };
  } }));
  await client.generate([], "first");
  await client.generate([], "second");
  assert.deepEqual(calls, ["gemini-primary", "gemini-backup", "gemini-backup"]);
  assert.deepEqual(recorded, [{ model: "gemini-primary", purpose: "default", outcome: "MODEL_RATE_LIMITED", tokens: 0 },
    { model: "gemini-backup", purpose: "default", outcome: "success", tokens: 7 },
    { model: "gemini-backup", purpose: "default", outcome: "success", tokens: 7 }]);
  assert.equal(selected.at(-1), "gemini-backup");
  client.resetRouting();
  await client.generate([], "third");
  assert.deepEqual(calls.slice(-2), ["gemini-primary", "gemini-backup"]);
});

test("does not switch models when disabled or when error is not 429", async () => {
  for (const scenario of [{ autoFallback: false, code: "MODEL_RATE_LIMITED" as const },
    { autoFallback: true, code: "MODEL_UNAVAILABLE" as const }]) {
    const calls: string[] = [];
    const client = new RoutedGeminiClient({
      async settings() { return { primaryModel: "gemini-primary", fallbackModels: ["gemini-backup"], autoFallback: scenario.autoFallback }; },
      async record() {}
    }, model => ({ async generate() { calls.push(model); return { ok: false as const, code: scenario.code, reply: "error" }; } }));
    await client.generate([], "hello");
    assert.deepEqual(calls, ["gemini-primary"]);
  }
});
