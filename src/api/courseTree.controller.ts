import type { NextFunction, Request, Response } from "express";
import { svgTreeStore } from "../services/svgTreeStore";
import { AppError } from "../utils/appError";

export function handleCourseTree(
  req: Request<{ treeId: string }>,
  res: Response,
  next: NextFunction
): void {
  try {
    const svg = svgTreeStore.get(req.params.treeId);
    if (!svg) {
      throw new AppError(404, "TREE_NOT_FOUND", "Liên kết cây học phần không tồn tại hoặc đã hết hạn");
    }

    res
      .status(200)
      .set({
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=900"
      })
      .send(svg);
  } catch (error) {
    next(error);
  }
}
