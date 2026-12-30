import type { Pool } from "pg";
import { pool } from "../db/pool";

export const LOCAL_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

/** Only local-v1 data is eligible; legacy and unverified ownership remain untouched. */
export class DataRetention {
  constructor(private readonly db: Pick<Pool, "query" | "connect"> = pool) {}

  async purgeExpired(now = new Date()): Promise<void> {
    const cutoff = new Date(now.getTime() - LOCAL_RETENTION_DAYS * DAY_MS);
    await this.db.query(`DELETE FROM messages m USING conversations c
      WHERE m.conversation_id::text = c.id::text AND c.identity_scope = 'local-v1' AND m.created_at < $1`, [cutoff]);
    await this.db.query(`DELETE FROM chat_interactions i USING conversations c
      WHERE i.conversation_id = c.id AND c.identity_scope = 'local-v1' AND i.created_at < $1
        AND i.status <> 'processing'`, [cutoff]);
    await this.db.query(`DELETE FROM conversation_contexts ctx USING conversations c
      WHERE ctx.conversation_id = c.id AND c.identity_scope = 'local-v1' AND ctx.updated_at < $1`, [cutoff]);
    await this.db.query(`DELETE FROM conversations c WHERE c.identity_scope = 'local-v1' AND c.updated_at < $1
      AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id::text = c.id::text)
      AND NOT EXISTS (SELECT 1 FROM chat_interactions i WHERE i.conversation_id = c.id)`, [cutoff]);
  }

  async deleteLocalConversation(reference: string, byRequestId = false): Promise<boolean> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const found = byRequestId
        ? await client.query(`SELECT c.id FROM conversations c JOIN chat_interactions i ON i.conversation_id = c.id
          WHERE i.request_id = $1 AND c.identity_scope = 'local-v1' FOR UPDATE OF c`, [reference])
        : await client.query(`SELECT id FROM conversations WHERE id = $1 AND identity_scope = 'local-v1' FOR UPDATE`, [reference]);
      if (found.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
      const conversationId = found.rows[0].id as string;
      await client.query("DELETE FROM messages WHERE conversation_id = $1", [conversationId]);
      await client.query("DELETE FROM chat_interactions WHERE conversation_id = $1", [conversationId]);
      await client.query("DELETE FROM conversation_contexts WHERE conversation_id = $1", [conversationId]);
      await client.query("DELETE FROM conversations WHERE id = $1 AND identity_scope = 'local-v1'", [conversationId]);
      await client.query("COMMIT");
      return true;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
}

export const dataRetention = new DataRetention();
