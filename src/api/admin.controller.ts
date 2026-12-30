import type { NextFunction, Request, Response } from "express";
import type { AdminInteractionStatus, KpiPeriod, KpiResponse, AdminInteraction } from "../domain/admin";
import { adminRepository } from "../repositories/adminRepository";
import { env } from "../config/env";
import { AppError } from "../utils/appError";
import { dataRetention } from "../services/dataRetention";

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DATE_RANGE_DAYS = 366;
const DEFAULT_INTERACTION_LIMIT = 50;
const MAX_INTERACTION_LIMIT = 100;
const VALID_STATUSES = new Set<AdminInteractionStatus>([
  "processing",
  "success",
  "failed",
  "tool_error",
  "model_error",
  "rate_limited"
]);

type KpiQuery = { from?: unknown; to?: unknown };
type InteractionsQuery = { limit?: unknown; status?: unknown };

function localDate(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value || "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

function validateDate(value: unknown, field: string): string {
  if (typeof value !== "string" || !ISO_DATE_PATTERN.test(value)) {
    throw new AppError(400, "INVALID_ADMIN_QUERY", `${field} phải theo định dạng YYYY-MM-DD`);
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new AppError(400, "INVALID_ADMIN_QUERY", `${field} không phải ngày hợp lệ`);
  }

  return value;
}

export function parseKpiPeriod(query: KpiQuery, now = new Date()): KpiPeriod {
  const fallback = localDate(now, env.agent.timezone);
  const from = query.from === undefined ? fallback : validateDate(query.from, "from");
  const to = query.to === undefined ? from : validateDate(query.to, "to");
  const fromTime = Date.parse(`${from}T00:00:00.000Z`);
  const toTime = Date.parse(`${to}T00:00:00.000Z`);
  const dayCount = (toTime - fromTime) / 86_400_000;

  if (dayCount < 0) {
    throw new AppError(400, "INVALID_ADMIN_QUERY", "from không được sau to");
  }
  if (dayCount > MAX_DATE_RANGE_DAYS) {
    throw new AppError(400, "INVALID_ADMIN_QUERY", `Khoảng ngày tối đa là ${MAX_DATE_RANGE_DAYS + 1} ngày`);
  }

  return { from, to, timezone: env.agent.timezone };
}

export function parseInteractionsQuery(query: InteractionsQuery): {
  limit: number;
  status?: AdminInteractionStatus;
} {
  let limit = DEFAULT_INTERACTION_LIMIT;
  if (query.limit !== undefined) {
    if (typeof query.limit !== "string" || !/^\d+$/.test(query.limit)) {
      throw new AppError(400, "INVALID_ADMIN_QUERY", "limit phải là số nguyên dương");
    }
    limit = Number(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_INTERACTION_LIMIT) {
      throw new AppError(400, "INVALID_ADMIN_QUERY", `limit phải từ 1 đến ${MAX_INTERACTION_LIMIT}`);
    }
  }

  if (query.status === undefined) {
    return { limit };
  }
  if (typeof query.status !== "string" || !VALID_STATUSES.has(query.status as AdminInteractionStatus)) {
    throw new AppError(400, "INVALID_ADMIN_QUERY", "status không hợp lệ");
  }

  return { limit, status: query.status as AdminInteractionStatus };
}

export async function getKpis(
  req: Request<Record<string, never>, KpiResponse, Record<string, unknown>>,
  res: Response<KpiResponse>,
  next: NextFunction
): Promise<void> {
  try {
    res.json(await adminRepository.getKpis(parseKpiPeriod(req.query)));
  } catch (error) {
    next(error);
  }
}

export async function getInteractions(
  req: Request<Record<string, never>, AdminInteraction[], Record<string, unknown>>,
  res: Response<AdminInteraction[]>,
  next: NextFunction
): Promise<void> {
  try {
    const { limit, status } = parseInteractionsQuery(req.query);
    res.json(await adminRepository.listInteractions(limit, status));
  } catch (error) {
    next(error);
  }
}

export async function deleteLocalConversation(
  req: Request<{ conversationId: string }>, res: Response, next: NextFunction
): Promise<void> {
  try {
    const id = req.params.conversationId;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      throw new AppError(400, "INVALID_CONVERSATION_ID", "Mã hội thoại không hợp lệ");
    const deleted = await dataRetention.deleteLocalConversation(id);
    if (!deleted) throw new AppError(404, "CONVERSATION_NOT_FOUND", "Không tìm thấy hội thoại thử local");
    res.status(204).end();
  } catch (error) { next(error); }
}

export async function deleteLocalConversationByRequest(
  req: Request<{ requestId: string }>, res: Response, next: NextFunction
): Promise<void> {
  try {
    const id = req.params.requestId;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      throw new AppError(400, "INVALID_REQUEST_ID", "Mã request không hợp lệ");
    const deleted = await dataRetention.deleteLocalConversation(id, true);
    if (!deleted) throw new AppError(404, "CONVERSATION_NOT_FOUND", "Không tìm thấy hội thoại thử local");
    res.status(204).end();
  } catch (error) { next(error); }
}
