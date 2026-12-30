import { pool } from "../db/pool";
import type { ChatMessage, ChatRole } from "../domain/chat";
import { logger } from "../utils/logger";
import type { Pool } from "pg";

const HISTORY_LIMIT = 10;

export class MessageRepository {
  constructor(private readonly db: Pick<Pool, "query"> = pool) {}

  async getRecent(conversationId: string): Promise<ChatMessage[]> {
    try {
      const result = await this.db.query<ChatMessage>(
        `SELECT role, content
         FROM messages
         WHERE conversation_id = $1
         ORDER BY created_at DESC, id DESC
         LIMIT $2`,
        [conversationId, HISTORY_LIMIT]
      );

      return result.rows.reverse();
    } catch (error) {
      logger.error("Unable to load chat history", error);
      throw error;
    }
  }

  async add(conversationId: string, role: ChatRole, content: string): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO messages (user_id, conversation_id, role, content)
         VALUES ($1, $2, $3, $4)`,
        [`conversation:${conversationId}`, conversationId, role, content]
      );
    } catch (error) {
      logger.error("Unable to persist chat message", error);
      throw error;
    }
  }
}

export const messageRepository = new MessageRepository();
