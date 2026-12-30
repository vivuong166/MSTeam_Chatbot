import type { ConversationContext } from "../repositories/conversationContextRepository";
import type { ChatMessage } from "../domain/chat";

export const planIntents = ["lookup", "reverse", "both", "absence", "comparison", "sum", "filter", "condition_expression",
  "condition_scenario", "grading", "program", "discovery", "advice", "tree", "concept", "availability",
  "source", "unsupported", "clarify", "outside"] as const;
export type PlanIntent = typeof planIntents[number];
export const planFields = ["code", "name", "credits", "tuition_credits", "duration", "practice",
  "faculty", "conditions", "english_name", "objectives", "content", "weight", "assessment",
  "instructor", "schedule"] as const;
export type PlanField = typeof planFields[number];

export type QueryPlan = {
  intent: PlanIntent;
  courseCodes: string[];
  courseNames: string[];
  fields: PlanField[];
  keyword: string | null;
  credits: number | null;
  creditOptions: number[];
  creditMode: "exact" | "any" | "all";
  codePrefix: string | null;
  sortBy: "none" | "credits_asc" | "credits_desc";
  aggregate: "list" | "count" | "max";
  hasPractice: boolean | null;
  hasCondition: boolean | null;
  withoutRelation: "prior" | "prerequisite" | "concurrent" | null;
  limit: number | null;
  expression: string | null;
  studiedCodes: string[];
  passedCodes: string[];
  studiedNames: string[];
  passedNames: string[];
  processScore: number | null;
  finalScore: number | null;
  targetScore: number | null;
  targetGrade: string | null;
  targetGrades: string[];
  style: "normal" | "brief" | "table";
  language: "vi" | "en";
  scope: "all" | "selected" | "named" | "unspecified";
  programName: string | null;
  moduleName: string | null;
  clarification: string | null;
  conceptTopic: "conditions" | "credits_duration" | "duration_notation" | "program_requirement" | "other" | null;
  unknownField: "difficulty" | "pass_rate" | "enrollment" | "timetable" | "instructor" |
    "exam" | "tuition_money" | "grade_statistics" | "future_credits" | "official_eligibility" | "other" | null;
};

const nullable = (type: "string" | "number" | "boolean") => ({ anyOf: [{ type }, { type: "null" }] });
export const queryPlanSchema = {
  type: "object",
  properties: {
    intent: { type: "string", enum: [...planIntents] },
    courseCodes: { type: "array", items: { type: "string" } },
    courseNames: { type: "array", items: { type: "string" } },
    fields: { type: "array", items: { type: "string", enum: [...planFields] } },
    keyword: nullable("string"), credits: nullable("number"),
    creditOptions: { type: "array", items: { type: "number" } },
    creditMode: { type: "string", enum: ["exact", "any", "all"] },
    codePrefix: nullable("string"),
    sortBy: { type: "string", enum: ["none", "credits_asc", "credits_desc"] },
    aggregate: { type: "string", enum: ["list", "count", "max"] },
    hasPractice: nullable("boolean"), hasCondition: nullable("boolean"), limit: nullable("number"),
    withoutRelation: { anyOf: [{ type: "string", enum: ["prior", "prerequisite", "concurrent"] }, { type: "null" }] },
    expression: nullable("string"),
    studiedCodes: { type: "array", items: { type: "string" } },
    passedCodes: { type: "array", items: { type: "string" } },
    studiedNames: { type: "array", items: { type: "string" } },
    passedNames: { type: "array", items: { type: "string" } },
    processScore: nullable("number"), finalScore: nullable("number"), targetScore: nullable("number"),
    targetGrade: nullable("string"),
    targetGrades: { type: "array", items: { type: "string" } },
    style: { type: "string", enum: ["normal", "brief", "table"] },
    language: { type: "string", enum: ["vi", "en"] },
    scope: { type: "string", enum: ["all", "selected", "named", "unspecified"] },
    programName: nullable("string"), moduleName: nullable("string"), clarification: nullable("string"),
    conceptTopic: { anyOf: [{ type: "string", enum: ["conditions", "credits_duration", "duration_notation",
      "program_requirement", "other"] }, { type: "null" }] },
    unknownField: { anyOf: [{ type: "string", enum: ["difficulty", "pass_rate", "enrollment", "timetable",
      "instructor", "exam", "tuition_money", "grade_statistics", "future_credits", "official_eligibility", "other"] }, { type: "null" }] }
  },
  required: ["intent", "courseCodes", "courseNames", "fields", "keyword", "credits", "creditOptions",
    "creditMode", "codePrefix", "sortBy", "aggregate", "hasPractice",
    "hasCondition", "withoutRelation", "limit", "expression", "studiedCodes", "passedCodes", "studiedNames", "passedNames", "processScore",
    "finalScore", "targetScore", "targetGrade", "targetGrades", "style", "language", "scope", "programName", "moduleName", "clarification", "conceptTopic", "unknownField"],
  additionalProperties: false
} as const;

