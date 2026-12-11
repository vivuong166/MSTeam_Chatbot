import assert from "node:assert/strict";
import test from "node:test";
import { parseCondition } from "./conditionParser";

test("preserves nested AND/OR groups, symbols and original source text", () => {
  const raw = " (IT1110!/IT1140), IT3080= ";
  const parsed = parseCondition(raw);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.raw, raw);
  assert.deepEqual(parsed.expression, {
    kind: "and", children: [
      { kind: "group", relation: "unknown", child: { kind: "or", children: [
        { kind: "course", code: "IT1110", relation: "prerequisite" },
        { kind: "course", code: "IT1140", relation: "prior" }
      ] } },
      { kind: "course", code: "IT3080", relation: "concurrent" }
    ]
  });
});

test("preserves markers on groups, including nested groups", () => {
  const parsed = parseCondition("((IT3030/IT3283),IT3080)!");
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.expression.kind, "group");
  if (parsed.expression.kind === "group") {
    assert.equal(parsed.expression.relation, "prerequisite");
    assert.equal(parsed.expression.child.kind, "and");
  }
  const concurrent = parseCondition("(IT3030/IT3283)=");
  assert.equal(concurrent.ok, true);
  if (concurrent.ok && concurrent.expression.kind === "group") assert.equal(concurrent.expression.relation, "concurrent");
});

test("applies the confirmed slash-before-comma precedence", () => {
  const parsed = parseCondition("MI1020/MI1023,PH1010");
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.expression, { kind: "and", children: [
    { kind: "or", children: [
      { kind: "course", code: "MI1020", relation: "prior" },
      { kind: "course", code: "MI1023", relation: "prior" }
    ] },
    { kind: "course", code: "PH1010", relation: "prior" }
  ] });
  assert.equal(parseCondition("CH3223,(CH3316,CH3318)/CH3306=").ok, true);
  assert.equal(parseCondition("(IT1110/IT1140,IT3080)").ok, true);
});

test("rejects malformed tokens and never silently repairs them", () => {
  for (const raw of ["", "(", "IT3030/", "IT3030,,IT3080", "IT3030!IT3080", "(IT3030)(IT3080)",
    "IT3030!=", "IT3030?", "ET3xxx", "(IT3030", "IT3030)", "IT3030+IT3080"]) {
    const parsed = parseCondition(raw);
    assert.equal(parsed.ok, false, raw);
    assert.equal(parsed.raw, raw);
  }
});

test("recognizes digit-leading and suffix course codes without dropping them", () => {
  const parsed = parseCondition("1DL242,IT4735E!");
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.expression, { kind: "and", children: [
    { kind: "course", code: "1DL242", relation: "prior" },
    { kind: "course", code: "IT4735E", relation: "prerequisite" }
  ] });
});

test("enforces bounded expression size and nesting", () => {
  const long = parseCondition("x".repeat(4097));
  assert.equal(long.ok, false);
  if (!long.ok) assert.equal(long.error.code, "TOO_LONG");
  const deep = parseCondition("(".repeat(33) + "IT3030" + ")".repeat(33));
  assert.equal(deep.ok, false);
  if (!deep.ok) assert.equal(deep.error.code, "TOO_DEEP");
});
