import type { Pool } from "pg";
import { pool } from "../db/pool";
import { AppError } from "../utils/appError";

export type ProgramSelection = { name: string; file: string; version: string | null; moduleName?: string };
export type PendingConversation =
  | { kind: "course"; question: string; candidates: string[] }
  | { kind: "scenario"; candidates: string[]; studied: string[] }
  | { kind: "direction"; code: string }
  | { kind: "scope"; question: string; codes: string[]; includeForward?: boolean; absence?: boolean }
  | { kind: "program"; resume?: { question: string; codes: string[] } }
  | { kind: "module"; resume?: { question: string; codes: string[] } };
export type GradeFacts = { course: string; processScore?: number; finalScore?: number; targetScore?: number };
export type ConversationContext = { courses: string[]; conditionTargets?: string[]; pending?: PendingConversation;
  program?: ProgramSelection; grade?: GradeFacts; grades?: Record<string, GradeFacts>;
  courseHistory?: string[]; recommendations?: string[]; gradeTargets?: string[] };

export interface ConversationContextStore {
  get(conversationId: string): Promise<ConversationContext | undefined>;
  save(conversationId: string, state: ConversationContext): Promise<void>;
}

const courseCode = /^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/;
const validCodes = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 8 &&
  value.every(code => typeof code === "string" && courseCode.test(code)) && new Set(value).size === value.length;
const validScenarioCandidates = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 10 &&
  value.every(code => typeof code === "string" && courseCode.test(code)) && new Set(value).size === value.length;
const bounded = (value: unknown, limit: number): value is string => typeof value === "string" && value.length > 0 && value.length <= limit;

