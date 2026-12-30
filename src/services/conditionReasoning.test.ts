import assert from "node:assert/strict";
import test from "node:test";
import { parseCondition } from "./conditionParser";
import { conditionAlternatives, remainingConditionAlternatives } from "./conditionReasoning";
import { replyFromCsv } from "./csvCatalog";
import { answerConditionScenario } from "./conditionScenario";
import { classifyAbsence } from "./absenceConditionReply";

function expand(raw: string) {
  const parsed = parseCondition(raw);
  assert.ok(parsed.ok);
  return conditionAlternatives(parsed.expression);
}

test("expands nested alternatives while keeping conjunction and relation types", () => {
  const result = expand("((AA1000/AA2000),AA3000)/AA4000");
  assert.ok(result.ok);
  assert.deepEqual(result.alternatives.map(branch => branch.map(atom => atom.code)), [
    ["AA1000", "AA3000"], ["AA2000", "AA3000"], ["AA4000"]
  ]);
  assert.ok(result.alternatives.flat().every(atom => atom.relation === "prior"));
  const grouped = expand("(AA1000,AA2000)=");
  assert.ok(grouped.ok);
  assert.ok(grouped.alternatives[0].every(atom => atom.relation === "concurrent"));
});

test("simplifies only what is established by the supplied course facts", () => {
  const result = expand("((AA1000/AA2000),AA3000)/AA4000");
  assert.ok(result.ok);
  const remaining = remainingConditionAlternatives(result.alternatives, new Map([["AA1000", "studied"]]));
  assert.deepEqual(remaining.map(branch => branch.map(atom => atom.code)), [["AA3000"], ["AA4000"]]);
  assert.deepEqual(remainingConditionAlternatives(result.alternatives, new Map([["AA4000", "studied"]])), [[]]);
  const prerequisite = expand("AA1000!");
  assert.ok(prerequisite.ok);
  assert.equal(remainingConditionAlternatives(prerequisite.alternatives, new Map([["AA1000", "studied"]]))[0].length, 1);
  assert.deepEqual(remainingConditionAlternatives(prerequisite.alternatives, new Map([["AA1000", "passed"]])), [[]]);
});

test("refuses conflicting markers and excessive expansion", () => {
  assert.deepEqual(expand("(AA1000!,AA2000)="), { ok: false, reason: "ambiguous_relation" });
  const parsed = parseCondition("(AA1000/AA2000),(AA3000/AA4000)");
  assert.ok(parsed.ok);
  assert.deepEqual(conditionAlternatives(parsed.expression, 3), { ok: false, reason: "too_complex" });
});

test("only marks a course required when all alternatives contain it", () => {
  assert.equal(classifyAbsence("AA1000,BB2000", "AA1000"), "required");
  assert.equal(classifyAbsence("AA1000/BB2000", "AA1000"), "alternative");
  assert.equal(classifyAbsence("(AA1000/BB2000),AA1000!", "AA1000"), "required");
  assert.equal(classifyAbsence("(AA1000,BB2000)/CC3000", "AA1000"), "alternative");
  assert.equal(classifyAbsence("(AA1000!,BB2000)=", "AA1000"), "unknown");
  assert.equal(classifyAbsence("AA1000?", "AA1000"), "unknown");
});

test("presents source conditions as concrete alternatives", async () => {
  const result = await replyFromCsv("Điều kiện IT4735");
  assert.match(result.reply, /Trường hợp 1: IT3030.*IT3080/);
  assert.match(result.reply, /Trường hợp 2: IT3283.*IT3080/);
  assert.match(result.reply, /Trường hợp 3: IT3083/);
  assert.match(result.reply, /Học phần điều kiện: \(\(IT3030\/IT3283\),IT3080\)\/IT3083/);
});

test("does not hide an unparseable condition when resolving a hypothetical", () => {
  const rows = [
    { "Mã học phần": "BB1000", "Tên học phần": "A", "Học phần điều kiện": "(AA1000!,AA2000)=" },
    { "Mã học phần": "BB2000", "Tên học phần": "B", "Học phần điều kiện": "AA1000" }
  ];
  const unclear = answerConditionScenario(["BB1000"], ["AA1000"], rows);
  assert.match(unclear.reply, /chưa thể.*kết luận/i);
  const ambiguous = answerConditionScenario(["BB1000", "BB2000"], ["AA1000"], rows);
  assert.deepEqual(ambiguous.candidates, ["BB1000", "BB2000"]);
});
