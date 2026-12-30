import type { AgentIntent, AgentTool } from "../domain/agent";
import type { ConversationContext } from "../repositories/conversationContextRepository";
import { getCsvCatalogRows } from "../services/csvCatalog";
import { parseCondition } from "../services/conditionParser";
import { describeCondition, compactConditionLegend } from "../services/conditionFormatter";
import { conditionAlternatives, conditionRequiresCourse, remainingConditionAlternatives } from "../services/conditionReasoning";
import { replyFromConditionMentions } from "../services/conditionReply";
import { replyForAbsence } from "../services/absenceConditionReply";
import { replyFromPrograms } from "../services/programReply";
import { resolveProgramScope, resolveSavedProgramScope, type ProgramScope } from "../services/programScope";
import type { QueryPlan, PlanField } from "./queryPlan";
import { searchRelevant } from "../../rag/search";
import { describeDurationNotation, parseDurationNotation } from "../services/durationNotation";

type Row = Record<string, string>;
export type PlannedResult = {
  canonicalAnswer: string;
  evidence: unknown;
  toolUsed: AgentTool;
  intent: AgentIntent;
  selectedCourses?: string[];
  clarificationCandidates?: string[];
  pendingDirection?: string;
  pendingScope?: { question: string; code: string };
  compose?: boolean;
};

const SOURCE = "Nguồn: CSV học phần ngày 26/10/2026.";
const fold = (text: string) => text.toLocaleLowerCase("vi-VN").normalize("NFD")
  .replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
const code = (row: Row) => row["Mã học phần"].toUpperCase();
const title = (row: Row) => `${code(row)} — ${row["Tên học phần"]}`;
const fieldNames: Record<PlanField, string> = {
  code: "Mã học phần", name: "Tên học phần", credits: "Số tín chỉ", tuition_credits: "TC học phí",
  duration: "Thời lượng", practice: "Thời lượng", faculty: "Viện Quản lý",
  conditions: "Học phần điều kiện", english_name: "Tên tiếng anh", objectives: "Mục tiêu",
  content: "Nội dung", weight: "Trọng số", assessment: "Hình thức đánh giá",
  instructor: "Giảng viên", schedule: "Lịch học"
};

function pickRow(row: Row, fields: PlanField[]): Row {
  const wanted = new Set(["Mã học phần", "Tên học phần", ...fields.map(field => fieldNames[field])]);
  if (!fields.length) ["Số tín chỉ", "Học phần điều kiện", "Viện Quản lý"].forEach(field => wanted.add(field));
  return Object.fromEntries([...wanted].map(key => [key, (row[key] || "").slice(0, 2000)]));
}

function findSubjects(plan: QueryPlan, rows: Row[], state: ConversationContext): { found: Row[]; missing: string[]; issue?: PlannedResult } {
  const subjects = [...plan.courseCodes, ...plan.courseNames];
  if (!subjects.length && state.courses.length) subjects.push(...state.courses);
  if (!subjects.length) return { found: [], missing: [], issue: {
    canonicalAnswer: "Bạn muốn hỏi về học phần nào? Cho mình mã hoặc tên môn nhé.", evidence: {}, toolUsed: "none", intent: "course_search", compose: false
  } };
  const found: Row[] = [];
  const missing: string[] = [];
  for (const subject of subjects) {
    const normalized = fold(subject);
    const byCode = rows.filter(row => fold(code(row)) === normalized);
    const byName = rows.filter(row => fold(row["Tên học phần"]) === normalized || fold(row["Tên tiếng anh"] || "") === normalized);
    const partial = rows.filter(row => fold(row["Tên học phần"]).includes(normalized) || fold(row["Tên tiếng anh"] || "").includes(normalized));
    const matches = byCode.length ? byCode : byName.length ? byName : partial;
    if (!matches.length) { missing.push(subject); continue; }
    if (matches.length !== 1 || rows.some(row => code(row) === `${code(matches[0])}?`)) {
      const candidates = [...new Set(matches.map(code))].slice(0, 12);
      return { found: [], missing, issue: {
        canonicalAnswer: `Có nhiều học phần phù hợp với “${subject}”: ${matches.slice(0, 12).map(title).join("; ")}. Bạn chọn mã môn cần tra nhé.\n${SOURCE}`,
        evidence: { candidates: matches.slice(0, 12).map(row => pickRow(row, [])) },
        toolUsed: "csv_catalog", intent: "course_search", clarificationCandidates: candidates, compose: false
      } };
    }
    if (!found.some(row => code(row) === code(matches[0]))) found.push(matches[0]);
  }
  if (!found.length && missing.length) return { found, missing, issue: {
    canonicalAnswer: `Chưa tìm thấy học phần ${missing.map(value => `“${value}”`).join(", ")} trong snapshot CSV. Bạn kiểm tra lại mã hoặc tên môn nhé.\n${SOURCE}`,
    evidence: { missing }, toolUsed: "csv_catalog", intent: "course_search", compose: false
  } };
  return { found, missing };
}

async function scopeFor(plan: QueryPlan, question: string, state: ConversationContext): Promise<ProgramScope> {
  if (plan.scope === "selected") return state.program ? resolveSavedProgramScope(state.program)
    : { kind: "clarify", reply: "Bạn chưa chọn chương trình cho hội thoại này. Hãy chọn chương trình hoặc hỏi trên toàn bộ CSV nhé." };
  if (plan.scope === "named") return resolveProgramScope(question);
  return { kind: "all", label: "toàn bộ snapshot CSV" };
}

