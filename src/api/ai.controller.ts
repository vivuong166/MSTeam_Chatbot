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
  if (source === "teams" && (/^(?:unknown|teams:unknown|manual_operator)$/i.test(userKey) || /^teams-display:/i.test(userKey))) {
    throw new AppError(400, "INVALID_REQUEST", "Không thể dùng tên hiển thị hoặc mã người gửi không rõ để lưu hội thoại");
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
    logger.info(
      `AI reply received requestId=${requestId} source=${input.source} ` +
        `hasMessageId=${Boolean(input.messageId)} textLength=${input.text.length}`
    );

    const processed = await aiReplyService.reply(input);
    res.locals.requestId = processed.requestId;

    logger.info(
      `AI reply completed requestId=${processed.requestId} intent=${processed.agentReply.intent} ` +
        `toolUsed=${processed.agentReply.toolUsed} deduplicated=${processed.deduplicated} ` +
        `latencyMs=${Date.now() - startedAt}`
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