const codePattern = /^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/;
const fold = (text: string) => text.toLocaleLowerCase("vi-VN").normalize("NFD")
  .replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
const uniqueStrings = (value: unknown, max: number): value is string[] => Array.isArray(value) && value.length <= max &&
  value.every(item => typeof item === "string" && item.length > 0 && item.length <= 200) &&
  new Set(value.map(fold)).size === value.length;
const optionalNumber = (value: unknown, min: number, max: number): value is number | null =>
  value === null || typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const literal = (value: string, allowed: string) => fold(allowed).includes(fold(value));

/** Validate the model's proposal against the actual question and bounded conversation state. */
export function parseQueryPlan(text: string, question: string, state: ConversationContext,
  recent: ChatMessage[]): QueryPlan | undefined {
  let item: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    item = parsed as Record<string, unknown>;
  } catch { return undefined; }
  if (!planIntents.includes(item.intent as PlanIntent) || !uniqueStrings(item.courseCodes, 8) ||
      !uniqueStrings(item.courseNames, 5) || !Array.isArray(item.fields) || item.fields.length > planFields.length ||
      item.fields.some(field => !planFields.includes(field as PlanField)) ||
      new Set(item.fields).size !== item.fields.length ||
      !uniqueStrings(item.studiedCodes, 8) || !uniqueStrings(item.passedCodes, 8) ||
      !uniqueStrings(item.studiedNames, 8) || !uniqueStrings(item.passedNames, 8) ||
      !optionalNumber(item.credits, 0, 50) || !optionalNumber(item.limit, 0, 100) ||
      !Array.isArray(item.creditOptions) || item.creditOptions.length > 4 ||
      item.creditOptions.some(value => typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 50) ||
      !["exact", "any", "all"].includes(item.creditMode as string) ||
      !["none", "credits_asc", "credits_desc"].includes(item.sortBy as string) ||
      !["list", "count", "max"].includes(item.aggregate as string) ||
      !optionalNumber(item.processScore, -1000, 1000) || !optionalNumber(item.finalScore, -1000, 1000) ||
      !optionalNumber(item.targetScore, -1000, 1000) ||
      !uniqueStrings(item.targetGrades, 4) ||
      ![null, true, false].includes(item.hasPractice as null | boolean) ||
      ![null, true, false].includes(item.hasCondition as null | boolean) ||
      !(item.withoutRelation === null || ["prior", "prerequisite", "concurrent"].includes(item.withoutRelation as string)) ||
      !["normal", "brief", "table"].includes(item.style as string) ||
      !["vi", "en"].includes(item.language as string) ||
      !(item.unknownField === null || ["difficulty", "pass_rate", "enrollment", "timetable", "instructor",
        "exam", "tuition_money", "grade_statistics", "future_credits", "official_eligibility", "other"].includes(item.unknownField as string)) ||
      !(item.conceptTopic === null || ["conditions", "credits_duration", "duration_notation", "program_requirement", "other"].includes(item.conceptTopic as string)) ||
      !["all", "selected", "named", "unspecified"].includes(item.scope as string)) return undefined;
  for (const key of ["keyword", "expression", "programName", "moduleName", "clarification"] as const) {
    if (item[key] !== null && (typeof item[key] !== "string" || (item[key] as string).length > 500)) return undefined;
  }
  if (item.codePrefix !== null && (typeof item.codePrefix !== "string" ||
      !/^[A-Za-z0-9]{1,12}$/.test(item.codePrefix) || !literal(item.codePrefix, question))) return undefined;
  if (item.targetGrade !== null && (typeof item.targetGrade !== "string" ||
      !/^(?:A\+?|B\+?|C\+?|D\+?|F)$/.test(item.targetGrade) ||
      !new RegExp(`\\b${item.targetGrade.replace("+", "\\+")}(?![A-Za-z+])`, "i").test(question))) return undefined;
  if ((item.targetGrades as string[]).some(grade => !/^(?:A\+?|B\+?|C\+?|D\+?|F)$/.test(grade) ||
      !new RegExp(`\\b${grade.replace("+", "\\+")}(?![A-Za-z+])`, "i").test(
        [question, ...recent.filter(turn => turn.role === "user").map(turn => turn.content)].join(" ")) &&
      !state.gradeTargets?.includes(grade))) return undefined;
  const contextText = [question, ...recent.map(turn => turn.content)].join("\n");
  item.courseCodes = (item.courseCodes as string[]).map(code => code.toUpperCase());
  item.studiedCodes = (item.studiedCodes as string[]).map(code => code.toUpperCase());
  item.passedCodes = (item.passedCodes as string[]).map(code => code.toUpperCase());
  if (item.withoutRelation && item.hasCondition === false) item.hasCondition = null;
  const allowedCodes = new Set([...state.courses, ...(state.courseHistory || []),
    ...(state.recommendations || []), ...Object.keys(state.grades || {}),
    ...(state.pending?.kind === "course" ? state.pending.candidates : []),
    ...(contextText.match(/\b\d*[A-Za-z]{2,10}\d{3,6}[A-Za-z]?\b/g) || []).map(code => code.toUpperCase())]);
  const allCodes = [...(item.courseCodes as string[]), ...(item.studiedCodes as string[]), ...(item.passedCodes as string[])];
  if (allCodes.some(code => !codePattern.test(code) || !allowedCodes.has(code))) return undefined;
  const explicitCodes = [...new Set((question.match(/\b\d*[A-Za-z]{2,10}\d{3,6}[A-Za-z]?\b/g) || [])
    .map(code => code.toUpperCase()))];
  if (["lookup", "reverse", "both", "absence", "comparison", "sum", "grading", "program", "tree", "source",
    "condition_scenario"].includes(item.intent as string) && explicitCodes.some(code =>
      !allCodes.includes(code) && !(typeof item.expression === "string" && item.expression.toUpperCase().includes(code)))) return undefined;
  if ((item.courseNames as string[]).some(name => !literal(name, contextText) &&
      (state.courses.length > 0 || recent.length > 0 || item.intent !== "lookup")) ||
      (item.studiedNames as string[]).some(name => !literal(name, contextText)) ||
      (item.passedNames as string[]).some(name => !literal(name, contextText)) ||
      (item.keyword && !["discovery", "advice"].includes(item.intent as string) && !literal(item.keyword as string, contextText)) ||
      (item.expression && !literal(item.expression as string, contextText)) ||
      (item.programName && !literal(item.programName as string, contextText)) ||
      (item.moduleName && !literal(item.moduleName as string, contextText))) return undefined;
  const numberLiteral = (value: unknown) => value === null || new RegExp(`(^|[^\\d])${String(value).replace(".", "[.,]")}(?=$|[^\\d])`).test(contextText);
  if (!numberLiteral(item.credits) || !(item.creditOptions as number[]).every(numberLiteral) ||
      !([item.processScore, item.finalScore, item.targetScore] as unknown[]).every((value, index) => {
        const key = ["processScore", "finalScore", "targetScore"][index] as "processScore" | "finalScore" | "targetScore";
        return numberLiteral(value) || value !== null && (value === state.grade?.[key] ||
          Object.values(state.grades || {}).some(grade => grade[key] === value));
      })) return undefined;
  return item as QueryPlan;
}

