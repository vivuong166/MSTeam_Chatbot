import { env } from "../config/env";
import { checkDatabaseConnection } from "../db/pool";

export type HealthReport = {
  status: "ok" | "degraded";
  database: "connected" | "unavailable";
  geminiConfigured: boolean;
  toolhubBaseUrl: string;
};

type HealthServiceOptions = {
  checkDatabase?: () => Promise<void>;
};

export class HealthService {
  private readonly checkDatabase: () => Promise<void>;

  constructor(options: HealthServiceOptions = {}) {
    this.checkDatabase = options.checkDatabase || checkDatabaseConnection;
  }

  async getReport(): Promise<HealthReport> {
    try {
      await this.checkDatabase();
      return {
        status: "ok",
        database: "connected",
        geminiConfigured: Boolean(env.gemini.apiKey),
        toolhubBaseUrl: env.toolhub.baseUrl
      };
    } catch {
      return {
        status: "degraded",
        database: "unavailable",
        geminiConfigured: Boolean(env.gemini.apiKey),
        toolhubBaseUrl: env.toolhub.baseUrl
      };
    }
  }
}

export const healthService = new HealthService();
