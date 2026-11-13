import { createHash } from "crypto";
import type { AiReplySource } from "../domain/aiReply";

const FALLBACK_TIME_BUCKET_MS = 5 * 60 * 1000;

type DeduplicationInput = {
  source: AiReplySource;
  userKey: string;
  messageId?: string;
  text: string;
  now?: number;
};

export function createDeduplicationKey({
  source,
  userKey,
  messageId,
  text,
  now = Date.now()
}: DeduplicationInput): string {
  const value = messageId
    ? `message-id\u0000${source}\u0000${userKey}\u0000${messageId}`
    : `content\u0000${source}\u0000${userKey}\u0000${Math.floor(now / FALLBACK_TIME_BUCKET_MS)}\u0000${text}`;

  return createHash("sha256").update(value, "utf8").digest("hex");
}
