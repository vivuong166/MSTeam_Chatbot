import assert from "node:assert/strict";
import test from "node:test";
import { describeCondition } from "./conditionFormatter";

test("explains AND, OR and relation markers without flattening alternatives", () => {
  const description = describeCondition("(IT1110!/IT1140),IT3080=");
  assert.match(description, /IT1110 \[tiên quyết: học và đạt trước\]/);
  assert.match(description, /HOẶC/);
  assert.match(description, /IT1140 \[học trước:/);
  assert.match(description, / VÀ /);
  assert.match(description, /IT3080 \[song hành:/);
});

test("applies a group prerequisite to each alternative without changing OR", () => {
  const description = describeCondition("(IT1110/IT1140)!");
  assert.match(description, /ký hiệu cho nhóm: tiên quyết/);
  assert.match(description, /IT1110 \[tiên quyết/);
  assert.match(description, /IT1140 \[tiên quyết/);
  assert.match(description, /HOẶC/);
});

test("applies a group concurrent marker to each required course", () => {
  const description = describeCondition("(BF3508E,BF3509E)=");
  assert.match(description, /BF3508E \[song hành: đã học trước hoặc đăng ký cùng kỳ\]/);
  assert.match(description, /BF3509E \[song hành: đã học trước hoặc đăng ký cùng kỳ\]/);
  assert.match(description, / VÀ /);
});

test("does not guess when a nested course marker differs from its group marker", () => {
  const description = describeCondition("(IT1110!,IT1140)=");
  assert.match(description, /IT1110 \[ký hiệu lồng nhau cần đối chiếu\]/);
  assert.match(description, /IT1140 \[song hành/);
});

test("does not interpret malformed expressions", () => {
  assert.match(describeCondition("(IT1110/"), /Chưa thể phân tích/);
});