/** A current explicit course title takes precedence over a different course remembered earlier. */
export function planRespectsCourseNames(plan: QueryPlan, question: string,
  rows: ReadonlyArray<Record<string, string>>): boolean {
  if (!["lookup", "comparison", "sum", "grading", "condition_scenario", "program", "source"].includes(plan.intent)) return true;
  const words = (text: string) => ` ${fold(text).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()} `;
  const haystack = words(question);
  const mentioned = rows.filter(row => {
    const name = row["Tên học phần"] || "";
    return fold(name).length >= 4 && haystack.includes(words(name));
  }).sort((a, b) => b["Tên học phần"].length - a["Tên học phần"].length);
  const selected: typeof mentioned = [];
  for (const row of mentioned) {
    if (!selected.some(existing => fold(existing["Tên học phần"]).includes(fold(row["Tên học phần"])))) selected.push(row);
  }
  return selected.every(row => {
    const name = fold(row["Tên học phần"]);
    const literalName = plan.courseNames.some(candidate => fold(candidate) === name);
    const sameNameCodes = new Set(rows.filter(candidate => fold(candidate["Tên học phần"]) === name)
      .map(candidate => candidate["Mã học phần"].toUpperCase()));
    if (sameNameCodes.size > 1 && ![...sameNameCodes].some(code => question.toUpperCase().includes(code)))
      return literalName;
    return literalName || plan.courseCodes.includes(row["Mã học phần"].toUpperCase());
  });
}
