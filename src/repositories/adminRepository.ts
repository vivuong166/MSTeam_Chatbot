import type { Pool } from "pg";
import type {
  AdminInteraction,
  AdminInteractionStatus,
  KpiPeriod,
  KpiResponse
} from "../domain/admin";
import { pool } from "../db/pool";

type KpiRow = {
  totalInteractions: string | number;
  uniqueUsers: string | number;
  toolCalls: string | number;
  successfulToolCalls: string | number;
  successfulAnswers: string | number;
  totalTokens: string | number;
  averageTokens: string | number;
  p50LatencyMs: string | number | null;
  p95LatencyMs: string | number | null;
  courseQuestionCount: string | number;
};

type InteractionRow = Omit<AdminInteraction, "promptTokens" | "completionTokens" | "totalTokens" | "latencyMs"> & {
  promptTokens: string | number;
  completionTokens: string | number;
  totalTokens: string | number;
  latencyMs: string | number | null;
};

function numberValue(value: string | number | null | undefined): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNumber(value: string | number | null): number | null {
  return value === null ? null : numberValue(value);
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

function toInteraction(row: InteractionRow): AdminInteraction {
  return {
    ...row,
    promptTokens: numberValue(row.promptTokens),
    completionTokens: numberValue(row.completionTokens),
    totalTokens: numberValue(row.totalTokens),
    latencyMs: nullableNumber(row.latencyMs)
  };
}

export class AdminRepository {
  constructor(private readonly db: Pick<Pool, "query"> = pool) {}

  async getKpis(period: KpiPeriod): Promise<KpiResponse> {
    const result = await this.db.query<KpiRow>(
      `SELECT
         COUNT(*) AS "totalInteractions",
         COUNT(DISTINCT conversation_id) AS "uniqueUsers",
         COUNT(*) FILTER (WHERE tool_name NOT IN ('none', 'csv_catalog', 'program_catalog', 'course_discovery')) AS "toolCalls",
         COUNT(*) FILTER (
           WHERE tool_name NOT IN ('none', 'csv_catalog', 'program_catalog', 'course_discovery')
             AND status <> 'tool_error'
         ) AS "successfulToolCalls",
         COUNT(*) FILTER (WHERE status = 'success') AS "successfulAnswers",
         COALESCE(SUM(total_tokens), 0) AS "totalTokens",
         COALESCE(AVG(total_tokens), 0) AS "averageTokens",
         percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)
           FILTER (WHERE latency_ms IS NOT NULL) AS "p50LatencyMs",
         percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
           FILTER (WHERE latency_ms IS NOT NULL) AS "p95LatencyMs",
         COUNT(*) FILTER (WHERE tool_name IS NOT NULL AND tool_name <> 'none') AS "courseQuestionCount"
       FROM chat_interactions
       WHERE created_at >= ($1::date::timestamp AT TIME ZONE $3)
         AND created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)`,
      [period.from, period.to, period.timezone]
    );
    const row = result.rows[0];
    const totalInteractions = numberValue(row.totalInteractions);
    const toolCalls = numberValue(row.toolCalls);
    const successfulToolCalls = numberValue(row.successfulToolCalls);
    const successfulAnswers = numberValue(row.successfulAnswers);
    const courseQuestionCount = numberValue(row.courseQuestionCount);

    return {
      period,
      totalInteractions,
      uniqueUsers: numberValue(row.uniqueUsers),
      tool: {
        calls: toolCalls,
        successfulCalls: successfulToolCalls,
        successRate: ratio(successfulToolCalls, toolCalls)
      },
      answers: {
        successful: successfulAnswers,
        successRate: ratio(successfulAnswers, totalInteractions)
      },
      tokens: {
        total: numberValue(row.totalTokens),
        average: numberValue(row.averageTokens)
      },
      latencyMs: {
        p50: nullableNumber(row.p50LatencyMs),
        p95: nullableNumber(row.p95LatencyMs)
      },
      courseQuestionRate: ratio(courseQuestionCount, totalInteractions)
    };
  }

  async listInteractions(
    limit: number,
    status?: AdminInteractionStatus
  ): Promise<AdminInteraction[]> {
    const values: unknown[] = [limit];
    const where = status
      ? (() => {
          values.push(status);
          return "WHERE ci.status = $2";
        })()
      : "";

    const result = await this.db.query<InteractionRow>(
      `SELECT
         ci.id,
         ci.request_id AS "requestId",
         ci.source,
         c.user_key AS "userKey",
         ci.source_message_id AS "sourceMessageId",
         ci.user_message AS "userMessage",
         ci.assistant_answer AS "assistantAnswer",
         ci.intent,
         ci.tool_name AS "toolUsed",
         ci.model_name AS "modelName",
         ci.prompt_tokens AS "promptTokens",
         ci.completion_tokens AS "completionTokens",
         ci.total_tokens AS "totalTokens",
         ci.latency_ms AS "latencyMs",
         ci.status,
         ci.error_code AS "errorCode",
         ci.final_prompt IS NOT NULL AS "hasFinalPrompt",
         ci.created_at AS "createdAt"
       FROM chat_interactions ci
       INNER JOIN conversations c ON c.id = ci.conversation_id
       ${where}
       ORDER BY ci.created_at DESC
       LIMIT $1`,
      values
    );

    return result.rows.map(toInteraction);
  }
}

export const adminRepository = new AdminRepository();
