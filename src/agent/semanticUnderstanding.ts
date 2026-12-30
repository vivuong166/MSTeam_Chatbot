import { normalizeProgramText } from "../services/programCatalog";
import { moduleQuery, programQuery } from "../services/programReply";
import { parseCatalogQuestion } from "../services/csvCatalog";
import { intentRouter } from "./intentRouter";

const intents = ["lookup", "reverse", "comparison", "tree", "program", "discovery", "clarify", "outside"] as const;
const fields = ["academic_credits", "tuition_credits", "conditions", "duration", "faculty", "english_name", "objectives", "content"] as const;
const scopes = ["unspecified", "all", "selected", "named"] as const;

export type SemanticIntent = typeof intents[number];
type SemanticField = typeof fields[number];
type SemanticScope = typeof scopes[number];

export type SemanticInterpretation = {
  intent: SemanticIntent;
  fields: SemanticField[];
  courseName: string | null;
  refersToCurrentCourse: boolean;
  scope: SemanticScope;
  programName: string | null;
  moduleName: string | null;
};

/** Gemini's schema constrains the shape; application validation remains authoritative. */
export const understandingSchema = {
  type: "object",
  properties: {
    intent: { type: "string", enum: [...intents] },
    fields: { type: "array", items: { type: "string", enum: [...fields] } },
    courseName: { anyOf: [{ type: "string" }, { type: "null" }] },
    refersToCurrentCourse: { type: "boolean" },
    scope: { type: "string", enum: [...scopes] },
    programName: { anyOf: [{ type: "string" }, { type: "null" }] },
    moduleName: { anyOf: [{ type: "string" }, { type: "null" }] }
  },
  required: ["intent", "fields", "courseName", "refersToCurrentCourse", "scope", "programName", "moduleName"],
  additionalProperties: false
} as const;

const fieldText: Record<SemanticField, string> = {
  academic_credits: "số tín chỉ học tập", tuition_credits: "tín chỉ học phí",
  conditions: "học phần điều kiện", duration: "thời lượng", faculty: "viện quản lý",
  english_name: "tên tiếng Anh", objectives: "mục tiêu", content: "nội dung"
};

function isLiteralInQuestion(value: unknown, question: string): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || value.length > 200) return false;
  const needle = normalizeProgramText(value);
  const haystack = normalizeProgramText(question);
  return needle.length >= 2 && (` ${haystack} `).includes(` ${needle} `);
}

/** A model may propose names only when the user actually wrote them. */
export function parseSemanticInterpretation(text: string, question: string): SemanticInterpretation | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const item = value as Record<string, unknown>;
    if (typeof item.intent !== "string" || !intents.includes(item.intent as SemanticIntent) ||
        !Array.isArray(item.fields) || item.fields.length > fields.length ||
        item.fields.some(field => typeof field !== "string" || !fields.includes(field as SemanticField)) ||
        new Set(item.fields).size !== item.fields.length ||
        typeof item.refersToCurrentCourse !== "boolean" ||
        typeof item.scope !== "string" || !scopes.includes(item.scope as SemanticScope) ||
        !isLiteralInQuestion(item.courseName, question) || !isLiteralInQuestion(item.programName, question) ||
        !isLiteralInQuestion(item.moduleName, question)) return undefined;
    return { intent: item.intent as SemanticIntent, fields: item.fields as SemanticField[],
      courseName: item.courseName, refersToCurrentCourse: item.refersToCurrentCourse,
      scope: item.scope as SemanticScope, programName: item.programName, moduleName: item.moduleName };
  } catch { return undefined; }
}

export type SemanticQuestion = { question: string; scopeQuestion: string } |
  { clarification: "question" | "scope" | "discovery_scope" } | { outside: true };

/** Join a space inside a code only if the resulting CSV code is unique and not ambiguous. */
export function normalizeSpacedCourseCodes(text: string, codes: string[]): string {
  const counts = new Map<string, number>();
  for (const code of codes) counts.set(code.toUpperCase(), (counts.get(code.toUpperCase()) || 0) + 1);
  return text.replace(/\b(\d*[a-z]{2,10})[\s-]+(\d{3,6}[a-z]?)\b/gi, (original, prefix: string, number: string) => {
    const joined = (prefix + number).toUpperCase();
    return counts.get(joined) === 1 && !counts.has(`${joined}?`) ? joined : original;
  });
}

