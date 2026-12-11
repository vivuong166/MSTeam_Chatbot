import { createHash } from "crypto";
import type { AiReplySource } from "../domain/aiReply";

/** Namespace local-only, user-supplied identifiers; this does not authenticate them. */
export function localConversationKey(source: AiReplySource, userKey: string, domain: "agent" | "transcript"): string {
  const digest = createHash("sha256").update(JSON.stringify(["local-v1", domain, source, userKey]), "utf8").digest("hex");
  return `local-v1:${digest}`;
}
