import assert from "node:assert/strict";
import test from "node:test";
import { replyFromConditionMentions } from "./conditionReply";

test("reports verbatim CSV references while preserving alternatives", async () => {
  const result = await replyFromConditionMentions("IT3030 là điều kiện của những môn nào?", ["IT3030"]);
  assert.equal(result.toolUsed, "csv_catalog");
  assert.match(result.reply, /IT4735/);
  assert.match(result.reply, /HOẶC/);
  assert.match(result.reply, /không suy tất cả các môn là bắt buộc/);
  assert.match(result.reply, /Dữ liệu có thể thiếu/);
  assert.match(result.reply, /đã đáp ứng điều kiện học phần của:[\s\S]*IT4210/);
  assert.match(result.reply, /IT4630[^\n]*IT3040[^\n]*\(học trước\)/);
  assert.match(result.reply, /IT4735[^\n]*IT3080[^\n]*hoặc IT3083/);
});

test("distinguishes indirect paths from direct conditions", async () => {
  const result = await replyFromConditionMentions("IT3030 là điều kiện gián tiếp của môn nào?", ["IT3030"]);
  assert.equal(result.toolUsed, "csv_catalog");
  assert.match(result.reply, /Tầng 1:/);
  assert.match(result.reply, /Tầng 2:/);
  assert.match(result.reply, /Đường nhiều tầng là đường tham chiếu/);
});

test("does not classify an unmarked prior-course reference as a prerequisite", async () => {
  const result = await replyFromConditionMentions("IT3030 là tiên quyết của môn nào?", ["IT3030"]);
  assert.match(result.reply, /Chỉ hiển thị quan hệ cùng loại/);
  assert.doesNotMatch(result.reply, /Tầng 1: IT3030 → IT4210/);
});

test("finds group prerequisite and concurrent markers in relation-filtered queries", async () => {
  const prerequisite = await replyFromConditionMentions("MI1141 là tiên quyết của môn nào?", ["MI1141"]);
  assert.match(prerequisite.reply, /Tầng 1: MI1141 → ET2070/);
  assert.match(prerequisite.reply, /\(MI1141,MI2020\)!/);
  const concurrent = await replyFromConditionMentions("BF3508E là song hành của môn nào?", ["BF3508E"]);
  assert.match(concurrent.reply, /Tầng 1: BF3508E → BF3501E/);
  assert.match(concurrent.reply, /\(BF3508E,BF3509E\)=/);
});

test("asks for verification when the catalog also contains a question-mark suffix", async () => {
  const result = await replyFromConditionMentions("TEX5913 là điều kiện của môn nào?", ["TEX5913"]);
  assert.equal(result.toolUsed, "none");
  assert.match(result.reply, /TEX5913\?/);
  assert.match(result.reply, /xác minh mã/i);
});

test("requires an unambiguous program for a requested program or module filter", async () => {
  const missing = await replyFromConditionMentions("IT3030 là điều kiện của môn nào trong chương trình của em?", ["IT3030"]);
  assert.match(missing.reply, /chọn chương trình và phiên bản/i);
  const module = await replyFromConditionMentions("IT3030 là điều kiện của môn nào trong module An toàn thông tin?", ["IT3030"]);
  assert.match(module.reply, /chọn chương trình và phiên bản/i);
  const filtered = await replyFromConditionMentions("IT3030 là điều kiện của môn nào trong chương trình Kỹ thuật Máy tính?", ["IT3030"]);
  assert.match(filtered.reply, /Kỹ thuật Máy tính/);
  assert.match(filtered.reply, /IT4735/);
});
