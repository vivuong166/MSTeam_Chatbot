import assert from "node:assert/strict";
import test from "node:test";
import { findConditionMentions } from "./conditionReferences";

const row = (code: string, condition: string) => ({
  "Mã học phần": code,
  "Tên học phần": `Môn ${code}`,
  "Học phần điều kiện": condition
});

const rows = [
  row("IT3030", ""),
  row("IT1000", "BIT3030,IT3030E"),
  row("IT1001", "(IT3030!,IT3030=)/IT9999"),
  row("IT1002", "IT1001"),
  row("IT1003", "1DL242,ZZ9999!"),
  row("IT1004", "IT3030"),
  row("1DL242", "")
];
const loadRows = async () => rows;

test("finds whole-code mentions and preserves the complete unparsed condition", async () => {
  const result = await findConditionMentions("it3030", { loadRows });
  assert.equal(result.found, true);
  assert.equal(result.total, 2);
  assert.deepEqual(result.matches.map(item => item.courseCode), ["IT1001", "IT1004"]);
  assert.equal(result.matches[0].condition, "(IT3030!,IT3030=)/IT9999");
  assert.equal(result.emptyConditions, 2);
  // IT1002 mentions IT1001, not IT3030: no inferred transitive edges.
  assert.ok(result.matches.every(item => item.courseCode !== "IT1002"));
});

test("allows digit-leading and unknown mentioned codes without claiming a catalog record", async () => {
  const leading = await findConditionMentions("1dl242", { loadRows });
  assert.equal(leading.found, true);
  assert.equal(leading.matches[0].courseCode, "IT1003");
  const unknown = await findConditionMentions("ZZ9999", { loadRows });
  assert.equal(unknown.found, false);
  assert.equal(unknown.matches[0].condition, "1DL242,ZZ9999!");
  const ambiguous = await findConditionMentions("TEX5913", {
    loadRows: async () => [row("TEX5913", ""), row("TEX1000", "TEX5913?")]
  });
  assert.equal(ambiguous.total, 0);
});

test("filters destination rows without removing outside-program text", async () => {
  const result = await findConditionMentions("IT3030", {
    loadRows,
    destinationCodes: new Set(["it1001"])
  });
  assert.equal(result.scannedRows, 1);
  assert.equal(result.matches[0].condition, "(IT3030!,IT3030=)/IT9999");
});

test("paginates deterministically and rejects ambiguous source identifiers", async () => {
  const options = { loadRows, limit: 1 };
  const first = await findConditionMentions("IT3030", options);
  const second = await findConditionMentions("IT3030", { ...options, offset: 1 });
  assert.equal(first.total, 2);
  assert.equal(first.truncated, true);
  assert.equal(second.truncated, false);
  assert.equal(second.matches[0].courseCode, "IT1004");
  await assert.rejects(findConditionMentions("IT3030", { loadRows: async () => [rows[0], rows[0]] }), /Duplicate/);
  await assert.rejects(findConditionMentions("IT3030", {
    loadRows: async () => [rows[0], rows[2], row("IT1001", "unrelated")]
  }), /Duplicate destination/);
  await assert.rejects(findConditionMentions("IT3030", { loadRows, limit: 51 }), /pagination/);
});
