import { randomUUID } from "crypto";
import type { Pool } from "pg";
import { pool } from "../db/pool";
import type { AiReplySource } from "../domain/aiReply";

export type ConversationIdentityType = "teams" | "anonymous";

export type Conversation = {
  id: string;
  source: AiReplySource;
  userKey: string;
  identityType: ConversationIdentityType;
};

type ConversationRow = {
  id: string;
  source: AiReplySource;
  userKey: string;
  identityType: ConversationIdentityType;
};

export class ConversationRepository {
  constructor(private readonly db: Pick<Pool, "query"> = pool) {}

  async getOrCreate(
    source: AiReplySource,
    userKey: string,
    identityType: ConversationIdentityType
  ): Promise<Conversation> {
    if (identityType !== "anonymous") throw new Error("Local conversations cannot assert a verified identity");
    const result = await this.db.query<ConversationRow>(
      `INSERT INTO conversations (id, source, user_key, identity_type, identity_scope)
       VALUES ($1, $2, $3, $4, 'local-v1')
       ON CONFLICT (source, user_key)
       DO UPDATE SET updated_at = NOW()
       WHERE conversations.identity_scope = 'local-v1' AND conversations.identity_type = EXCLUDED.identity_type
       RETURNING id, source, user_key AS "userKey", identity_type AS "identityType"`,
      [randomUUID(), source, userKey, identityType]
    );

    if (!result.rows[0]) throw new Error("Local conversation conflicts with quarantined legacy data");
    return result.rows[0];
  }
}

export const conversationRepository = new ConversationRepository();