function simple(canonicalAnswer: string, evidence: unknown = {}, toolUsed: AgentTool = "none",
  compose = false): PlannedResult {
  return { canonicalAnswer, evidence, toolUsed, intent: "course_search", compose };
}

function conditionLines(row: Row, names: Map<string, string>): string[] {
  const raw = row["Học phần điều kiện"];
  if (!raw) return ["CSV không ghi học phần điều kiện cho môn này."];
  const parsed = parseCondition(raw);
  if (!parsed.ok) return [`Chuỗi điều kiện gốc: ${raw}. Chưa thể phân tích chắc chắn: ${parsed.error.message}.`];
  const alternatives = conditionAlternatives(parsed.expression);
  if (!alternatives.ok) return [`Điều kiện gốc: ${raw}. Diễn giải: ${describeCondition(raw)}.`];
  const relation = { prior: "học xong trước, không bắt buộc phải đạt", prerequisite: "học và đạt trước", concurrent: "đã học trước hoặc học cùng kỳ" };
  return [`Điều kiện gốc: ${raw}.`, `Cần đáp ứng ít nhất một trong ${alternatives.alternatives.length} trường hợp:`,
    ...alternatives.alternatives.map((branch, index) => `${index + 1}. ${branch.map(atom =>
      `${atom.code}${names.has(atom.code) ? ` — ${names.get(atom.code)}` : ""} (${relation[atom.relation]})`).join(" và ")}.`)];
}

function containsRelation(raw: string, relation: "prior" | "prerequisite" | "concurrent"): boolean | undefined {
  if (!raw) return false;
  const parsed = parseCondition(raw);
  if (!parsed.ok) return undefined;
  const alternatives = conditionAlternatives(parsed.expression);
  if (!alternatives.ok) return undefined;
  return alternatives.alternatives.some(branch => branch.some(atom => atom.relation === relation));
}

function formatRows(rows: Row[], fields: PlanField[], names: Map<string, string>): string {
  const requested = fields.length ? fields : ["credits", "faculty", "conditions"] as PlanField[];
  return rows.map(row => {
    const lines = [title(row)];
    for (const field of requested) {
      if (field === "code" || field === "name") continue;
      if (field === "conditions") { lines.push(...conditionLines(row, names)); continue; }
      if (field === "practice") {
        lines.push(`${describeDurationNotation(row["Thời lượng"])} CSV không ghi số tín chỉ tách riêng cho lý thuyết và thực hành.`);
        continue;
      }
      if (field === "duration") {
        lines.push(describeDurationNotation(row["Thời lượng"]));
        continue;
      }
      if (field === "weight") {
        lines.push(`Trọng số điểm cuối kỳ: ${row["Trọng số"] || "chưa có trong CSV"}.`);
        continue;
      }
      const label = fieldNames[field];
      if (field === "instructor" || field === "schedule" || field === "assessment") {
        lines.push(`Chưa có dữ liệu xác thực về ${label.toLowerCase()} trong snapshot CSV.`);
      } else lines.push(`${label}: ${row[label] || "chưa có thông tin trong CSV"}`);
    }
    return lines.join("\n");
  }).join("\n\n");
}

function comparisonInsights(rows: Row[], fields: PlanField[]): string {
  if (rows.length < 2) return "";
  const insights: string[] = [];
  if (!fields.length || fields.includes("credits")) {
    const values = rows.map(row => Number(row["Số tín chỉ"].replace(",", ".")));
    if (values.every(Number.isFinite)) {
      const highest = Math.max(...values), lowest = Math.min(...values);
      insights.push(highest === lowest ? `Các môn cùng có ${highest} tín chỉ học phần.` :
        `Nhiều tín chỉ nhất: ${rows.filter((_, index) => values[index] === highest).map(title).join(", ")} (${highest}); ` +
        `ít nhất: ${rows.filter((_, index) => values[index] === lowest).map(title).join(", ")} (${lowest}); chênh lệch ${Number((highest - lowest).toFixed(3))} tín chỉ.`);
    }
  }
  if (fields.includes("practice") || fields.includes("duration") || !fields.length) {
    const values = rows.map(row => parseDurationNotation(row["Thời lượng"]));
    if (values.every(value => value !== undefined)) {
      const practice = values.map(value => value!.practice);
      const highest = Math.max(...practice), lowest = Math.min(...practice);
      insights.push(highest === lowest ? `Các môn cùng có ${highest} tiết thực hành mỗi tuần.` :
        `Nhiều tiết thực hành nhất: ${rows.filter((_, index) => practice[index] === highest).map(title).join(", ")} (${highest} tiết/tuần); ` +
        `ít nhất: ${rows.filter((_, index) => practice[index] === lowest).map(title).join(", ")} (${lowest} tiết/tuần).`);
    }
  }
  if (fields.includes("conditions") || !fields.length) {
    for (const target of rows) {
      const raw = target["Học phần điều kiện"];
      const parsed = raw ? parseCondition(raw) : undefined;
      const options = parsed?.ok ? conditionAlternatives(parsed.expression) : undefined;
      if (!options?.ok) continue;
      for (const source of rows) {
        if (source === target) continue;
        const appears = options.alternatives.some(branch => branch.some(atom => atom.code === code(source)));
        if (appears) insights.push(`${title(source)} xuất hiện trong điều kiện của ${title(target)}` +
          (conditionRequiresCourse(options.alternatives, code(source)) ? " ở mọi nhánh." : " ở một nhánh lựa chọn, không bắt buộc riêng môn này."));
      }
    }
  }
  return insights.join("\n");
}

