import { env } from "../config/env";
import {
  botControlRepository,
  type StoredBotControlSettings,
  type StoredBotControlState
} from "../repositories/botControlRepository";
import { adminRepository } from "../repositories/adminRepository";
import type { KpiResponse } from "../domain/admin";
import { healthService, type HealthReport } from "../services/healthService";
import { logger } from "../utils/logger";

export const RESPONSE_PROFILES = ["compact", "standard", "detailed"] as const;
export type ResponseProfile = typeof RESPONSE_PROFILES[number];

export type BotRuntimeSettings = {
  autoReply: boolean;
  testOnly: boolean;
  responseProfile: ResponseProfile;
  maxOutputTokens: number;
  dailyTokenLimitPerUser: number;
  dailyTokenLimitGlobal: number;
};

export type BotControlStatus = BotRuntimeSettings & {
  botInstanceId: string;
  mode: "automatic" | "manual" | "test_only";
  updatedAt: string;
  persistence: "database" | "memory";
};

export type BotControlOverview = {
  control: BotControlStatus;
  health: HealthReport;
  today: KpiResponse | null;
};

export type BotControlUpdate = Partial<BotRuntimeSettings>;

export type BotControlStore = {
  get(botInstanceId: string): Promise<StoredBotControlState | null>;
  save(botInstanceId: string, settings: StoredBotControlSettings): Promise<StoredBotControlState>;
};

function defaultSettings(autoReply: boolean): BotRuntimeSettings {
  return {
    autoReply,
    testOnly: false,
    responseProfile: "standard",
    maxOutputTokens: Math.max(env.agent.maxOutputTokens, 2_048),
    dailyTokenLimitPerUser: env.agent.dailyTokenLimitPerUser,
    dailyTokenLimitGlobal: 0
  };
}

function toRuntimeSettings(stored: StoredBotControlState): BotRuntimeSettings {
  return {
    autoReply: stored.autoReply,
    testOnly: stored.testOnly,
    responseProfile: stored.responseProfile,
    maxOutputTokens: stored.maxOutputTokens,
    dailyTokenLimitPerUser: stored.dailyTokenLimitPerUser,
    dailyTokenLimitGlobal: stored.dailyTokenLimitGlobal
  };
}

function todayInTimezone(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export class BotControlService {
  private settings: BotRuntimeSettings;
  private updatedAt: Date;
  private persistenceAvailable = true;

  constructor(
    initialAutoReply: boolean,
    private readonly store: BotControlStore = botControlRepository,
    private readonly botInstanceId = env.bot.instanceId
  ) {
    this.settings = defaultSettings(initialAutoReply);
    this.updatedAt = new Date();
  }

  async getStatus(): Promise<BotControlStatus> {
    if (this.persistenceAvailable) {
      try {
        const stored = await this.store.get(this.botInstanceId);
        if (stored) {
          this.settings = toRuntimeSettings(stored);
          this.updatedAt = new Date(stored.updatedAt);
          return this.toStatus();
        }

        const saved = await this.store.save(this.botInstanceId, this.settings);
        this.updatedAt = new Date(saved.updatedAt);
      } catch (error) {
        this.disablePersistence(error);
      }
    }

    return this.toStatus();
  }

  async setAutoReply(autoReply: boolean): Promise<BotControlStatus> {
    return this.setSettings({ autoReply });
  }

  async setSettings(update: BotControlUpdate): Promise<BotControlStatus> {
    this.settings = { ...this.settings, ...update };
    this.updatedAt = new Date();

    if (this.persistenceAvailable) {
      try {
        const saved = await this.store.save(this.botInstanceId, this.settings);
        this.settings = toRuntimeSettings(saved);
        this.updatedAt = new Date(saved.updatedAt);
      } catch (error) {
        this.disablePersistence(error);
      }
    }

    return this.toStatus();
  }

  async getRuntimeSettings(): Promise<BotRuntimeSettings> {
    const status = await this.getStatus();
    return {
      autoReply: status.autoReply,
      testOnly: status.testOnly,
      responseProfile: status.responseProfile,
      maxOutputTokens: status.maxOutputTokens,
      dailyTokenLimitPerUser: status.dailyTokenLimitPerUser,
      dailyTokenLimitGlobal: status.dailyTokenLimitGlobal
    };
  }

  async getOverview(): Promise<BotControlOverview> {
    const [control, health] = await Promise.all([this.getStatus(), healthService.getReport()]);
    let today: KpiResponse | null = null;

    if (health.database === "connected") {
      try {
        const date = todayInTimezone(new Date(), env.agent.timezone);
        today = await adminRepository.getKpis({ from: date, to: date, timezone: env.agent.timezone });
      } catch (error) {
        logger.warn("Unable to load bot-control daily metrics");
        logger.error("Bot-control daily metrics failed", error);
      }
    }

    return { control, health, today };
  }

  private toStatus(): BotControlStatus {
    return {
      botInstanceId: this.botInstanceId,
      ...this.settings,
      mode: this.settings.testOnly
        ? "test_only"
        : this.settings.autoReply
          ? "automatic"
          : "manual",
      updatedAt: this.updatedAt.toISOString(),
      persistence: this.persistenceAvailable ? "database" : "memory"
    };
  }

  private disablePersistence(error: unknown): void {
    if (this.persistenceAvailable) {
      logger.warn("Bot control is using memory because the database migration is unavailable");
      logger.error("Bot control database access failed", error);
    }
    this.persistenceAvailable = false;
  }
}

export const botControlService = new BotControlService(env.teams.autoReply);
