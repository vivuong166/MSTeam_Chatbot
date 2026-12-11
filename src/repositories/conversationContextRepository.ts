import type { Pool } from "pg";
import { pool } from "../db/pool";
import { AppError } from "../utils/appError";

export type ProgramSelection = { name: string; file: string; version: string | null; moduleName?: string };
export type PendingConversation =
  | { kind: "course"; question: string; candidates: string[] }
  | { kind: "scope"; question: string; codes: string[] }
  | { kind: "program"; resume?: { question: string; codes: string[] } }
  | { kind: "module"; resume?: { question: string; codes: string[] } };
export type ConversationContext = { courses: string[]; pending?: PendingConversation; program?: ProgramSelection };

export interface ConversationContextStore {
  get(conversationId: string): Promise<ConversationContext | undefined>;
  save(conversationId: string, state: ConversationContext): Promise<void>;
}

const courseCode = /^\d*[A-Z]{2,10}\d{3,6}[A-Z]?$/;
const validCodes = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 8 &&
  value.every(code => typeof code === "string" && courseCode.test(code)) && new Set(value).size === value.length;
const bounded = (value: unknown, limit: number): value is string => typeof value === "string" && value.length > 0 && value.length <= limit;

/** Reject corrupt state rather than using it as a different student's context. */
export function validateConversationContext(value: unknown): ConversationContext {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid conversation context");
  const state = value as Record<string, unknown>;
  if (!validCodes(state.courses)) throw new Error("Invalid conversation courses");
  const result: ConversationContext = { courses: [...state.courses] };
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
    else if (p.kind === "scope" && bounded(p.question, 1000) && validCodes(p.codes) && p.codes.length === 1)
      result.pending = { kind: "scope", question: p.question, codes: [...p.codes] };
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