/** Build a bounded query from a validated plan and literal user-supplied entities. */
export function semanticQuestion(plan: SemanticInterpretation, original: string): SemanticQuestion | undefined {
  const initial = intentRouter.route(original);
  // Do not reverse the direction of a question already recognized as a graph or tree request.
  if (initial.kind === "reverse" && plan.intent !== "reverse" ||
      (initial.intent === "course_dependency_tree" || initial.intent === "course_group_tree") && plan.intent !== "tree") return undefined;
  if (plan.intent === "clarify") return { clarification: "question" };
  if (plan.intent === "outside") return { outside: true };
  const codes = initial.courseCodes;
  if (codes.length > 8 || (codes.length > 1 && !["comparison", "tree"].includes(plan.intent))) return undefined;
  const target = codes.length ? codes.join(" và ") : plan.courseName || (plan.refersToCurrentCourse ? "môn này" : "");
  if (!target && plan.intent !== "discovery" && plan.intent !== "program") return { clarification: "question" };
  const normalized = normalizeProgramText(original);

  // Model suggestions cannot invent a program or a scope that the user did not mention.
  const hasScopeWords = /\b(?:chuong trinh|nganh|module|mo dun|khoi kien thuc)\b/.test(normalized);
  const hasNamedScope = plan.scope === "named" && Boolean(plan.programName || plan.moduleName);
  const program = hasScopeWords || hasNamedScope ? plan.programName || programQuery(original) : undefined;
  const module = hasScopeWords || hasNamedScope ? plan.moduleName || moduleQuery(original) : undefined;
  const selected = hasScopeWords && plan.scope === "selected" &&
    /\b(?:cua em|cua toi|cua minh|da chon|nganh minh|nganh em|nganh toi)\b/.test(normalized);
  const all = /\b(?:toan bo|tat ca|khong loc)\b/.test(normalized) && plan.scope === "all";
  let suffix = "";
  if (program) suffix = ` trong chương trình ${program}${module ? ` module ${module}` : ""}`;
  else if (module) suffix = ` trong module ${module}`;
  else if (selected) suffix = /\b(?:module|mo dun|khoi kien thuc)\b/.test(normalized)
    ? " trong module của em" : " trong chương trình của em";
  else if (all) suffix = " trong toàn bộ CSV";
  else if (hasScopeWords || plan.scope === "named") return { clarification: "scope" };

  const scopeQuestion = suffix ? `${target}${suffix}` : original;
  const depth = normalized.match(/\b(\d+)\s+tang\b/)?.[0] ||
    (/\b(?:gian tiep|nhieu tang)\b/.test(normalized) ? "nhiều tầng" : "");
  const relation = /\btien quyet\b/.test(normalized) ? "tiên quyết" : /\bsong hanh\b/.test(normalized)
    ? "song hành" : /\bhoc truoc\b/.test(normalized) ? "học trước" : "điều kiện";
  if (plan.intent === "reverse") return { question: `${target} là ${relation} của môn nào ${depth}${suffix}`.trim(), scopeQuestion };
  if (plan.intent === "tree") return { question: `Vẽ cây ${/\b(?:toolhub|cay cu)\b/.test(normalized) ? "ToolHub " : ""}${target} ${depth}${suffix}`.trim(), scopeQuestion };
  if (plan.intent === "discovery") return suffix ? { clarification: "discovery_scope" }
    : { question: `/rag ${original}`, scopeQuestion: original };
  // Explicitly recognized field names take precedence over a model's conflicting guess.
  const explicitFields = parseCatalogQuestion(original).fields;
  const requestedFields = (explicitFields.length ? explicitFields : plan.fields.map(field => fieldText[field])).join(" và ");
  if (plan.intent === "program" || suffix && (program || module)) {
    if (!suffix) return undefined;
    return { question: `${target} ${requestedFields}${suffix}`.trim(), scopeQuestion };
  }
  if (plan.intent === "comparison" && codes.length < 2) return undefined;
  return { question: `${plan.intent === "comparison" ? "So sánh " : ""}${target} ${requestedFields}${suffix}`.trim(), scopeQuestion };
}
