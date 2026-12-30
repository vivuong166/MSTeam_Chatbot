import assert from "node:assert/strict";
import test from "node:test";
import { parseQueryPlan, planRespectsCourseNames, type QueryPlan } from "./queryPlan";
import { executeQueryPlan } from "./plannedQuery";
import { normalizeSpacedCourseCodes } from "./semanticUnderstanding";

const base: QueryPlan = { intent: "lookup", courseCodes: [], courseNames: [], fields: [], keyword: null,
  credits: null, creditOptions: [], creditMode: "exact", codePrefix: null, sortBy: "none", aggregate: "list",
  hasPractice: null, hasCondition: null, withoutRelation: null, limit: null, expression: null,
  studiedCodes: [], passedCodes: [], studiedNames: [], passedNames: [],
  processScore: null, finalScore: null, targetScore: null,
  targetGrade: null, targetGrades: [], style: "normal", language: "vi", scope: "unspecified", programName: null,
  moduleName: null, clarification: null, conceptTopic: null, unknownField: null };

test("accepts a literal course name and rejects invented identifiers", () => {
  const named = parseQueryPlan(JSON.stringify({ ...base, courseNames: ["Chương trình dịch"], fields: ["credits"] }),
    "Môn Chương trình dịch có bao nhiêu tín chỉ?", { courses: [] }, []);
  assert.deepEqual(named?.courseNames, ["Chương trình dịch"]);
  const invented = parseQueryPlan(JSON.stringify({ ...base, courseCodes: ["IT9999"] }),
    "IT4210 có mấy tín chỉ?", { courses: [] }, []);
  assert.equal(invented, undefined);
  const lowercase = parseQueryPlan(JSON.stringify({ ...base, courseCodes: ["it4210"] }),
    "it4210 có mấy tín chỉ?", { courses: [] }, []);
  assert.deepEqual(lowercase?.courseCodes, ["IT4210"]);
  const wrongContext = parseQueryPlan(JSON.stringify({ ...base, courseCodes: ["IT4210"] }),
    "IT4062 có mấy tín chỉ?", { courses: ["IT4210"] }, []);
  assert.equal(wrongContext, undefined);
});

test("normalizes a hyphenated code only when it exists uniquely in the catalog", () => {
  assert.equal(normalizeSpacedCourseCodes("it-4210 mấy tín chỉ", ["IT4210"]), "IT4210 mấy tín chỉ");
  assert.equal(normalizeSpacedCourseCodes("it-4210 mấy tín chỉ", ["IT4210", "IT4210?"]), "it-4210 mấy tín chỉ");
});

test("a newly named course overrides an unrelated remembered code", () => {
  const rows = [{ "Mã học phần": "IT4210", "Tên học phần": "Hệ nhúng" },
    { "Mã học phần": "IT4062", "Tên học phần": "Chương trình dịch" }];
  assert.equal(planRespectsCourseNames({ ...base, courseCodes: ["IT4210"] },
    "Thế còn môn Chương trình dịch?", rows), false);
  assert.equal(planRespectsCourseNames({ ...base, courseNames: ["Chương trình dịch"] },
    "Thế còn môn Chương trình dịch?", rows), true);
});

test("a course title containing 'chương trình' stays a course lookup", async () => {
  const result = await executeQueryPlan({ ...base, courseNames: ["Chương trình dịch"], fields: ["credits"] },
    "Chương trình dịch mấy tín chỉ?", { courses: [] });
  assert.equal(result.toolUsed, "csv_catalog");
  assert.match(result.canonicalAnswer, /Chương trình dịch/);
  assert.match(result.canonicalAnswer, /Số tín chỉ:/);
});

test("course lookup explains weekly practice without calling it separate credits", async () => {
  const result = await executeQueryPlan({ ...base, courseCodes: ["IT4210"], fields: ["credits", "practice"] },
    "IT4210 có bao nhiêu tín chỉ lý thuyết và thực hành?", { courses: [] });
  assert.match(result.canonicalAnswer, /1 tiết thực hành/);
  assert.match(result.canonicalAnswer, /không ghi số tín chỉ tách riêng/);
});

test("a model-proposed expansion of an abbreviation is treated as a candidate", async () => {
  const plan = parseQueryPlan(JSON.stringify({ ...base, courseNames: ["Lập trình hướng đối tượng"], fields: ["credits"] }),
    "môn OOP mấy tín?", { courses: [] }, []);
  assert.ok(plan);
  const result = await executeQueryPlan(plan!, "môn OOP mấy tín?", { courses: [] });
  assert.match(result.canonicalAnswer, /có nhiều học phần phù hợp/i);
  assert.match(result.canonicalAnswer, /IT3100/);
});

