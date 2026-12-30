import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSpacedCourseCodes, parseSemanticInterpretation, semanticQuestion } from "./semanticUnderstanding";
import { intentRouter } from "./intentRouter";
import { recentTurnsForUnderstanding } from "./conversationFollowUp";

function plan(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ intent: "reverse", fields: [], courseName: null, refersToCurrentCourse: false,
    scope: "unspecified", programName: null, moduleName: null, ...overrides });
}

test("turns a paraphrase into a bounded reverse lookup without asking the model for an answer", () => {
  const question = "Những học phần nào cần IT3030?";
  const result = parseSemanticInterpretation(plan(), question);
  assert.ok(result);
  const rewritten = semanticQuestion(result, question);
  assert.ok(rewritten && "question" in rewritten);
  assert.equal(intentRouter.route(rewritten.question).kind, "reverse");
  assert.deepEqual(intentRouter.route(rewritten.question).courseCodes, ["IT3030"]);
  assert.equal(rewritten.scopeQuestion, question);
});

test("rejects invented names and invalid model fields instead of using them", () => {
  const question = "IT3030 là điều kiện của môn nào?";
  assert.equal(parseSemanticInterpretation(plan({ courseName: "IT9999" }), question), undefined);
  assert.equal(parseSemanticInterpretation(plan({ programName: "Kỹ thuật Máy tính" }), question), undefined);
  assert.equal(parseSemanticInterpretation(plan({ fields: ["invented_field"] }), question), undefined);
  assert.equal(parseSemanticInterpretation("không phải JSON", question), undefined);
});

test("preserves a stated scope and explicit relation while refusing to invent either", () => {
  const question = "IT3030 là tiên quyết của môn nào trong chương trình Kỹ thuật Máy tính?";
  const parsed = parseSemanticInterpretation(plan({ scope: "named", programName: "Kỹ thuật Máy tính" }), question);
  assert.ok(parsed);
  const rewritten = semanticQuestion(parsed, question);
  assert.ok(rewritten && "question" in rewritten);
  assert.match(rewritten.question, /tiên quyết/);
  assert.match(rewritten.question, /chương trình Kỹ thuật Máy tính/);

  const noScope = "Những học phần nào cần IT3030?";
  const guessedScope = parseSemanticInterpretation(plan({ scope: "selected" }), noScope);
  assert.ok(guessedScope);
  const unchanged = semanticQuestion(guessedScope, noScope);
  assert.ok(unchanged && "question" in unchanged);
  assert.equal(unchanged.scopeQuestion, noScope);
});

test("does not let a model change an already explicit reverse query into a forward lookup", () => {
  const question = "IT3030 là điều kiện của môn nào?";
  const parsed = parseSemanticInterpretation(plan({ intent: "lookup", fields: ["conditions"] }), question);
  assert.ok(parsed);
  assert.equal(semanticQuestion(parsed, question), undefined);
});

test("keeps an explicit tuition-credit request if the model proposes academic credits", () => {
  const question = "IT4735 có bao nhiêu tín chỉ học phí?";
  const parsed = parseSemanticInterpretation(plan({ intent: "lookup", fields: ["academic_credits"] }), question);
  assert.ok(parsed);
  const rewritten = semanticQuestion(parsed, question);
  assert.ok(rewritten && "question" in rewritten);
  assert.match(rewritten.question, /TC học phí/);
  assert.doesNotMatch(rewritten.question, /tín chỉ học tập/);
});

test("normalizes a spaced course code only when the CSV has one unambiguous match", () => {
  assert.equal(normalizeSpacedCourseCodes("Điều kiện IT 3030?", ["IT3030"]), "Điều kiện IT3030?");
  assert.equal(normalizeSpacedCourseCodes("Điều kiện IT 3030?", ["IT3030", "IT3030?"]), "Điều kiện IT 3030?");
  assert.equal(normalizeSpacedCourseCodes("Điều kiện IT 9999?", ["IT3030"]), "Điều kiện IT 9999?");
});

test("limits recent turns and omits obvious credentials and oversized messages", () => {
  const turns = recentTurnsForUnderstanding([
    { role: "user", content: "Câu hỏi trước" },
    { role: "user", content: "Xóa ngữ cảnh" },
    { role: "user", content: "password example" },
    { role: "assistant", content: "x".repeat(601) },
    { role: "user", content: "IT4060 bao nhiêu tín chỉ?" },
    { role: "assistant", content: "IT4060 có 2 tín chỉ học tập." }
  ]);
  assert.deepEqual(turns.map(turn => turn.content), ["IT4060 bao nhiêu tín chỉ?", "IT4060 có 2 tín chỉ học tập."]);
});

test("preserves an explicitly mentioned program alias even without the word program", () => {
  const question = "Lập trình mạng của IT2";
  const parsed = parseSemanticInterpretation(plan({ intent: "program", courseName: "Lập trình mạng", scope: "named", programName: "IT2" }), question);
  assert.ok(parsed);
  const rewritten = semanticQuestion(parsed, question);
  assert.ok(rewritten && "question" in rewritten);
  assert.match(rewritten.question, /chương trình IT2/);
});
