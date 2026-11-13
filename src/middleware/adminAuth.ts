import { timingSafeEqual } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { AppError } from "../utils/appError";

export function isAdminKeyValid(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) {
    return false;
  }

  const providedBuffer = Buffer.from(provided, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  return providedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(providedBuffer, expectedBuffer);
}

export function requireAdminKey(req: Request, _res: Response, next: NextFunction): void {
  if (!env.admin.apiKey) {
    next(new AppError(503, "ADMIN_NOT_CONFIGURED", "Chưa cấu hình ADMIN_API_KEY"));
    return;
  }

  const provided = req.get("x-admin-api-key");
  if (!isAdminKeyValid(provided, env.admin.apiKey)) {
    next(new AppError(401, "ADMIN_UNAUTHORIZED", "Admin API key không hợp lệ"));
    return;
  }

  next();
}
