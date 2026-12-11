import type { NextFunction, Request, Response } from "express";
import { conditionTreeSvgStore, treeImageStore } from "../services/treeImageStore";
import { AppError } from "../utils/appError";

export function handleCourseTree(
  req: Request<{ treeId: string }>,
  res: Response,
  next: NextFunction
): void {
  try {
    const png = treeImageStore.get(req.params.treeId);
    if (!png) {
      throw new AppError(404, "TREE_NOT_FOUND", "Liên kết cây học phần không tồn tại hoặc đã hết hạn");
    }

    res
      .status(200)
      .set({
        "Content-Type": "image/png",
        "Content-Security-Policy": "default-src 'none'",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=900"
      })
      .send(png);
  } catch (error) {
    next(error);
  }
}

export function handleCsvConditionTree(req: Request<{ treeId: string }>, res: Response, next: NextFunction): void {
  try {
    const svg = conditionTreeSvgStore.get(req.params.treeId);
    if (!svg) throw new AppError(404, "TREE_NOT_FOUND", "Liên kết cây học phần không tồn tại hoặc đã hết hạn");
    res.status(200).set({
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=900"
    }).send(svg);
  } catch (error) { next(error); }
}