test("condition scenario preserves an OR alternative and does not require unrelated branches", async () => {
  const result = await executeQueryPlan({ ...base, intent: "condition_scenario", courseCodes: ["IT4735"],
    studiedCodes: ["IT3083"] }, "Nếu đã học IT3083 thì IT4735 sao?", { courses: ["IT4735"] });
  assert.match(result.canonicalAnswer, /đáp ứng biểu thức/);
  assert.doesNotMatch(result.canonicalAnswer, /còn cần.*IT3030/);
});

test("a studied course name with multiple CSV codes is clarified before scenario reasoning", async () => {
  const result = await executeQueryPlan({ ...base, intent: "condition_scenario", courseCodes: ["IT4735"],
    studiedNames: ["Mạng máy tính"] }, "Tôi đã học Mạng máy tính, IT4735 thì sao?", { courses: ["IT4735"] });
  assert.match(result.canonicalAnswer, /mã môn bạn đã học\/đạt|Chưa tìm thấy/);
});

test("a follow-up can evaluate a hypothetical expression without treating its codes as catalog targets", async () => {
  const result = await executeQueryPlan({ ...base, intent: "condition_scenario",
    expression: "IT1110!, IT1120/IT1130", passedCodes: ["IT1110", "IT1130"] },
  "Nếu đã qua IT1110 và IT1130 thì sao?", { courses: [] });
  assert.match(result.canonicalAnswer, /biểu thức điều kiện đã được đáp ứng/);
  assert.match(result.canonicalAnswer, /giả định/);
});

test("grading uses the confirmed final-exam weight and avoids unsupported official thresholds", async () => {
  const state = { courses: ["IT4210"], grade: { course: "IT4210", processScore: 8 } };
  const result = await executeQueryPlan({ ...base, intent: "grading", finalScore: 6 },
    "Cuối kỳ 6 thì tổng kết bao nhiêu?", state);
  assert.match(result.canonicalAnswer, /6\.8\/10/);
  assert.match(result.canonicalAnswer, /trước làm tròn/);
  assert.match(result.canonicalAnswer, /chưa phải kết luận điểm chính thức/);
  const invalid = await executeQueryPlan({ ...base, intent: "grading", processScore: -1 },
    "Quá trình -1 thì sao?", state);
  assert.match(invalid.canonicalAnswer, /ngoài khoảng 0–10/);
});

test("filter supports distinct counts, OR credits and contradictory AND credits", async () => {
  const count = await executeQueryPlan({ ...base, intent: "filter", codePrefix: "IT", aggregate: "count" },
    "Có bao nhiêu mã bắt đầu bằng IT?", { courses: [] });
  assert.match(count.canonicalAnswer, /mã học phần duy nhất/);
  assert.doesNotMatch(count.canonicalAnswer, /Đang hiển thị/);
  const alternatives = await executeQueryPlan({ ...base, intent: "filter", creditOptions: [2, 3],
    creditMode: "any", hasPractice: true, limit: 3 }, "Môn 2 hoặc 3 tín chỉ có thực hành", { courses: [] });
  assert.match(alternatives.canonicalAnswer, /mã học phần duy nhất/);
  assert.match(alternatives.canonicalAnswer, /Thời lượng không theo dạng/);
  const impossible = await executeQueryPlan({ ...base, intent: "filter", creditOptions: [2, 3],
    creditMode: "all" }, "Môn 2 và 3 tín chỉ cùng lúc", { courses: [] });
  assert.match(impossible.canonicalAnswer, /không thể đồng thời/);
  const noPrior = await executeQueryPlan({ ...base, intent: "filter", credits: 2,
    withoutRelation: "prior", limit: 2 }, "Môn 2 tín chỉ không có học trước", { courses: [] });
  assert.match(noPrior.canonicalAnswer, /mã học phần duy nhất/);
  assert.match(noPrior.canonicalAnswer, /biểu thức điều kiện không phân tích được/);
});

test("comparison reports an unknown code without losing the known courses", async () => {
  const result = await executeQueryPlan({ ...base, intent: "comparison",
    courseCodes: ["IT4210", "IT4062", "IT999999"] },
  "So sánh IT4210, IT4062 và IT999999", { courses: [] });
  assert.match(result.canonicalAnswer, /IT4210/);
  assert.match(result.canonicalAnswer, /IT4062/);
  assert.match(result.canonicalAnswer, /Chưa tìm thấy.*IT999999/s);
  assert.match(result.canonicalAnswer, /tín chỉ nhất|cùng có/);
});

test("sum computes course credits from source rows", async () => {
  const result = await executeQueryPlan({ ...base, intent: "sum", courseCodes: ["IT4210", "IT4062"] },
    "Tổng tín chỉ IT4210 và IT4062?", { courses: [] });
  assert.match(result.canonicalAnswer, /Tổng cộng \d+(?:\.\d+)? tín chỉ/);
  assert.match(result.canonicalAnswer, /IT4210/);
  assert.match(result.canonicalAnswer, /IT4062/);
});