function scenario(plan: QueryPlan, targets: Row[], rows: Row[]): PlannedResult {
  const facts = new Map<string, "studied" | "passed">();
  for (const code of plan.studiedCodes) facts.set(code, "studied");
  for (const code of plan.passedCodes) facts.set(code, "passed");
  if (!facts.size) return simple("Bạn đã học hoặc đã đạt những mã môn nào? Mình cần thông tin đó để xét điều kiện.");
  const names = new Map(rows.map(row => [code(row), row["Tên học phần"]]));
  const answers = targets.map(row => {
    const raw = row["Học phần điều kiện"];
    if (!raw) return `${title(row)}: CSV không ghi điều kiện học phần; chưa đủ căn cứ để kết luận mọi điều kiện đăng ký.`;
    const parsed = parseCondition(raw);
    const options = parsed.ok ? conditionAlternatives(parsed.expression) : undefined;
    if (!options?.ok) return `${title(row)}: chưa phân tích chắc chắn điều kiện ${raw}.`;
    const remaining = remainingConditionAlternatives(options.alternatives, facts);
    if (remaining.some(branch => branch.length === 0)) return `${title(row)}: các môn bạn nêu đáp ứng biểu thức điều kiện học phần trong CSV. Không đồng nghĩa chắc chắn được đăng ký.`;
    return `${title(row)}: còn cần một trong các cách sau: ${remaining.map(branch =>
      branch.map(atom => `${atom.code}${names.has(atom.code) ? ` — ${names.get(atom.code)}` : ""} ` +
        (atom.relation === "prerequisite" ? "(phải đạt)" : atom.relation === "concurrent" ? "(học trước hoặc cùng kỳ)" : "(học trước)"))
        .join(" và ")).join("; hoặc ")}.`;
  });
  return { canonicalAnswer: `${answers.join("\n")}\n${SOURCE} Đây là giả định theo thông tin bạn cung cấp, chưa đối chiếu hồ sơ học tập.`,
    evidence: { facts: Object.fromEntries(facts), targets: targets.map(row => pickRow(row, ["conditions"])) },
    toolUsed: "csv_catalog", intent: "course_search", selectedCourses: targets.map(code), compose: true };
}

function expressionScenario(plan: QueryPlan): PlannedResult {
  const expression = plan.expression!;
  const parsed = parseCondition(expression);
  if (!parsed.ok) return simple(`Chưa phân tích được biểu thức “${expression}”: ${parsed.error.message}.`);
  const options = conditionAlternatives(parsed.expression);
  if (!options.ok) return simple(`Biểu thức “${expression}” quá phức tạp hoặc chưa rõ quan hệ để kết luận chắc chắn.`);
  const facts = new Map<string, "studied" | "passed">();
  for (const code of plan.studiedCodes) facts.set(code, "studied");
  for (const code of plan.passedCodes) facts.set(code, "passed");
  if (!facts.size) return simple("Bạn cho mình biết những mã môn đã học hoặc đã đạt để xét biểu thức này nhé.");
  const remaining = remainingConditionAlternatives(options.alternatives, facts);
  const answer = remaining.some(branch => branch.length === 0)
    ? "Theo các môn bạn nêu, biểu thức điều kiện đã được đáp ứng."
    : `Các môn bạn nêu chưa đủ. Còn cần một trong các nhánh: ${remaining.map(branch =>
      branch.map(atom => `${atom.code} (${atom.relation === "prerequisite" ? "phải đạt" : atom.relation === "concurrent" ? "học trước hoặc cùng kỳ" : "học trước"})`)
        .join(" và ")).join("; hoặc ")}.`;
  return simple(`Với biểu thức giả định “${expression}”: ${answer} Đây chỉ là phân tích cú pháp theo dữ kiện bạn cung cấp, không xác nhận điều kiện đăng ký của môn cụ thể.`,
    { expression, facts: Object.fromEntries(facts), alternatives: options.alternatives }, "csv_catalog");
}

function resolveFactNames(names: string[], rows: Row[]): { codes: string[]; issue?: PlannedResult } {
  const codes: string[] = [];
  for (const name of names) {
    const exact = rows.filter(row => fold(row["Tên học phần"]) === fold(name));
    const matches = exact.length ? exact : rows.filter(row => fold(row["Tên học phần"]).includes(fold(name)));
    const candidates = [...new Set(matches.map(code))];
    if (candidates.length !== 1 || matches.length !== 1) return { codes, issue: {
      canonicalAnswer: candidates.length
        ? `Tên môn “${name}” có nhiều mã: ${matches.slice(0, 12).map(title).join("; ")}. Bạn cho mình mã môn bạn đã học/đạt để xét đúng điều kiện nhé.`
        : `Chưa tìm thấy môn “${name}” trong CSV. Bạn cho mình mã hoặc tên chính xác nhé.`,
      evidence: { name, candidates }, toolUsed: "csv_catalog", intent: "course_search",
      clarificationCandidates: candidates.slice(0, 8), compose: false
    } };
    codes.push(candidates[0]);
  }
  return { codes: [...new Set(codes)] };
}

