import assert from "node:assert/strict";
import test from "node:test";
import { queryConditionGraph } from "./conditionGraph";
import { renderConditionTreesSvg } from "./conditionTreeSvg";

const row = (code: string, condition: string, name = code) => ({
  "Mã học phần": code, "Tên học phần": name, "Học phần điều kiện": condition
});

test("draws full AND/OR branches, distinct relation types and escaped source text", async () => {
  const rows = [row("IT1000", "(IT2000!/IT3000),IT4000=", "<script>alert(1)</script>"),
    row("IT2000", "IT5000"), row("IT3000", ""), row("IT4000", ""), row("IT5000", "")];
  const graph = await queryConditionGraph("IT1000", { direction: "forward", maxDepth: 2, loadRows: async () => rows });
  const svg = renderConditionTreesSvg([graph], 2);
  assert.match(svg, /<svg/);
  assert.match(svg, /VÀ — các nhóm cùng cần đáp ứng/);
  assert.match(svg, /HOẶC — chọn một nhánh/);
  assert.match(svg, /IT2000 — tiên quyết/);
  assert.match(svg, /IT4000 — song hành/);
  assert.match(svg, /IT5000 — học trước/);
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /&lt;script&gt;/);
});

test("applies a group prerequisite to both alternatives and stops expanding a cycle", async () => {
  const rows = [row("IT1000", "(IT2000/IT3000)!"), row("IT2000", "IT1000"), row("IT3000", "")];
  const graph = await queryConditionGraph("IT1000", { direction: "forward", maxDepth: 3, loadRows: async () => rows });
  const svg = renderConditionTreesSvg([graph], 3);
  assert.match(svg, /NHÓM — ký hiệu nhóm: tiên quyết/);
  assert.match(svg, /IT2000 — tiên quyết/);
  assert.match(svg, /IT3000 — tiên quyết/);
  assert.match(svg, /HOẶC — chọn một nhánh/);
  assert.match(svg, /Vòng tham chiếu/);
});

test("shows a group concurrent marker on each AND branch", async () => {
  const rows = [row("IT1000", "(BF3508E,BF3509E)="), row("BF3508E", ""), row("BF3509E", "")];
  const graph = await queryConditionGraph("IT1000", { direction: "forward", maxDepth: 1, loadRows: async () => rows });
  const svg = renderConditionTreesSvg([graph], 1);
  assert.match(svg, /BF3508E — song hành/);
  assert.match(svg, /BF3509E — song hành/);
  assert.match(svg, /VÀ — các nhóm cùng cần đáp ứng/);
});
