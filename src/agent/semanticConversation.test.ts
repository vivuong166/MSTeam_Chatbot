import assert from "node:assert/strict";
import test from "node:test";
import { ChatService } from "./chatService";
import type { ConversationContext } from "../repositories/conversationContextRepository";
import type { GenerationOptions, GenerationResult } from "../services/geminiClient";
import type { BotRuntimeSettings } from "../control/botControlService";

const settings: BotRuntimeSettings = { autoReply: true, testOnly: true, responseProfile: "standard",
  maxOutputTokens: 2048, dailyTokenLimitPerUser: 20000, dailyTokenLimitGlobal: 0 };

function interpretation(intent: string, overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ intent, fields: [], courseName: null, refersToCurrentCourse: false,
    scope: "unspecified", programName: null, moduleName: null, ...overrides });
}

function fixture(respond: (question: string) => string, allowModel = true) {
  const states = new Map<string, ConversationContext>();
  const saved: Array<{ role: string; content: string }> = [];
  const calls: Array<{ question: string; currentCourses: string[] }> = [];
  const service = new ChatService({ useGeminiUnderstanding: true,
    contextStore: {
      async get(id) { const state = states.get(id); return state ? structuredClone(state) : undefined; },
      async save(id, state) { states.set(id, structuredClone(state)); }
    },
    lastCsvCourse: async () => undefined,
    messageRepository: { async getRecent() { return []; }, async add(_id, role, content) { saved.push({ role, content }); } },
    runtimeSettingsProvider: { async getRuntimeSettings() { return settings; } },
    tokenBudget: { async canGenerate() { return allowModel; } },
    geminiClient: { async generate(_history, message, options?: GenerationOptions): Promise<GenerationResult> {
      if (options?.purpose !== "understanding") throw new Error("Unexpected model call");
      const payload = JSON.parse(message) as { question: string; currentCourses: string[] };
      calls.push(payload);
      return { ok: true, reply: respond(payload.question), modelName: "fake-model",
        usage: { promptTokens: 12, completionTokens: 5, thinkingTokens: 3, totalTokens: 20 } };
    } }
  });
  const ask = (message: string) => service.reply({ userId: "test", conversationId: "semantic-local", message });
  return { ask, calls, states, saved };
}

test("understands paraphrases and course follow-ups while preserving the original message and accounting for tokens", async () => {
  const { ask, calls, saved } = fixture(question => question.includes("IT3030")
    ? interpretation("reverse")
    : question.includes("IT4735") ? interpretation("lookup", { fields: ["conditions"] })
      : interpretation("lookup", { fields: ["tuition_credits"], refersToCurrentCourse: true }));
  const question = "Những học phần nào cần IT3030?";
  const reverse = await ask(question);
  assert.equal(reverse.understandingMode, "gemini");
  assert.equal(reverse.toolUsed, "csv_catalog");
  assert.match(reverse.reply, /IT4210/);
  assert.match(reverse.reply, /HOẶC/);
  assert.equal(reverse.audit?.totalTokens, 20);
  assert.equal(reverse.audit?.modelName, "fake-model");
  assert.equal(saved[0].content, question);
  assert.equal(saved[1].content, reverse.reply);

  const condition = await ask("IT4735 phải học những môn gì trước?");
  assert.match(condition.reply, /IT3030/);
  const followUp = await ask("Còn môn này có bao nhiêu tín chỉ học phí?");
  assert.match(followUp.reply, /IT4735/);
  assert.match(followUp.reply, /tín chỉ học phí/);
  assert.deepEqual(calls.at(-1)?.currentCourses, ["IT4735"]);
  assert.equal(followUp.audit?.totalTokens, 20);
});

test("asks scope for a saved program and understands a natural scope answer", async () => {
  const { ask, calls, states } = fixture(() => interpretation("reverse"));
  const selected = await ask("Chọn chương trình Kỹ thuật Máy tính");
  assert.equal(selected.understandingMode, "rules");
  assert.equal(calls.length, 0);
  const question = await ask("Học IT3030 rồi thì có thể học tiếp môn nào?");
  assert.equal(question.understandingMode, "gemini");
  assert.match(question.reply, /1\. Kỹ thuật Máy tính/);
  assert.match(question.reply, /2\. Toàn bộ snapshot CSV/);
  assert.equal(question.audit?.totalTokens, 20);
  const scoped = await ask("theo chương trình của mình");
  assert.equal(scoped.understandingMode, "rules");
  assert.match(scoped.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
  assert.match(scoped.reply, /IT4735/);
  assert.equal(states.get("semantic-local")?.program?.name, "Kỹ thuật Máy tính");
});

test("uses the deterministic path when a model response is invalid or the budget is exhausted", async () => {
  const invalid = fixture(() => interpretation("lookup", { courseName: "IT9999" }));
  const answer = await invalid.ask("IT4060 có bao nhiêu tín chỉ học phí?");
  assert.equal(answer.understandingMode, "fallback");
  assert.match(answer.reply, /IT4060/);
  assert.doesNotMatch(answer.reply, /IT9999/);
  assert.equal(answer.audit?.totalTokens, 20);

  const exhausted = fixture(() => { throw new Error("Must not call Gemini"); }, false);
  const fallback = await exhausted.ask("IT4060 có bao nhiêu tín chỉ học phí?");
  assert.equal(fallback.understandingMode, "fallback");
  assert.match(fallback.reply, /IT4060/);
  assert.equal(exhausted.calls.length, 0);
  const reverseFallback = await exhausted.ask("Những học phần nào cần IT3030?");
  assert.equal(reverseFallback.understandingReason, "quota");
  assert.match(reverseFallback.reply, /IT4210/);
  const uncertain = await exhausted.ask("Môn nào dựa vào IT3030?");
  assert.match(uncertain.reply, /điều kiện để học IT3030.*hay các học phần có IT3030/i);
  await exhausted.ask("Chọn chương trình Kỹ thuật Máy tính");
  const scope = await exhausted.ask("Học IT3030 rồi thì có thể học tiếp môn nào?");
  assert.match(scope.reply, /1\. Kỹ thuật Máy tính/);
  const scoped = await exhausted.ask("theo chương trình của mình");
  assert.match(scoped.reply, /Phạm vi môn đích: Kỹ thuật Máy tính/);
  assert.match(scoped.reply, /IT4735/);
});

test("does not send obvious credentials to the model and does not let model scope change a saved program", async () => {
  const blocked = fixture(() => { throw new Error("Must not call Gemini"); });
  await blocked.ask("IT4060 password example");
  assert.equal(blocked.calls.length, 0);

  const { ask, states } = fixture(() => interpretation("program", { scope: "named", programName: "Công nghệ thông tin Việt-Nhật" }));
  await ask("Chọn chương trình Kỹ thuật Máy tính");
  const lookup = await ask("IT4735 của chương trình Công nghệ thông tin Việt-Nhật");
  assert.equal(lookup.understandingMode, "gemini");
  assert.match(lookup.reply, /chỉ dùng cho lượt này/);
  assert.equal(states.get("semantic-local")?.program?.name, "Kỹ thuật Máy tính");
});

test("uses a catalog-confirmed spaced code when understanding a question", async () => {
  const { ask, calls } = fixture(() => interpretation("reverse"));
  const answer = await ask("Những học phần nào cần IT 3030?");
  assert.equal(calls[0].question, "Những học phần nào cần IT3030?");
  assert.equal(answer.understandingMode, "gemini");
  assert.match(answer.reply, /IT4210/);
});
