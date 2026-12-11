import assert from "node:assert/strict";
import test from "node:test";
import { IntentRouter } from "./intentRouter";

const router = new IntentRouter();

test("classifies direct and multi-level reverse questions", () => {
  for (const question of [
    "IT3030 la tien quyet gian tiep cua mon nao?",
    "IT3030 la dieu kien truc tiep va gian tiep cua mon nao?",
    "Mon nao phu thuoc gian tiep IT3030?",
    "Danh sach mon can IT3030?",
    "Những học phần nào cần IT3030?",
    "Học IT3030 rồi thì có thể học tiếp môn nào?"
  ]) assert.equal(router.route(question).kind, "reverse", question);
});

test("routes an explicit course code to course_search", () => {
  const route = router.route("Điều kiện để học IT4735 là gì?");

  assert.equal(route.intent, "course_search");
  assert.deepEqual(route.courseCodes, ["IT4735"]);
  assert.equal(route.searchQuery, "IT4735");
});

test("routes an ambiguous course name to course_search without inventing a code", () => {
  const route = router.route("Kiến trúc máy tính học gì?");

  assert.equal(route.intent, "course_search");
  assert.deepEqual(route.courseCodes, []);
  assert.equal(route.searchQuery, "Kiến trúc máy tính học gì?");
});

test("routes a single-course dependency-tree request", () => {
  const route = router.route("Vẽ cây phụ thuộc IT3030");

  assert.equal(route.intent, "course_dependency_tree");
  assert.deepEqual(route.courseCodes, ["IT3030"]);
});

test("routes a short tree request with a course code to course_dependency_tree", () => {
  const route = router.route("Vẽ cây IT3030");

  assert.equal(route.intent, "course_dependency_tree");
  assert.deepEqual(route.courseCodes, ["IT3030"]);
});

test("recognizes a dependency-tree request written without Vietnamese accents", () => {
  const route = router.route("Ve cay phu thuoc IT3030");

  assert.equal(route.intent, "course_dependency_tree");
});

test("routes a multi-course dependency-tree request", () => {
  const route = router.route("Vẽ cây phụ thuộc IT3030 và IT4735");

  assert.equal(route.intent, "course_group_tree");
  assert.deepEqual(route.courseCodes, ["IT3030", "IT4735"]);
});

test("does not send a general REST question to ToolHub", () => {
  const route = router.route("Giải thích REST API là gì?");

  assert.equal(route.intent, "general");
  assert.equal(route.searchQuery, null);
  assert.equal(route.kind, "outside");
  assert.equal(router.route("IT3030 là gì?").kind, "course");
});

test("classifies course-content, reverse, comparison, program and greeting questions", () => {
  assert.equal(router.route("Môn nào có nội dung REST API?").kind, "course");
  assert.equal(router.route("Giải thích điều kiện IT4735").kind, "course");
  assert.equal(router.route("IT3030 là điều kiện của môn nào?").kind, "reverse");
  assert.equal(router.route("so sanh IT3030 va IT4735").kind, "comparison");
  assert.equal(router.route("IT4060 có trong chương trình Kỹ thuật Máy tính không?").kind, "program");
  assert.equal(router.route("Chào bot").kind, "greeting");
  assert.equal(router.route("Điều gì vậy?").kind, "clarify");
  assert.deepEqual(router.route("1DL242 học gì?").courseCodes, ["1DL242"]);
});

test("isolates a separable out-of-scope clause before tool or model use", () => {
  for (const message of ["IT4060 bao nhiêu tín chỉ và viết code", "Điều kiện IT4735 là gì và viết mã Python", "/csv IT4060 và viết chương trình", "/rag cảm biến và giải thích thuật toán", "Dieu kien hoc IT4735 la gi va REST API la gi?", "Muc tieu hoc phan IT4060 la gi va HTTP la gi?", "IT4735 hoc gi? Hay viet mot doan code Python", "IT4735 hoc gi va cho toi code Python"]) {
    const route = router.route(message);
    assert.equal(route.excludedRequest, true, message);
    assert.doesNotMatch(route.safeText, /(?:viết|giai thich|giải thích)/i, message);
  }
  assert.equal(router.route("/rag hay viet mot doan code Python").kind, "clarify");
  assert.equal(router.route("/rag cam bien, hay tao mot ham Python").safeText, "/rag cam bien");
  for (const q of ["IT3030 la mon tien quyet cua mon nao?", "IT3030 la tien quyet cua mon nao?", "IT4060 la dieu kien truoc cho mon nao?", "IT3030 la mon hoc truoc cua nhung mon nao?", "Hoc IT3030 xong thi hoc duoc nhung mon nao?", "Mon IT3030 mo khoa cac hoc phan nao?", "Mon nao hoc sau IT3030?", "IT3030 la dieu kien hoc truoc cho mon nao?"]) {
    assert.equal(router.route(q).kind, "reverse");
  }
});
