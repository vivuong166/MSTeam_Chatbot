import { randomUUID } from "crypto";
import type { Pool } from "pg";
import type {
  AgentIntent,
  AgentReply,
  AgentTool,
  InteractionOutcome
} from "../domain/agent";
import type { AiReplySource } from "../domain/aiReply";
import { pool } from "../db/pool";
import { env } from "../config/env";

export type InteractionStatus = "processing" | "failed" | InteractionOutcome;

export type StartInteractionInput = {
  requestId: string;
  conversationId: string;
  source: AiReplySource;
  sourceMessageId?: string;
  deduplicationKey: string;
  userMessage: string;
};

export type StoredInteraction = {
  id: string;
  requestId: string;
  status: InteractionStatus;
  reply: string | null;
  intent: AgentIntent | null;
  toolUsed: AgentTool | null;
  courseLinks?: string[];
};

export type InteractionStart =
  | { kind: "started"; interactionId: string }
  | { kind: "duplicate"; interaction: StoredInteraction };

type InteractionRow = {
  id: string;
  requestId: string;
  status: InteractionStatus;
  reply: string | null;
  intent: AgentIntent | null;
  toolUsed: AgentTool | null;
  courseLinks: unknown;
};

function readCourseLinks(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    return undefined;
  }

  return value;
}

function toStoredInteraction(row: InteractionRow): StoredInteraction {
  const courseLinks = readCourseLinks(row.courseLinks);
  return {
    id: row.id,
    requestId: row.requestId,
    status: row.status,
    reply: row.reply,
    intent: row.intent,
    toolUsed: row.toolUsed,
    ...(courseLinks ? { courseLinks } : {})
  };
}

function asJson(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function nonNegativeInteger(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

export class InteractionRepository {
  constructor(private readonly db: Pick<Pool, "query"> = pool) {}

  async lastCsvCourse(conversationId: string): Promise<string | undefined> {
    const { rows } = await this.db.query<{ code: string | null }>(
      `SELECT CASE WHEN status = 'success' AND tool_name = 'csv_catalog'
                   THEN tool_response_summary->>'courseCode' END AS code
       FROM chat_interactions
       WHERE conversation_id = $1 AND status <> 'processing'
       ORDER BY created_at DESC LIMIT 1`, [conversationId]);
    return rows[0]?.code || undefined;
  }

  async start(input: StartInteractionInput): Promise<InteractionStart> {
    const created = await this.db.query<{ id: string }>(
      `INSERT INTO chat_interactions (
         id, request_id, conversation_id, source, source_message_id,
         deduplication_key, user_message, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'processing')
       ON CONFLICT (deduplication_key) DO NOTHING
       RETURNING id`,
      [
        randomUUID(),
        input.requestId,
        input.conversationId,
        input.source,
        input.sourceMessageId || null,
        input.deduplicationKey,
        input.userMessage
      ]
    );

    if (created.rows[0]) {
      return { kind: "started", interactionId: created.rows[0].id };
    }

    const existing = await this.db.query<InteractionRow>(
      `SELECT
         id,
         request_id AS "requestId",
         status,
         assistant_answer AS reply,
         intent,
         tool_name AS "toolUsed",
         course_links AS "courseLinks"
       FROM chat_interactions
       WHERE deduplication_key = $1`,
      [input.deduplicationKey]
    );

    if (!existing.rows[0]) {
      throw new Error("Không thể đọc interaction trùng lặp vừa được tạo");
    }

    return { kind: "duplicate", interaction: toStoredInteraction(existing.rows[0]) };
  }

  async complete(interactionId: string, agentReply: AgentReply, latencyMs: number): Promise<void> {
    const audit = agentReply.audit;
    await this.db.query(
      `UPDATE chat_interactions
       SET assistant_answer = $2,
           intent = $3,
           tool_name = $4,
           course_links = $5::jsonb,
           latency_ms = $6,
           final_prompt = $7::jsonb,
           tool_request = $8::jsonb,
           tool_response_summary = $9::jsonb,
           model_name = $10,
           prompt_tokens = $11,
           completion_tokens = $12,
           total_tokens = $13,
           status = $14
       WHERE id = $1`,
      [
        interactionId,
        agentReply.reply,
        agentReply.intent,
        agentReply.toolUsed,
        JSON.stringify(agentReply.courseLinks || []),
        latencyMs,
        asJson(audit?.finalPrompt),
        asJson(audit?.toolRequest),
        asJson(audit?.toolResponseSummary),
        audit?.modelName || null,
        nonNegativeInteger(audit?.promptTokens),
        nonNegativeInteger(audit?.completionTokens),
        nonNegativeInteger(audit?.totalTokens),
        audit?.status || "success"
      ]
    );
  }

  async getDailyTotalTokens(conversationId: string): Promise<number> {
    const result = await this.db.query<{ totalTokens: string | number }>(
      `SELECT COALESCE(SUM(total_tokens), 0) AS "totalTokens"
       FROM chat_interactions
       WHERE conversation_id = $1
         AND created_at >= (date_trunc('day', NOW() AT TIME ZONE $2) AT TIME ZONE $2)
         AND status IN ('success', 'tool_error', 'model_error', 'rate_limited')`,
      [conversationId, env.agent.timezone]
    );

    const value = Number(result.rows[0]?.totalTokens || 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  async getGlobalDailyTotalTokens(): Promise<number> {
    const result = await this.db.query<{ totalTokens: string | number }>(
      `SELECT COALESCE(SUM(total_tokens), 0) AS "totalTokens"
       FROM chat_interactions
       WHERE created_at >= (date_trunc('day', NOW() AT TIME ZONE $1) AT TIME ZONE $1)
         AND status IN ('success', 'tool_error', 'model_error', 'rate_limited')`,
      [env.agent.timezone]
    );

    const value = Number(result.rows[0]?.totalTokens || 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  async fail(interactionId: string, errorCode: string, latencyMs: number): Promise<void> {
    await this.db.query(
      `UPDATE chat_interactions
       SET latency_ms = $2,
           status = 'failed',
           error_code = $3
       WHERE id = $1`,
      [interactionId, latencyMs, errorCode]
    );
  }
}

export const interactionRepository = new InteractionRepository();
