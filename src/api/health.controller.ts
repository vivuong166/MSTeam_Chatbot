import type { NextFunction, Request, Response } from "express";
import { healthService, type HealthReport } from "../services/healthService";

export async function getHealth(
  _req: Request,
  res: Response<HealthReport>,
  next: NextFunction
): Promise<void> {
  try {
    const report = await healthService.getReport();
    res.status(report.status === "ok" ? 200 : 503).json(report);
  } catch (error) {
    next(error);
  }
}
