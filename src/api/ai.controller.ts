import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import type {
  AiReplyRequest,
  AiReplyResponse,
  ApiErrorResponse,
  AiReplySource
} from "../domain/aiReply";
import { aiReplyService, type PreparedAiReplyRequest } from "../services/aiReplyService";
import { AppError } from "../utils/appError";
import { logger } from "../utils/logger";
import { replyAdmission } from "../middleware/replyAdmission";
import { containsObviousSecret } from "../utils/sensitiveInput";

const MAX_TEXT_LENGTH = 4_000;
const MAX_IDENTIFIER_LENGTH = 512;
const VALID_SOURCES = new Set<AiReplySource>(["teams", "api"]);

type RequestBody = Partial<AiReplyRequest>;

function requireText(
  value: unknown,
  fieldName: string,
  maximumLength: number
): string {
  if (typeof value !== "string") {
    throw new AppError(400, "INVALID_REQUEST", `Trường ${fieldName} là bắt buộc`);
  }

  const normalized = value.trim();
  if (!normalized) {
    throw new AppError(400, "INVALID_REQUEST", `Trường ${fieldName} không được để trống`);
  }

  if (normalized.length > maximumLength) {
    throw new AppError(
      400,
      "INVALID_REQUEST",
      `Trường ${fieldName} vượt quá ${maximumLength} ký tự`
    );
  }

  return normalized;
}

function parseRequest(body: RequestBody | undefined): PreparedAiReplyRequest {
  const source = requireText(body?.source, "source", 32);
  if (!VALID_SOURCES.has(source as AiReplySource)) {
    throw new AppError(400, "INVALID_REQUEST", "source phải là teams hoặc api");
  }

  const messageId = body?.messageId;
  if (messageId !== undefined && typeof messageId !== "string") {
    throw new AppError(400, "INVALID_REQUEST", "messageId phải là chuỗi nếu được cung cấp");
  }

  const rawUserKey = body?.userKey;
  const userKey = rawUserKey === undefined
    ? source === "api"
      ? `anonymous:${randomUUID()}`
      : requireText(rawUserKey, "userKey", MAX_IDENTIFIER_LENGTH)
    : requireText(rawUserKey, "userKey", MAX_IDENTIFIER_LENGTH);
  if (source === "teams" && (/^(?:unknown|teams:unknown|manual_operator)$/i.test(userKey) ||
      /^teams-display:/i.test(userKey) && (!/\p{L}/u.test(userKey.slice(14)) || !/\p{N}/u.test(userKey.slice(14)) || /[\u0000-\u001f\u007f]/.test(userKey)))) {
    throw new AppError(400, "INVALID_REQUEST", "Không thể dùng mã người gửi không rõ để lưu hội thoại");
  }

  return {
    source: source as AiReplySource,
    userKey,
    // The local API cannot authenticate a Teams user, even when source=teams.
    identityType: "anonymous",
    ...(messageId === undefined
      ? {}
      : { messageId: requireText(messageId, "messageId", MAX_IDENTIFIER_LENGTH) }),
    text: requireText(body?.text, "text", MAX_TEXT_LENGTH)
  };
}

export async function handleAiReply(
  req: Request<Record<string, never>, AiReplyResponse | ApiErrorResponse, RequestBody>,
  res: Response<AiReplyResponse | ApiErrorResponse>,
  next: NextFunction
): Promise<void> {
  const requestId = randomUUID();
  const startedAt = Date.now();
  res.locals.requestId = requestId;

  try {
    const input = parseRequest(req.body);
    if (containsObviousSecret(input.text)) throw new AppError(400, "SENSITIVE_INPUT", "Đừng gửi mật khẩu, OTP hoặc khóa truy cập vào bot.");
    const release = replyAdmission.enter(`${input.source}:${input.userKey}`);
    logger.info(
      `Đã nhận tin cần xử lý: mã=${requestId}, nguồn=${input.source}, ` +
        `có mã tin=${Boolean(input.messageId)}, số ký tự=${input.text.length}`
    );

    let processed;
    try { processed = await aiReplyService.reply(input); }
    finally { release(); }
    res.locals.requestId = processed.requestId;

    logger.info(
      `Đã xử lý tin: mã=${processed.requestId}, ý định=${processed.agentReply.intent}, ` +
        `công cụ=${processed.agentReply.toolUsed}, trùng tin=${processed.deduplicated}, ` +
        `thời gian=${Date.now() - startedAt}ms`
    );
    const { audit: _audit, ...publicReply } = processed.agentReply;
    res.status(200).json({
      ...publicReply,
      requestId: processed.requestId,
      userKey: processed.userKey,
      deduplicated: processed.deduplicated
    });
  } catch (error) {
    next(error);
  }
}
