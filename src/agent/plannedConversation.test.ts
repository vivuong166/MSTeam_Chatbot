import assert from "node:assert/strict";
import test from "node:test";
import { ChatService, groundedAnswerIsSafe } from "./chatService";
import type { QueryPlan } from "./queryPlan";
import type { ConversationContext } from "../repositories/conversationContextRepository";
import type { ChatMessage } from "../domain/chat";
import type { BotRuntimeSettings } from "../control/botControlService";
import type { GenerationOptions, GenerationResult } from "../services/geminiClient";

const settings: BotRuntimeSettings = { autoReply: true, testOnly: true, responseProfile: "standard",
  maxOutputTokens: 2048, dailyTokenLimitPerUser: 20000, dailyTokenLimitGlobal: 0 };
const base: QueryPlan = { intent: "lookup", courseCodes: [], courseNames: [], fields: [], keyword: null,
  credits: null, creditOptions: [], creditMode: "exact", codePrefix: null, sortBy: "none", aggregate: "list",
  hasPractice: null, hasCondition: null, withoutRelation: null, limit: null, expression: null,
  studiedCodes: [], passedCodes: [], studiedNames: [], passedNames: [],
  processScore: null, finalScore: null, targetScore: null,
  targetGrade: null, targetGrades: [], style: "normal", language: "vi", scope: "unspecified", programName: null,
  moduleName: null, clarification: null, conceptTopic: null, unknownField: null };

function fixture(planFor: (question: string) => QueryPlan, compose = "IT9999 có 99 tín chỉ.",
  modelAvailable: boolean | "MODEL_RATE_LIMITED" = true) {
  const states = new Map<string, ConversationContext>();
  const messages: ChatMessage[] = [];
  const purposes: string[] = [];
  const service = new ChatService({ useQueryPlanner: true,
    lastCsvCourse: async () => undefined,
    contextStore: {
      async get(id) { const state = states.get(id); return state && structuredClone(state); },
      async save(id, state) { states.set(id, structuredClone(state)); }
    },
    messageRepository: { async getRecent() { return messages.slice(-10); },
      async add(_id, role, content) { messages.push({ role, content }); } },
    tokenBudget: { async canGenerate() { return true; } },
    runtimeSettingsProvider: { async getRuntimeSettings() { return settings; } },
    geminiClient: { async generate(_history, message, options?: GenerationOptions): Promise<GenerationResult> {
      purposes.push(options?.purpose || "default");
      if (modelAvailable !== true) return { ok: false, reply: "unavailable",
        code: modelAvailable === "MODEL_RATE_LIMITED" ? "MODEL_RATE_LIMITED" : "MODEL_UNAVAILABLE" };
      return { ok: true, reply: options?.purpose === "planning"
        ? JSON.stringify(planFor((JSON.parse(message) as { question: string }).question)) : compose,
      modelName: "fake-model", usage: { promptTokens: 8, completionTokens: 2, thinkingTokens: 0, totalTokens: 10 } };
    } }
  });
  return { ask: (message: string) => service.reply({ userId: "test", conversationId: "planner-test", message }),
    states, messages, purposes };
}

test("planner handles a style request and a follow-up; fabricated model facts are discarded", async () => {
  const f = fixture(question => question.includes("IT4210")
    ? { ...base, courseCodes: ["IT4210"], fields: ["credits"], style: "brief" }
    : { ...base, fields: ["credits"], style: "brief" });
  const first = await f.ask("IT4210 là gì? Trả lời ngắn thôi.");
  assert.equal(first.understandingMode, "gemini");
  assert.equal(first.answerMode, "verified_fallback");
  assert.match(first.reply, /IT4210/);
  assert.doesNotMatch(first.reply, /IT9999|99 tín chỉ/);
  assert.equal(first.audit?.totalTokens, 20);
  assert.deepEqual(f.states.get("planner-test")?.courses, ["IT4210"]);
  const second = await f.ask("Chỉ cho tôi biết số tín chỉ thôi.");
  assert.match(second.reply, /IT4210/);
  assert.match(second.reply, /Số tín chỉ: 3/);
  assert.deepEqual(f.purposes, ["planning", "grounded_answer", "planning", "grounded_answer"]);
});

