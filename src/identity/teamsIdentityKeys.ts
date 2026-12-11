import { createHash } from "crypto";

/** Data contract only. Calling this function does not authenticate a Teams activity. */
export type TeamsIdentityFields = {
  tenantId: string;
  accountObjectId: string;
  conversationId: string;
  conversationType: string;
  channelId: string;
  isGroup?: boolean;
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest = (parts: string[]) => createHash("sha256").update(JSON.stringify(parts), "utf8").digest("hex");

/**
 * Build isolated keys only after a future Teams SDK ingress has verified the
 * request. Do not call with raw client-supplied claims as proof of identity.
 */
export function teamsIdentityKeys(fields: TeamsIdentityFields): { principalKey: string; conversationKey: string } {
  if (typeof fields.tenantId !== "string" || !GUID.test(fields.tenantId) ||
      typeof fields.accountObjectId !== "string" || !GUID.test(fields.accountObjectId) ||
      fields.channelId !== "msteams" || fields.conversationType !== "personal" ||
      (fields.isGroup !== undefined && fields.isGroup !== false) ||
      typeof fields.conversationId !== "string" || !fields.conversationId ||
      fields.conversationId !== fields.conversationId.trim() || fields.conversationId.length > 512 ||
      /[\u0000-\u001f\u007f]/.test(fields.conversationId)) {
    throw new Error("Incomplete or invalid Teams identity fields");
  }
  const tenant = fields.tenantId.toLowerCase(), account = fields.accountObjectId.toLowerCase();
  return {
    principalKey: `teams-principal-v1:${digest(["principal", tenant, account])}`,
    conversationKey: `teams-conversation-v1:${digest(["conversation", tenant, account, fields.conversationId])}`
  };
}