function grade(plan: QueryPlan, row: Row, state: ConversationContext): PlannedResult {
  const invalid = [plan.processScore, plan.finalScore, plan.targetScore].find(value =>
    value !== null && (value < 0 || value > 10));
  if (invalid !== undefined) return simple(`Điểm ${invalid} nằm ngoài khoảng 0–10, nên mình không dùng để tính. Bạn kiểm tra lại điểm nhé.`);
  const previous = state.grades?.[code(row)] || (state.grade?.course === code(row) ? state.grade : undefined);
  const process = plan.processScore ?? previous?.processScore ?? null;
  const final = plan.finalScore ?? previous?.finalScore ?? null;
  const target = plan.targetScore ?? previous?.targetScore ?? null;
  const rawWeight = row["Trọng số"] || "";
  const weight = Number(rawWeight.replace(",", "."));
  const knownWeight = rawWeight !== "" && Number.isFinite(weight) && weight >= 0 && weight <= 1;
  const prefix = `${title(row)}. CSV ghi Trọng số: ${rawWeight || "chưa có"}.`;
  const caveat = "Trọng số trong snapshot là tỷ trọng điểm cuối kỳ theo quy ước đã xác nhận. Chưa có quy tắc làm tròn, điểm liệt và ngưỡng điểm chữ, nên đây chưa phải kết luận điểm chính thức.";
  const requestedGrades = [...new Set([...plan.targetGrades, ...(plan.targetGrade ? [plan.targetGrade] : [])])];
  const gradeLimit = requestedGrades.length ? ` Snapshot không có ngưỡng để xác định điểm chữ ${requestedGrades.join(" và ")}; nếu bạn cung cấp các ngưỡng chính thức, mình có thể tính mục tiêu có điều kiện.` : "";
  const assessmentLimit = plan.fields.includes("assessment") ? " Snapshot chỉ ghi trọng số cuối kỳ; không tách riêng tỷ lệ giữa kỳ, chuyên cần hoặc hình thức thi." : "";
  if (!knownWeight) return simple(`${prefix} Chưa đủ trọng số xác thực để tính điểm.${gradeLimit}${assessmentLimit} ${caveat}\n${SOURCE}`, { row: pickRow(row, ["weight"]) }, "csv_catalog");
  const formula = `Công thức theo trọng số CSV: điểm tổng kết trước làm tròn = ${(1 - weight).toFixed(2)} × điểm quá trình + ${weight.toFixed(2)} × điểm cuối kỳ.`;
  let result = formula;
  if (process !== null && final !== null) result += ` Với điểm bạn nêu ${process} và ${final}, kết quả trước làm tròn là ${Number(((1 - weight) * process + weight * final).toFixed(3))}/10.`;
  else if (target !== null && process !== null && weight > 0) {
    const needed = (target - (1 - weight) * process) / weight;
    result += needed > 10 ? ` Mục tiêu ${target}/10 không thể đạt chỉ bằng điểm cuối kỳ trong khoảng 0–10 theo trọng số CSV.`
      : ` Với điểm quá trình ${process}, cần ít nhất ${Number(Math.max(0, needed).toFixed(3))} điểm cuối kỳ để đạt tổng kết trước làm tròn ${target}/10.`;
  } else if (process === null || final === null) result += ` Đã ghi nhận ${process !== null ? `điểm quá trình ${process}` : "chưa có điểm quá trình"} và ` +
    `${final !== null ? `điểm cuối kỳ ${final}` : "chưa có điểm cuối kỳ"}. Bạn cho mình điểm còn thiếu nếu muốn tính một kết quả cụ thể.`;
  return simple(`${prefix} ${result}${gradeLimit}${assessmentLimit} ${caveat}\n${SOURCE}`,
    { row: pickRow(row, ["weight"]), process, final, target, formula }, "csv_catalog");
}

