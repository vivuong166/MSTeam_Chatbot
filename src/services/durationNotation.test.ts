import assert from "node:assert/strict";
import test from "node:test";
import { describeDurationNotation, parseDurationNotation } from "./durationNotation";

test("weekly notation places practice after exercise", () => {
  assert.deepEqual(parseDurationNotation("3(3-0-1-6)"),
    { credits: 3, theory: 3, exercise: 0, practice: 1, selfStudy: 6 });
  assert.match(describeDurationNotation("3(3-0-1-6)"), /1 tiết thực hành/);
});

test("does not infer practice when a duration is malformed", () => {
  assert.equal(parseDurationNotation("3(3-0-1)"), undefined);
  assert.match(describeDurationNotation("3(3-0-1)"), /Chưa thể tách/);
});
