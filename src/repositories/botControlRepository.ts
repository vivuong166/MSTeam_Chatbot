import { pool } from "../db/pool";

export type StoredResponseProfile = "compact" | "standard" | "detailed";

export type StoredBotControlState = {
  autoReply: boolean;
  testOnly: boolean;
  responseProfile: StoredResponseProfile;
  maxOutputTokens: number;
  dailyTokenLimitPerUser: number;
  dailyTokenLimitGlobal: number;
  updatedAt: string;
};

export type StoredBotControlSettings = Omit<StoredBotControlState, "updatedAt">;

type BotControlRow = {
  autoReply: boolean;
  testOnly: boolean;
  responseProfile: string;
  maxOutputTokens: number;
  dailyTokenLimitPerUser: number;
  dailyTokenLimitGlobal: number;
  updatedAt: Date;
};

function responseProfile(value: string): StoredResponseProfile {
  return value === "compact" || value === "detailed" ? value : "standard";
}

function toStoredState(row: BotControlRow): StoredBotControlState {
  return {
    autoReply: row.autoReply,
    testOnly: row.testOnly,
    responseProfile: responseProfile(row.responseProfile),
    maxOutputTokens: row.maxOutputTokens,
    dailyTokenLimitPerUser: row.dailyTokenLimitPerUser,
    dailyTokenLimitGlobal: row.dailyTokenLimitGlobal,
    updatedAt: row.updatedAt.toISOString()
  };
}

export class BotControlRepository {
  async get(botInstanceId: string): Promise<StoredBotControlState | null> {
    const result = await pool.query<BotControlRow>(
      `SELECT
         auto_reply AS "autoReply",
         test_only AS "testOnly",
         response_profile AS "responseProfile",
         max_output_tokens AS "maxOutputTokens",
         daily_token_limit_per_user AS "dailyTokenLimitPerUser",
         daily_token_limit_global AS "dailyTokenLimitGlobal",
         updated_at AS "updatedAt"
       FROM bot_control_state
       WHERE bot_instance_id = $1`,
      [botInstanceId]
    );

    return result.rows[0] ? toStoredState(result.rows[0]) : null;
  }

  async save(
    botInstanceId: string,
    settings: StoredBotControlSettings
  ): Promise<StoredBotControlState> {
    const result = await pool.query<BotControlRow>(
      `INSERT INTO bot_control_state (
         bot_instance_id,
         auto_reply,
         test_only,
         response_profile,
         max_output_tokens,
         daily_token_limit_per_user,
         daily_token_limit_global
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (bot_instance_id)
       DO UPDATE SET
         auto_reply = EXCLUDED.auto_reply,
         test_only = EXCLUDED.test_only,
         response_profile = EXCLUDED.response_profile,
         max_output_tokens = EXCLUDED.max_output_tokens,
         daily_token_limit_per_user = EXCLUDED.daily_token_limit_per_user,
         daily_token_limit_global = EXCLUDED.daily_token_limit_global,
         updated_at = NOW()
       RETURNING
         auto_reply AS "autoReply",
         test_only AS "testOnly",
         response_profile AS "responseProfile",
         max_output_tokens AS "maxOutputTokens",
         daily_token_limit_per_user AS "dailyTokenLimitPerUser",
         daily_token_limit_global AS "dailyTokenLimitGlobal",
         updated_at AS "updatedAt"`,
      [
        botInstanceId,
        settings.autoReply,
        settings.testOnly,
        settings.responseProfile,
        settings.maxOutputTokens,
        settings.dailyTokenLimitPerUser,
        settings.dailyTokenLimitGlobal
      ]
    );

    return toStoredState(result.rows[0]);
  }
}

export const botControlRepository = new BotControlRepository();
