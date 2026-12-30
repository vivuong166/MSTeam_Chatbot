import { app } from "./app";
import { env } from "./config/env";
import { logger } from "./utils/logger";
import { dataRetention } from "./services/dataRetention";

export function startServer(): void {
  const cleanup = () => void dataRetention.purgeExpired().catch(() => logger.error("Local data retention cleanup failed"));
  cleanup();
  setInterval(cleanup, 24 * 60 * 60 * 1000).unref();
  app.listen(env.port, () => {
    logger.info(`Server running on port ${env.port}`);
  });
}
