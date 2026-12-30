import type { NextFunction, Request, Response } from "express";
import {
  botControlService,
  RESPONSE_PROFILES,
  type BotControlOverview,
  type BotControlStatus,
  type BotControlUpdate,
  type ResponseProfile
} from "../control/botControlService";
import { messageRepository } from "../repositories/messageRepository";
import type { ChatRole } from "../domain/chat";
import { AppError } from "../utils/appError";
import { logger } from "../utils/logger";
import { localConversationKey } from "../identity/localIdentity";
import { conversationRepository } from "../repositories/conversationRepository";
import { containsObviousSecret } from "../utils/sensitiveInput";

const MAX_TEXT_LENGTH = 4_000;
const MAX_IDENTIFIER_LENGTH = 512;

const MAX_OUTPUT_TOKENS = 8_192;
const MIN_OUTPUT_TOKENS = 256;
const MIN_DAILY_USER_TOKENS = 1_000;
const MAX_DAILY_USER_TOKENS = 1_000_000;
const MAX_DAILY_GLOBAL_TOKENS = 10_000_000;

type StatusBody = { autoReply?: unknown };
type SettingsBody = {
  autoReply?: unknown;
  testOnly?: unknown;
  responseProfile?: unknown;
  maxOutputTokens?: unknown;
  dailyTokenLimitPerUser?: unknown;
  dailyTokenLimitGlobal?: unknown;
};
type TranscriptBody = {
  userKey?: unknown;
  role?: unknown;
  text?: unknown;
  messageId?: unknown;
};

function requireText(value: unknown, fieldName: string, maximumLength: number): string {
  if (typeof value !== "string") {
    throw new AppError(400, "INVALID_REQUEST", `Trường ${fieldName} là bắt buộc`);
  }

  const normalized = value.trim();
  if (!normalized) {
    throw new AppError(400, "INVALID_REQUEST", `Trường ${fieldName} không được để trống`);
  }

  if (normalized.length > maximumLength) {
    throw new AppError(400, "INVALID_REQUEST", `Trường ${fieldName} vượt quá ${maximumLength} ký tự`);
  }

  return normalized;
}

function optionalBoolean(value: unknown, fieldName: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "boolean") {
    throw new AppError(400, "INVALID_REQUEST", `Trường ${fieldName} phải là boolean`);
  }
  return value;
}

function optionalInteger(
  value: unknown,
  fieldName: string,
  minimum: number,
  maximum: number
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new AppError(
      400,
      "INVALID_REQUEST",
      `Trường ${fieldName} phải là số nguyên từ ${minimum} đến ${maximum}`
    );
  }
  return value;
}

export function parseSettingsUpdate(body: SettingsBody | undefined): BotControlUpdate {
  if (!body || typeof body !== "object") {
    throw new AppError(400, "INVALID_REQUEST", "Cần gửi ít nhất một cấu hình bot");
  }

  const allowedFields = new Set([
    "autoReply",
    "testOnly",
    "responseProfile",
    "maxOutputTokens",
    "dailyTokenLimitPerUser",
    "dailyTokenLimitGlobal"
  ]);
  const keys = Object.keys(body);
  if (keys.length === 0 || keys.some((key) => !allowedFields.has(key))) {
    throw new AppError(400, "INVALID_REQUEST", "Cấu hình bot không hợp lệ");
  }

  const update: BotControlUpdate = {};
  const autoReply = optionalBoolean(body.autoReply, "autoReply");
  const testOnly = optionalBoolean(body.testOnly, "testOnly");
  const maxOutputTokens = optionalInteger(
    body.maxOutputTokens,
    "maxOutputTokens",
    MIN_OUTPUT_TOKENS,
    MAX_OUTPUT_TOKENS
  );
  const dailyTokenLimitPerUser = optionalInteger(
    body.dailyTokenLimitPerUser,
    "dailyTokenLimitPerUser",
    MIN_DAILY_USER_TOKENS,
    MAX_DAILY_USER_TOKENS
  );
  const dailyTokenLimitGlobal = optionalInteger(
    body.dailyTokenLimitGlobal,
    "dailyTokenLimitGlobal",
    0,
    MAX_DAILY_GLOBAL_TOKENS
  );

  if (autoReply !== undefined) {
    update.autoReply = autoReply;
  }
  if (testOnly !== undefined) {
    update.testOnly = testOnly;
  }
  if (maxOutputTokens !== undefined) {
    update.maxOutputTokens = maxOutputTokens;
  }
  if (dailyTokenLimitPerUser !== undefined) {
    update.dailyTokenLimitPerUser = dailyTokenLimitPerUser;
  }
  if (dailyTokenLimitGlobal !== undefined) {
    update.dailyTokenLimitGlobal = dailyTokenLimitGlobal;
  }

  if (body.responseProfile !== undefined) {
    if (typeof body.responseProfile !== "string" || !RESPONSE_PROFILES.includes(body.responseProfile as ResponseProfile)) {
      throw new AppError(400, "INVALID_REQUEST", "responseProfile không hợp lệ");
    }
    update.responseProfile = body.responseProfile as ResponseProfile;
  }

  return update;
}