/** Reject corrupt state rather than using it as a different student's context. */
export function validateConversationContext(value: unknown): ConversationContext {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid conversation context");
  const state = value as Record<string, unknown>;
  if (!validCodes(state.courses)) throw new Error("Invalid conversation courses");
  const result: ConversationContext = { courses: [...state.courses] };
  if (state.courseHistory !== undefined) {
    if (!validCodes(state.courseHistory)) throw new Error("Invalid course history");
    result.courseHistory = [...state.courseHistory];
  }
  if (state.recommendations !== undefined) {
    if (!validCodes(state.recommendations)) throw new Error("Invalid recommendations");
    result.recommendations = [...state.recommendations];
  }
  if (state.gradeTargets !== undefined) {
    if (!Array.isArray(state.gradeTargets) || state.gradeTargets.length > 4 ||
        state.gradeTargets.some(value => typeof value !== "string" || !/^(?:A\+?|B\+?|C\+?|D\+?|F)$/.test(value)) ||
        new Set(state.gradeTargets).size !== state.gradeTargets.length) throw new Error("Invalid grade targets");
    result.gradeTargets = [...state.gradeTargets];
  }
  if (state.grade !== undefined) {
    if (!state.grade || typeof state.grade !== "object" || Array.isArray(state.grade)) throw new Error("Invalid grade context");
    const grade = state.grade as Record<string, unknown>;
    if (typeof grade.course !== "string" || !courseCode.test(grade.course) ||
        ["processScore", "finalScore", "targetScore"].some(key => grade[key] !== undefined &&
          (typeof grade[key] !== "number" || !Number.isFinite(grade[key]) || (grade[key] as number) < 0 || (grade[key] as number) > 10)))
      throw new Error("Invalid grade context");
    result.grade = { course: grade.course,
      ...(grade.processScore !== undefined ? { processScore: grade.processScore as number } : {}),
      ...(grade.finalScore !== undefined ? { finalScore: grade.finalScore as number } : {}),
      ...(grade.targetScore !== undefined ? { targetScore: grade.targetScore as number } : {}) };
  }
  if (state.grades !== undefined) {
    if (!state.grades || typeof state.grades !== "object" || Array.isArray(state.grades) ||
        Object.keys(state.grades).length > 8) throw new Error("Invalid grade history");
    result.grades = {};
    for (const [key, value] of Object.entries(state.grades as Record<string, unknown>)) {
      const checked = validateConversationContext({ courses: [], grade: value }).grade;
      if (!courseCode.test(key) || checked?.course !== key) throw new Error("Invalid grade history");
      result.grades[key] = checked;
    }
  }
  if (state.conditionTargets !== undefined) {
    if (!Array.isArray(state.conditionTargets) || state.conditionTargets.length > 10 ||
        !state.conditionTargets.every(code => typeof code === "string" && courseCode.test(code)) ||
        new Set(state.conditionTargets).size !== state.conditionTargets.length) throw new Error("Invalid condition targets");
    result.conditionTargets = [...state.conditionTargets] as string[];
  }
  if (state.program !== undefined) {
    if (!state.program || typeof state.program !== "object" || Array.isArray(state.program)) throw new Error("Invalid program selection");
    const p = state.program as Record<string, unknown>;
    if (!bounded(p.name, 300) || !bounded(p.file, 300) || !(p.version === null || bounded(p.version, 32)) ||
        (p.moduleName !== undefined && !bounded(p.moduleName, 500))) throw new Error("Invalid program selection");
    result.program = { name: p.name, file: p.file, version: p.version as string | null,
      ...(p.moduleName ? { moduleName: p.moduleName as string } : {}) };
  }
  if (state.pending !== undefined) {
    if (!state.pending || typeof state.pending !== "object" || Array.isArray(state.pending)) throw new Error("Invalid pending question");
    const p = state.pending as Record<string, unknown>;
    if (p.kind === "program" || p.kind === "module") {
      if (p.resume === undefined) result.pending = { kind: p.kind };
      else {
        if (!p.resume || typeof p.resume !== "object" || Array.isArray(p.resume)) throw new Error("Invalid pending program question");
        const resume = p.resume as Record<string, unknown>;
        if (!bounded(resume.question, 1000) || !validCodes(resume.codes)) throw new Error("Invalid pending program question");
        result.pending = { kind: p.kind, resume: { question: resume.question, codes: [...resume.codes] } };
      }
    }
    else if (p.kind === "course" && bounded(p.question, 1000) && validCodes(p.candidates))
      result.pending = { kind: "course", question: p.question, candidates: [...p.candidates] };
    else if (p.kind === "scenario" && validScenarioCandidates(p.candidates) && p.candidates.length > 1 && validCodes(p.studied) && p.studied.length > 0)
      result.pending = { kind: "scenario", candidates: [...p.candidates], studied: [...p.studied] };
    else if (p.kind === "direction" && typeof p.code === "string" && courseCode.test(p.code))
      result.pending = { kind: "direction", code: p.code };
    else if (p.kind === "scope" && bounded(p.question, 1000) && validCodes(p.codes) && p.codes.length === 1 &&
        (p.includeForward === undefined || typeof p.includeForward === "boolean") &&
        (p.absence === undefined || typeof p.absence === "boolean") && !(p.includeForward && p.absence))
      result.pending = { kind: "scope", question: p.question, codes: [...p.codes], ...(p.includeForward ? { includeForward: true } : {}), ...(p.absence ? { absence: true } : {}) };
    else throw new Error("Invalid pending question");
  }
  return result;
}

export class ConversationContextRepository implements ConversationContextStore {
  constructor(private readonly db: Pick<Pool, "query"> = pool) {}

  async get(conversationId: string): Promise<ConversationContext | undefined> {
    try {
      const { rows } = await this.db.query<{ state: unknown }>(
        "SELECT state FROM conversation_contexts WHERE conversation_id = $1", [conversationId]);
      return rows[0] ? validateConversationContext(rows[0].state) : undefined;
    } catch {
      throw new AppError(503, "CONTEXT_UNAVAILABLE", "Ngữ cảnh hội thoại chưa sẵn sàng. Bạn vui lòng thử lại sau.");
    }
  }

  async save(conversationId: string, state: ConversationContext): Promise<void> {
    try {
      const validated = validateConversationContext(state);
      await this.db.query(`INSERT INTO conversation_contexts (conversation_id, state) VALUES ($1, $2::jsonb)
        ON CONFLICT (conversation_id) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
      [conversationId, JSON.stringify(validated)]);
    } catch {
      throw new AppError(503, "CONTEXT_UNAVAILABLE", "Ngữ cảnh hội thoại chưa sẵn sàng. Bạn vui lòng thử lại sau.");
    }
  }
}

export const conversationContextRepository = new ConversationContextRepository();