test("grade correction replaces prior fact and never invents an official score rule", async () => {
  const f = fixture(question => question.includes("7.5")
    ? { ...base, intent: "grading", courseCodes: ["IT4210"], processScore: 7.5 }
    : question.includes("8 điểm")
      ? { ...base, intent: "grading", courseCodes: ["IT4210"], processScore: 8 }
      : { ...base, intent: "grading", finalScore: 6 });
  await f.ask("IT4210: tôi được 8 điểm quá trình.");
  const before = await f.ask("Cuối kỳ 6 thì tổng kết bao nhiêu?");
  assert.match(before.reply, /6\.8\/10/);
  const corrected = await f.ask("Sửa lại: quá trình 7.5, cuối kỳ vẫn 6.");
  assert.match(corrected.reply, /6\.6\/10/);
  assert.match(corrected.reply, /trước làm tròn/);
  assert.equal(f.states.get("planner-test")?.grade?.processScore, 7.5);
});

test("grade targets survive a correction so a short 'both cases' follow-up stays grounded", async () => {
  const f = fixture(question => question.includes("B+")
    ? { ...base, intent: "grading", targetGrade: "B+" }
    : question.includes("A thì")
      ? { ...base, intent: "grading", targetGrade: "A" }
      : question.includes("7.5")
        ? { ...base, intent: "grading", processScore: 7.5 }
        : question.includes("cả hai")
          ? { ...base, intent: "grading", targetGrades: ["B+", "A"] }
          : { ...base, intent: "grading", courseCodes: ["IT4210"], processScore: 8 });
  await f.ask("IT4210: quá trình 8 điểm.");
  await f.ask("Muốn được B+ thì sao?");
  await f.ask("Nếu muốn A thì sao?");
  await f.ask("À nhầm, quá trình là 7.5.");
  const both = await f.ask("Tính lại cả hai trường hợp đi.");
  assert.match(both.reply, /B\+ và A/);
  assert.match(both.reply, /7\.5/);
  assert.deepEqual(f.states.get("planner-test")?.gradeTargets, ["B+", "A"]);
});

test("model failure is explicit, rather than silently routing a natural question", async () => {
  const f = fixture(() => ({ ...base }), "", false);
  const answer = await f.ask("Lập trình mạng mấy chỉ thế?");
  assert.equal(answer.understandingMode, "fallback");
  assert.equal(answer.understandingReason, "unavailable");
  assert.match(answer.reply, /Gemini hiện không khả dụng/);
  assert.equal(answer.toolUsed, "none");
});

test("a standalone course code can use verified CSV data even while Gemini is unavailable", async () => {
  const f = fixture(() => ({ ...base }), "", false);
  const answer = await f.ask("IT4210");
  assert.equal(answer.toolUsed, "csv_catalog");
  assert.match(answer.reply, /IT4210/);
  assert.deepEqual(f.purposes, []);
});

test("Gemini provider quota error is reported as a rate limit", async () => {
  const f = fixture(() => ({ ...base }), "", "MODEL_RATE_LIMITED");
  const answer = await f.ask("IT4210 có bao nhiêu tín chỉ?");
  assert.equal(answer.understandingReason, "gemini_rate_limit");
  assert.equal(answer.audit?.status, "rate_limited");
  assert.match(answer.reply, /hạn mức gọi API \(429\)/);
  assert.equal(answer.toolUsed, "none");
});

test("grounded answer guard rejects new course identifiers and numeric claims", () => {
  assert.equal(groundedAnswerIsSafe("IT4210 có 99 tín chỉ", "IT4210 có 3 tín chỉ"), false);
  assert.equal(groundedAnswerIsSafe("IT9999 có 3 tín chỉ", "IT4210 có 3 tín chỉ"), false);
  assert.equal(groundedAnswerIsSafe("IT4210 có 10 tín chỉ", "IT4210 có 3 tín chỉ"), false);
  assert.equal(groundedAnswerIsSafe("IT4210 có 5 tín chỉ", "IT4210 có 3 tín chỉ"), false);
});
