import { pool } from "../db/pool";
import { env } from "../config/env";
import { logger } from "../utils/logger";

export type GeminiSettings = { primaryModel: string; fallbackModels: string[]; autoFallback: boolean };
export type GeminiCall = { model: string; purpose: string; outcome: string; tokens: number };
const defaults = (): GeminiSettings => ({ primaryModel: env.gemini.model, fallbackModels: [], autoFallback: false });

export class GeminiControl {
  private readonly running = new Map<symbol, { model: string; purpose: string; startedAt: string }>();
  private selectedModel: string | null = null;
  selectModel(model: string): void { this.selectedModel = model; }

  begin(model: string, purpose: string): () => void {
    const key = Symbol();
    this.running.set(key, { model, purpose, startedAt: new Date().toISOString() });
    return () => { this.running.delete(key); };
  }

  async activity(): Promise<{ selectedModel: string | null; running: { model: string; purpose: string; startedAt: string }[];
    lastCall: { model: string; outcome: string; createdAt: string } | null;
    lastSuccess: { model: string; createdAt: string } | null }> {
    const [last, success] = await Promise.all([
      pool.query<{ model: string; outcome: string; createdAt: string }>(`SELECT model,outcome,created_at AS "createdAt"
        FROM gemini_call_log WHERE bot_instance_id=$1 ORDER BY id DESC LIMIT 1`, [env.bot.instanceId]),
      pool.query<{ model: string; createdAt: string }>(`SELECT model,created_at AS "createdAt"
        FROM gemini_call_log WHERE bot_instance_id=$1 AND outcome='success' ORDER BY id DESC LIMIT 1`, [env.bot.instanceId])
    ]);
    return { selectedModel: this.selectedModel, running: [...this.running.values()], lastCall: last.rows[0] || null, lastSuccess: success.rows[0] || null };
  }
  async settings(): Promise<GeminiSettings> {
    try {
      const result = await pool.query<{ primaryModel: string; fallbackModels: string[]; autoFallback: boolean }>(
        `SELECT primary_model AS "primaryModel", fallback_models AS "fallbackModels", auto_fallback AS "autoFallback"
         FROM gemini_control WHERE bot_instance_id=$1`, [env.bot.instanceId]);
      return result.rows[0] || defaults();
    } catch {
      logger.warn("Gemini control unavailable; using configured model without fallback");
      return defaults();
    }
  }

  async save(settings: GeminiSettings): Promise<void> {
    await pool.query(`INSERT INTO gemini_control (bot_instance_id,primary_model,fallback_models,auto_fallback)
      VALUES ($1,$2,$3::jsonb,$4) ON CONFLICT (bot_instance_id) DO UPDATE SET
      primary_model=EXCLUDED.primary_model, fallback_models=EXCLUDED.fallback_models, auto_fallback=EXCLUDED.auto_fallback`,
      [env.bot.instanceId, settings.primaryModel, JSON.stringify(settings.fallbackModels), settings.autoFallback]);
  }

  async record(call: GeminiCall): Promise<void> {
    try {
      await pool.query(`INSERT INTO gemini_call_log (bot_instance_id,model,purpose,outcome,tokens)
        VALUES ($1,$2,$3,$4,$5)`, [env.bot.instanceId, call.model, call.purpose, call.outcome, call.tokens]);
    } catch { logger.warn("Gemini call statistics unavailable; run bot-control migration"); }
  }

  async stats(): Promise<unknown[]> {
    const result = await pool.query(`SELECT model, count(*)::int AS calls,
      count(*) FILTER (WHERE outcome='success')::int AS success,
      count(*) FILTER (WHERE outcome <> 'success')::int AS failures,
      coalesce(sum(tokens),0)::bigint AS tokens,
      (array_agg(outcome ORDER BY created_at DESC,id DESC))[1] AS "lastOutcome"
      FROM gemini_call_log WHERE bot_instance_id=$1 AND (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date =
      (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date GROUP BY model ORDER BY model`, [env.bot.instanceId]);
    return result.rows;
  }

  async displayLimits(): Promise<Record<string, number>> {
    const result = await pool.query<{ model: string; dailyLimit: number }>(
      `SELECT model, daily_limit AS "dailyLimit" FROM gemini_display_limits WHERE bot_instance_id=$1`, [env.bot.instanceId]);
    return Object.fromEntries(result.rows.map(row => [row.model, row.dailyLimit]));
  }

  async setDisplayLimit(model: string, limit: number | null): Promise<void> {
    if (limit === null) {
      await pool.query(`DELETE FROM gemini_display_limits WHERE bot_instance_id=$1 AND model=$2`, [env.bot.instanceId, model]);
      return;
    }
    await pool.query(`INSERT INTO gemini_display_limits (bot_instance_id,model,daily_limit) VALUES ($1,$2,$3)
      ON CONFLICT (bot_instance_id,model) DO UPDATE SET daily_limit=EXCLUDED.daily_limit`, [env.bot.instanceId, model, limit]);
  }

  async availableModels(): Promise<string[]> {
    if (!env.gemini.apiKey) throw new Error("Gemini API key is not configured");
    const names: string[] = [];
    let pageToken = "";
    do {
      const url = new URL("https://generativelanguage.googleapis.com/v1beta/models");
      url.searchParams.set("pageSize", "100");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await fetch(url, { headers: { "x-goog-api-key": env.gemini.apiKey }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`Gemini models API returned ${response.status}`);
      const data = await response.json() as { models?: { name?: string; supportedGenerationMethods?: string[] }[]; nextPageToken?: string };
      names.push(...(data.models || []).filter(model => model.name?.startsWith("models/gemini-") &&
        model.supportedGenerationMethods?.includes("generateContent")).map(model => model.name!.slice(7)));
      pageToken = data.nextPageToken || "";
    } while (pageToken && names.length < 1000);
    return names;
  }
}

export const geminiControl = new GeminiControl();