export async function executeQueryPlan(plan: QueryPlan, question: string, state: ConversationContext): Promise<PlannedResult> {
  if (plan.intent === "outside") return simple("Mình hỗ trợ tra cứu và tư vấn dựa trên dữ liệu học phần HUST. Bạn có thể hỏi về môn, điều kiện hoặc chương trình học.");
  if (plan.intent === "unsupported") {
    const unavailable = {
      difficulty: "độ khó hoặc mức dễ qua", pass_rate: "tỷ lệ qua/trượt", enrollment: "số chỗ còn lại",
      timetable: "lịch học hoặc lịch thi", instructor: "giảng viên giảng dạy", exam: "đề thi hoặc hình thức thi",
      tuition_money: "số tiền học phí cá nhân", grade_statistics: "điểm trung bình của sinh viên",
      future_credits: "thay đổi tín chỉ trong tương lai", official_eligibility: "quyền đăng ký học phần của bạn",
      other: "thông tin này"
    };
    return simple(`Snapshot CSV không có dữ liệu xác thực về ${unavailable[plan.unknownField || "other"]}. Mình chưa thể kết luận từ mã hoặc tên môn. Bạn kiểm tra nguồn học vụ chính thức hoặc cung cấp quy định liên quan nhé.`, {}, "csv_catalog");
  }
  if (plan.intent === "source") {
    if (!plan.courseCodes.length && !plan.courseNames.length && !state.courses.length)
      return simple(`Snapshot học phần đang dùng có ngày nguồn 26/10/2026 (${SOURCE}). Đây là ngày ghi trên tệp nguồn, không chứng minh ngày dữ liệu được nhập hoặc cập nhật trên hệ thống đăng ký.`);
    const sourceRows = await getCsvCatalogRows();
    const subjects = findSubjects(plan, sourceRows, state);
    if (subjects.issue) return subjects.issue;
    const fields = plan.fields.length ? plan.fields : ["credits"] as PlanField[];
    return simple(`${formatRows(subjects.found, fields, new Map(sourceRows.map(row => [code(row), row["Tên học phần"]])))}\n${SOURCE} Đây là dữ liệu trong snapshot CSV; mình chưa có URL trang nguồn chính thức để dẫn trực tiếp.`,
      { rows: subjects.found.map(row => pickRow(row, fields)) }, "csv_catalog");
  }
  if (plan.intent === "availability") return simple("Snapshot hiện có không chứa lịch mở lớp, giảng viên hoặc học kỳ sắp tới. Mình chưa thể xác nhận thông tin này; bạn kiểm tra trên hệ thống đăng ký học phần của trường nhé.");
  if (plan.intent === "clarify") {
    const subject = plan.courseCodes[0] || state.courses[0];
    if (subject) return { ...simple(`Bạn muốn xem điều kiện để học ${subject}, các môn có ${subject} trong điều kiện, hay cả hai?`),
      selectedCourses: [subject], pendingDirection: subject };
    if (plan.courseNames.length) {
      const matches = findSubjects(plan, await getCsvCatalogRows(), state);
      if (matches.issue) return matches.issue;
      return simple(`Bạn muốn biết thông tin nào về ${matches.found.map(title).join(", ")}: tín chỉ, nội dung hay điều kiện học?`);
    }
    return simple("Bạn cho mình mã hoặc tên môn và điều bạn muốn biết nhé.");
  }
  if (plan.intent === "concept") {
    if (plan.conceptTopic === "credits_duration") return simple("Số tín chỉ học phần là tổng khối lượng tín chỉ của môn. Ký hiệu Thời lượng tách riêng số tiết lý thuyết, phần bài tập, số tiết thực hành và số tiết tự học trong một tuần; số tiết không đồng nhất với số tín chỉ.\n" + SOURCE, {}, "csv_catalog", true);
    if (plan.conceptTopic === "duration_notation") {
      const notation = plan.expression || question.match(/\d+(?:[.,]\d+)?\s*\(\s*\d+(?:[.,]\d+)?\s*-\s*\d+(?:[.,]\d+)?\s*-\s*\d+(?:[.,]\d+)?\s*-\s*\d+(?:[.,]\d+)?\s*\)/)?.[0];
      return simple(notation ? describeDurationNotation(notation) :
        "Ký hiệu thời lượng có dạng tín chỉ học phần (lý thuyết - bài tập - thực hành - tự học) trong một tuần.", {}, "csv_catalog", true);
    }
    if (plan.conceptTopic === "program_requirement") return simple("Học phần tự chọn hay bắt buộc phải xét theo chương trình, phiên bản và module cụ thể. Bạn cho mình tên chương trình/khóa để tra đúng nguồn Excel nhé.");
    return simple(`${compactConditionLegend}\nĐây là cách hiểu đã xác nhận cho snapshot CSV; điều kiện đăng ký thực tế còn phụ thuộc thông tin học vụ khác.`, {}, "csv_catalog", true);
  }
  if (plan.intent === "condition_expression") {
    if (!plan.expression) return simple(`${compactConditionLegend}\nDấu / là HOẶC, dấu phẩy là VÀ; / được xử lý trước dấu phẩy.`, {}, "csv_catalog", true);
    const parsed = parseCondition(plan.expression);
    if (!parsed.ok) return simple(`Chưa phân tích được biểu thức “${plan.expression}”: ${parsed.error.message}.`);
    const options = conditionAlternatives(parsed.expression);
    const explanation = options.ok ? options.alternatives.map((branch, i) =>
      `${i + 1}. ${branch.map(atom => `${atom.code} (${atom.relation === "prerequisite" ? "học và đạt trước" : atom.relation === "concurrent" ? "học trước hoặc cùng kỳ" : "học xong trước"})`).join(" và ")}`).join("\n")
      : describeCondition(plan.expression);
    return simple(`Biểu thức giả định “${plan.expression}” có nghĩa cần đáp ứng một trong các trường hợp:\n${explanation}\n${compactConditionLegend}\nĐây là diễn giải cú pháp, không xác nhận biểu thức thuộc một môn cụ thể.`,
      { expression: plan.expression, alternatives: options }, "csv_catalog", true);
  }
  if (plan.intent === "reverse" || plan.intent === "both" || plan.intent === "absence") {
    const subject = plan.courseCodes[0] || state.courses[0];
    if (!subject) return simple("Bạn muốn tìm các môn có mã nào trong điều kiện? Cho mình mã môn nhé.");
    if (state.program && plan.scope === "unspecified") return {
      ...simple(`Bạn muốn xem các môn có ${subject} trong điều kiện theo chương trình đã chọn hay toàn bộ CSV?`),
      selectedCourses: [subject], pendingScope: { question, code: subject }
    };
    const scope = await scopeFor(plan, question, state);
    if (scope.kind === "clarify") return simple(scope.reply);
    const reply = plan.intent === "absence" ? await replyForAbsence(subject, scope)
      : await replyFromConditionMentions(`${subject} là điều kiện của môn nào?`, [subject], scope);
    let canonicalAnswer = reply.reply;
    if (plan.intent === "both") {
      const rows = await getCsvCatalogRows();
      const target = rows.filter(row => code(row) === subject);
      if (target.length === 1) canonicalAnswer = `Điều kiện để học ${title(target[0])}:\n${formatRows(target, ["conditions"], new Map(rows.map(row => [code(row), row["Tên học phần"]])))}\n\nCác môn có ${subject} trong điều kiện:\n${canonicalAnswer}`;
    }
    return { canonicalAnswer, evidence: reply.audit?.toolResponseSummary || {}, toolUsed: reply.toolUsed,
      intent: reply.intent, selectedCourses: [subject], compose: reply.audit?.status === "success" };
  }
  if (plan.intent === "program") {
    const reply = await replyFromPrograms(question, plan.courseCodes);
    return { canonicalAnswer: reply.reply, evidence: reply.audit?.toolResponseSummary || {}, toolUsed: reply.toolUsed,
      intent: reply.intent, selectedCourses: plan.courseCodes, compose: reply.audit?.status === "success" };
  }
  const rows = await getCsvCatalogRows();
  const names = new Map(rows.map(row => [code(row), row["Tên học phần"]]));
  let scenarioPlan = plan;
  if (plan.intent === "condition_scenario" && (plan.studiedNames.length || plan.passedNames.length)) {
    const studied = resolveFactNames(plan.studiedNames, rows);
    if (studied.issue) return studied.issue;
    const passed = resolveFactNames(plan.passedNames, rows);
    if (passed.issue) return passed.issue;
    scenarioPlan = { ...plan, studiedCodes: [...new Set([...plan.studiedCodes, ...studied.codes])],
      passedCodes: [...new Set([...plan.passedCodes, ...passed.codes])] };
  }
  if (plan.intent === "condition_scenario" && plan.expression && !plan.courseCodes.length && !plan.courseNames.length)
    return expressionScenario(scenarioPlan);
  if (plan.intent === "discovery" || plan.intent === "advice") {
    const result = await searchRelevant(plan.keyword || question);
    const hits = result.hits.slice(0, Math.min(plan.limit || 8, 12));
    if (plan.intent === "advice") {
      const byCode = new Map(rows.map(row => [code(row), row]));
      const suggested = [...new Map(hits.map(hit => [hit.code, hit])).values()];
      const selected = new Set(suggested.map(hit => hit.code));
      const mandatory = new Map<string, string[]>();
      for (const hit of suggested) {
        const raw = byCode.get(hit.code)?.["Học phần điều kiện"] || "";
        const parsed = raw ? parseCondition(raw) : undefined;
        const options = parsed?.ok ? conditionAlternatives(parsed.expression) : undefined;
        mandatory.set(hit.code, options?.ok ? [...selected].filter(candidate => candidate !== hit.code &&
          conditionRequiresCourse(options.alternatives, candidate)) : []);
      }
      const ordered: typeof suggested = [];
      const pending = [...suggested];
      while (pending.length) {
        const ready = pending.findIndex(hit => (mandatory.get(hit.code) || []).every(required =>
          ordered.some(item => item.code === required)));
        if (ready < 0) break;
        ordered.push(pending.splice(ready, 1)[0]);
      }
      ordered.push(...pending);
      const lines = ordered.map((hit, index) => {
        const row = byCode.get(hit.code);
        return `${index + 1}. ${hit.code} — ${hit.name}: ${hit.field} ghi “${hit.excerpt.slice(0, 420)}”.` +
          (row?.["Học phần điều kiện"] ? ` Điều kiện CSV: ${row["Học phần điều kiện"]}; ${describeCondition(row["Học phần điều kiện"], true)}.` :
            " CSV không ghi học phần điều kiện.");
      });
      return { canonicalAnswer: ordered.length
        ? `Các học phần có nội dung liên quan để cân nhắc:\n${lines.join("\n")}\nThứ tự trên chỉ ưu tiên những quan hệ điều kiện bắt buộc có thể xác minh giữa các môn được gợi ý; các môn khác chưa có đủ căn cứ để xếp thứ tự học tối ưu. Kiến thức bạn tự nêu không tự chứng minh đã đạt môn điều kiện.\nNguồn: ${result.source} (${result.date}), đối chiếu điều kiện trong CSV ngày 26/10/2026.`
        : `Chưa có bằng chứng nội dung đủ liên quan trong nguồn để lập gợi ý môn học chắc chắn. Bạn mô tả mục tiêu cụ thể hơn nhé.\nNguồn: ${result.source} (${result.date}).`,
      evidence: { hits: ordered, mandatory: Object.fromEntries(mandatory), conditions: ordered.map(hit =>
        ({ code: hit.code, condition: byCode.get(hit.code)?.["Học phần điều kiện"] || "" })) },
      toolUsed: "course_discovery", intent: "course_search", compose: ordered.length > 0 };
    }
    return { canonicalAnswer: hits.length
      ? `Các học phần có đoạn nội dung liên quan để bạn xem xét:\n${hits.map(hit =>
        `${hit.code} — ${hit.name}: ${hit.field} ghi “${hit.excerpt.slice(0, 550)}”`).join("\n")}\nĐây là gợi ý theo nội dung trong nguồn, chưa phải lộ trình học hay xác nhận đủ điều kiện đăng ký.\nNguồn: ${result.source} (${result.date}).`
      : `Chưa tìm thấy đoạn nội dung đủ liên quan trong nguồn để gợi ý môn. Bạn mô tả chủ đề cụ thể hơn nhé.\nNguồn: ${result.source} (${result.date}).`,
    evidence: { hits }, toolUsed: "course_discovery", intent: "course_search", compose: hits.length > 0 };
  }
  if (plan.intent === "filter") {
    const scope = await scopeFor(plan, question, state);
    if (scope.kind === "clarify") return simple(scope.reply);
    if (plan.creditMode === "all" && new Set(plan.creditOptions).size > 1)
      return simple("Một học phần không thể đồng thời có hai số tín chỉ khác nhau trong cùng một bản ghi. Bạn muốn lọc theo một trong hai mức (HOẶC) hay so sánh hai nhóm riêng?");
    if (plan.limit === 0) return simple("Bạn yêu cầu danh sách 0 học phần nên mình không liệt kê môn nào. Nếu muốn xem kết quả, hãy cho mình số lượng lớn hơn 0.");
    const keyword = fold(plan.keyword || "");
    const candidates = rows.filter(row =>
      (scope.kind !== "selected" || scope.destinationCodes.has(code(row))) &&
      (!plan.codePrefix || code(row).startsWith(plan.codePrefix.toUpperCase())) &&
      (!plan.creditOptions.length || plan.creditOptions.includes(Number(row[fieldNames.credits].replace(",", ".")))) &&
      (plan.credits === null || Number(row["Số tín chỉ"].replace(",", ".")) === plan.credits) &&
      (plan.hasCondition === null || Boolean(row["Học phần điều kiện"]) === plan.hasCondition) &&
      (plan.withoutRelation === null || containsRelation(row["Học phần điều kiện"], plan.withoutRelation) === false) &&
      (!keyword || fold(`${row["Tên học phần"]} ${row["Tên tiếng anh"]} ${row["Nội dung"]} ${row["Mục tiêu"]}`).includes(keyword)));
    const unknownDuration = plan.hasPractice === null ? 0 : candidates.filter(row => !parseDurationNotation(row["Thời lượng"])).length;
    const practiceNotice = plan.hasPractice === null ? "" :
      ` Có ${unknownDuration} dòng phù hợp tiêu chí khác nhưng Thời lượng không theo dạng đã xác nhận; chúng được loại khỏi phép lọc thực hành.`;
    const relationNotice = plan.withoutRelation === null ? "" :
      " Các dòng có biểu thức điều kiện không phân tích được được loại khỏi phép lọc quan hệ.";
    const filterNotice = practiceNotice + relationNotice;
    const matches = plan.hasPractice === null ? candidates : candidates.filter(row => {
      const duration = parseDurationNotation(row["Thời lượng"]);
      return duration !== undefined && Boolean(duration.practice) === plan.hasPractice;
    });
    const distinct = [...new Map(matches.map(row => [code(row), row])).values()];
    if (plan.sortBy !== "none") distinct.sort((left, right) =>
      (Number(left[fieldNames.credits].replace(",", ".")) - Number(right[fieldNames.credits].replace(",", "."))) *
      (plan.sortBy === "credits_desc" ? -1 : 1) || code(left).localeCompare(code(right)));
    if (plan.aggregate === "count") return simple(`Trong ${scope.label}, có ${matches.length} dòng và ${distinct.length} mã học phần duy nhất phù hợp với bộ lọc.${filterNotice}\n${SOURCE}`,
      { totalRows: matches.length, distinctCodes: distinct.length, codePrefix: plan.codePrefix, credits: plan.creditOptions }, "csv_catalog", true);
    if (plan.aggregate === "max") {
      const creditValues = matches.map(row => Number(row[fieldNames.credits].replace(",", "."))).filter(Number.isFinite);
      const highest = creditValues.length ? Math.max(...creditValues) : NaN;
      const tied = Number.isFinite(highest) ? [...new Map(matches.filter(row =>
        Number(row[fieldNames.credits].replace(",", ".")) === highest).map(row => [code(row), row])).values()] : [];
      return simple(tied.length ? `Số tín chỉ cao nhất trong ${scope.label} là ${highest}. Các học phần cùng mức: ${tied.map(title).join("; ")}.${filterNotice}\n${SOURCE}`
        : `Chưa có kết quả phù hợp trong ${scope.label}.${filterNotice}\n${SOURCE}`,
      { highest, courses: tied.map(row => pickRow(row, ["credits"])) }, "csv_catalog", true);
    }
    const limit = Math.min(plan.limit || 20, 40);
    const shown = distinct.slice(0, limit);
    const criteria = [plan.credits !== null ? `${plan.credits} tín chỉ` : "", keyword ? `từ khóa “${plan.keyword}”` : "",
      plan.hasCondition === false ? "không ghi học phần điều kiện" : plan.hasCondition === true ? "có ghi học phần điều kiện" : "",
      plan.hasPractice === true ? "thời lượng có phần thực hành" : ""].filter(Boolean).join(", ");
    return { canonicalAnswer: `Trong ${scope.label}, tìm thấy ${matches.length} dòng, ${distinct.length} mã học phần duy nhất${criteria ? ` phù hợp với: ${criteria}` : ""}.\n` +
      (shown.length ? shown.map(row => `${title(row)}${row["Số tín chỉ"] ? ` — ${row["Số tín chỉ"]} tín chỉ` : ""}`).join("\n") : "Không có kết quả phù hợp.") +
      (distinct.length > shown.length ? `\nĐang hiển thị ${shown.length} mã đầu tiên.` : "") + `${filterNotice}\n${SOURCE}`,
      evidence: { totalRows: matches.length, distinctCodes: distinct.length, shown: shown.map(row => pickRow(row, ["credits", "duration", "conditions"])) },
      toolUsed: "csv_catalog", intent: "course_search", compose: true };
  }
  const subjects = findSubjects(plan, rows, state);
  if (subjects.issue) {
    if (plan.courseNames.some(name => !fold(question).includes(fold(name))))
      subjects.issue.canonicalAnswer = `Nếu cách gọi trong câu hỏi của bạn là ${plan.courseNames.join(", ")}, ` +
        `${subjects.issue.canonicalAnswer.charAt(0).toLocaleLowerCase("vi-VN")}${subjects.issue.canonicalAnswer.slice(1)}`;
    return subjects.issue;
  }
  const found = subjects.found;
  if (plan.intent === "sum") {
    if (found.length < 2) return simple("Bạn cho mình ít nhất hai mã hoặc tên học phần cần cộng tín chỉ nhé.");
    const values = found.map(row => Number(row["Số tín chỉ"].replace(",", ".")));
    if (values.some(value => !Number.isFinite(value))) return simple("Có học phần chưa ghi rõ số tín chỉ trong CSV, nên mình chưa thể cộng chính xác.");
    const subtotal = Number(values.reduce((total, value) => total + value, 0).toFixed(3));
    const details = found.map((row, index) => `${title(row)}: ${values[index]} tín chỉ`).join("; ");
    return { canonicalAnswer: `${details}. ${subjects.missing.length ? `Tổng của ${found.length} môn có dữ liệu là ${subtotal} tín chỉ; chưa tìm thấy ${subjects.missing.join(", ")}, nên chưa phải tổng đầy đủ.` : `Tổng cộng ${subtotal} tín chỉ.`}\n${SOURCE}`,
      evidence: { rows: found.map(row => pickRow(row, ["credits"])), missing: subjects.missing, subtotal },
      toolUsed: "csv_catalog", intent: "course_search", selectedCourses: found.map(code), compose: true };
  }
  if (plan.intent === "comparison" && plan.courseCodes.length === 1 &&
      (question.toUpperCase().match(new RegExp(`\\b${plan.courseCodes[0]}\\b`, "g")) || []).length > 1)
    return simple(`${plan.courseCodes[0]} và ${plan.courseCodes[0]} là cùng một mã học phần; không có khác biệt giữa hai lần nhắc mã này. Nếu bạn muốn so sánh hai phiên bản hoặc hai môn, hãy cho mình mã thứ hai.\n${SOURCE}`,
      { code: plan.courseCodes[0] }, "csv_catalog");
  if (plan.intent === "grading") return { ...grade(plan, found[0], state), selectedCourses: found.map(code) };
  if (plan.intent === "condition_scenario") return scenario(scenarioPlan, found, rows);
  if (plan.intent === "comparison" && found.length < 2 && !subjects.missing.length)
    return simple("Bạn cho mình ít nhất hai học phần để so sánh nhé.");
  if (plan.intent === "tree") return simple("Bạn cho mình biết mã môn và độ sâu cây cần vẽ; mình sẽ dùng công cụ cây điều kiện hiện có.");
  const selectedFields = plan.fields.length ? plan.fields : plan.intent === "comparison"
    ? ["credits", "duration", "conditions"] as PlanField[] : [];
  const content = formatRows(found, selectedFields, names);
  const insights = plan.intent === "comparison" ? comparisonInsights(found, selectedFields) : "";
  const inferredName = plan.courseNames.some(name => !fold(question).includes(fold(name)));
  const inferenceNotice = inferredName ? `Mình hiểu cách gọi trong câu hỏi có thể chỉ ${found.map(title).join(", ")}; nếu không đúng môn bạn định hỏi, hãy cho mình mã hoặc tên chính xác.\n` : "";
  const missingNotice = subjects.missing.length ? `\n\nChưa tìm thấy trong snapshot CSV: ${subjects.missing.join(", ")}; không tự suy ra thông tin của các mã này.` : "";
  return { canonicalAnswer: `${inferenceNotice}${insights ? `${insights}\n\n` : ""}${content}${missingNotice}\n\n${SOURCE}`, evidence: { rows: found.map(row => pickRow(row, selectedFields)), missing: subjects.missing, insights },
    toolUsed: "csv_catalog", intent: "course_search", selectedCourses: found.map(code), compose: true };
}