export async function getBotControlStatus(
  _req: Request,
  res: Response<BotControlStatus>,
  next: NextFunction
): Promise<void> {
  try {
    res.json(await botControlService.getStatus());
  } catch (error) {
    next(error);
  }
}

export async function updateBotControlStatus(
  req: Request<Record<string, never>, BotControlStatus, StatusBody>,
  res: Response<BotControlStatus>,
  next: NextFunction
): Promise<void> {
  try {
    if (typeof req.body?.autoReply !== "boolean") {
      throw new AppError(400, "INVALID_REQUEST", "Trường autoReply phải là boolean");
    }

    const status = await botControlService.setAutoReply(req.body.autoReply);
    logger.info(`Bot control updated mode=${status.mode}`);
    res.json(status);
  } catch (error) {
    next(error);
  }
}

export async function updateBotControlSettings(
  req: Request<Record<string, never>, BotControlStatus, SettingsBody>,
  res: Response<BotControlStatus>,
  next: NextFunction
): Promise<void> {
  try {
    const status = await botControlService.setSettings(parseSettingsUpdate(req.body));
    logger.info(`Bot runtime settings updated mode=${status.mode} profile=${status.responseProfile}`);
    res.json(status);
  } catch (error) {
    next(error);
  }
}

export async function getBotControlOverview(
  _req: Request,
  res: Response<BotControlOverview>,
  next: NextFunction
): Promise<void> {
  try {
    res.json(await botControlService.getOverview());
  } catch (error) {
    next(error);
  }
}

export async function recordManualTranscript(
  req: Request<Record<string, never>, { recorded: true }, TranscriptBody>,
  res: Response<{ recorded: true }>,
  next: NextFunction
): Promise<void> {
  try {
    const userKey = requireText(req.body?.userKey, "userKey", MAX_IDENTIFIER_LENGTH);
    if (/^(?:unknown|teams:unknown|manual_operator)$/i.test(userKey) ||
        /^teams-display:/i.test(userKey) && (!/\p{L}/u.test(userKey.slice(14)) || !/\p{N}/u.test(userKey.slice(14)) || /[\u0000-\u001f\u007f]/.test(userKey))) {
      throw new AppError(400, "INVALID_REQUEST", "Không thể dùng mã người gửi không rõ để lưu transcript");
    }
    const text = requireText(req.body?.text, "text", MAX_TEXT_LENGTH);
    if (containsObviousSecret(text)) throw new AppError(400, "SENSITIVE_INPUT", "Đừng ghi mật khẩu, OTP hoặc khóa truy cập vào transcript.");
    const role = req.body?.role;

    if (role !== "user" && role !== "assistant") {
      throw new AppError(400, "INVALID_REQUEST", "role phải là user hoặc assistant");
    }

    if (req.body?.messageId !== undefined && typeof req.body.messageId !== "string") {
      throw new AppError(400, "INVALID_REQUEST", "messageId phải là chuỗi nếu được cung cấp");
    }

    // A manual Selenium transcript is kept separate from automated agent memory.
    const conversation = await conversationRepository.getOrCreate(
      "teams", localConversationKey("teams", userKey, "transcript"), "anonymous"
    );
    await messageRepository.add(conversation.id, role as ChatRole, text);
    logger.info(`Manual Teams message recorded role=${role} textLength=${text.length}`);
    res.status(201).json({ recorded: true });
  } catch (error) {
    next(error);
  }
}
