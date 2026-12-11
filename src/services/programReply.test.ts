import assert from "node:assert/strict";
import test from "node:test";
import { findPrograms, findProgramCourses, loadProgramCatalog } from "./programCatalog";
import { replyFromPrograms } from "./programReply";
import { intentRouter } from "../agent/intentRouter";

test("preserves each source row and handles ambiguous program names", async () => {
  const catalog = await loadProgramCatalog();
  const matches = findPrograms(catalog, "ky thuat may tinh");
  assert.equal(matches.length, 1);
  const occurrences = findProgramCourses(catalog, { courseCode: "IT3160", program: matches[0] });
  assert.deepEqual(occurrences.map(row => row.source.row), [8, 113, 118]);
  assert.equal(new Set(occurrences.map(row => row.moduleName)).size, 3);
  assert.equal(findPrograms(catalog, "khoa hoc may tinh").length, 2);
  const repeated = catalog.report.repeatedInWorkbook.find(row => row.courseCode === "IT3160" && row.file === matches[0].file);
  assert.equal(repeated?.occurrences.length, 3);
});

test("reports program membership with provenance and a label caveat", async () => {
  const result = await replyFromPrograms("IT4060 có trong chương trình Kỹ thuật Máy tính không?", ["IT4060"]);
  assert.equal(result.toolUsed, "program_catalog");
  assert.match(result.reply, /IT4060/);
  assert.match(result.reply, /Kỹ thuật Máy tính/);
  assert.match(result.reply, /Courses!D33:K33/);
  assert.match(result.reply, /chưa xác minh nghĩa vụ/);
  assert.doesNotMatch(result.reply, /không có điều kiện/);
});

test("does not claim membership for an ambiguous or unmatched program", async () => {
  const ambiguous = await replyFromPrograms("IT4060 thuộc chương trình Khoa học máy tính không?", ["IT4060"]);
  assert.match(ambiguous.reply, /nhiều chương trình phù hợp/i);
  const missing = await replyFromPrograms("IT4060 thuộc chương trình chưa biết không?", ["IT4060"]);
  assert.match(missing.reply, /không tìm thấy chương trình/i);
});

test("lists a program in bounded pages and keeps reverse questions separate", async () => {
  const result = await replyFromPrograms("Danh sách môn chương trình Kỹ thuật máy tính trang 2", []);
  assert.match(result.reply, /Trang 2\//);
  assert.match(result.reply, /Nguồn:/);
  assert.equal(intentRouter.route("IT3030 là điều kiện của những môn nào trong chương trình của em?").kind, "reverse");
});

test("applies the requested module filter instead of returning a different module", async () => {
  const result = await replyFromPrograms(
    "IT4060 có thuộc module An toàn thông tin trong chương trình Kỹ thuật Máy tính không?",
    ["IT4060"]
  );
  assert.match(result.reply, /không tìm thấy IT4060/i);
  assert.doesNotMatch(result.reply, /Courses!D33:K33/);
});
