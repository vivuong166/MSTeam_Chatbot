import express from "express";
import { aiRouter } from "./api/ai.routes";
import { adminRouter } from "./api/admin.routes";
import { botControlRouter } from "./api/botControl.routes";
import { healthRouter } from "./api/health.routes";
import { errorHandler } from "./middleware/errorHandler";
import { env } from "./config/env";
import path from "path";
import type { NextFunction, Request, Response } from "express";

function requireLoopback(req: Request, res: Response, next: NextFunction): void {
  const address = req.socket.remoteAddress;
  const localSocket = address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
  const forwarded = ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto"]
    .some(name => req.headers[name] !== undefined);
  const localUrl = (value: string): URL | null => {
    try {
      const parsed = new URL(value);
      return ["http:", "https:"].includes(parsed.protocol) &&
        ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname.toLowerCase()) &&
        !parsed.username && !parsed.password ? parsed : null;
    } catch { return null; }
  };
  const host = req.headers.host;
  const localHost = host ? localUrl(`http://${host}`) : null;
  const origin = req.headers.origin;
  const localOrigin = origin ? localUrl(origin) : undefined;
  if (!localSocket || forwarded || !localHost || (origin && (!localOrigin || localOrigin.host !== localHost.host))) {
    res.status(404).end();
    return;
  }
  next();
}

export const app = express();

app.use(express.json());
app.use(
  "/sidebar",
  requireLoopback,
  express.static(path.resolve(process.cwd(), "public"))
);
if (env.testConsole.enabled) {
  app.use(
    "/tester",
    requireLoopback,
    express.static(path.resolve(process.cwd(), "public", "tester"))
  );
}
app.use(healthRouter);
app.use("/bot-control", requireLoopback);
app.use(botControlRouter);
app.use("/ai/reply", requireLoopback);
app.use("/ai/course-trees", requireLoopback);
app.use(aiRouter);
app.use("/admin", requireLoopback);
app.use(adminRouter);
app.use(errorHandler);
