import type { AiReplySource } from "../domain/aiReply";
import { env } from "../config/env";

type AgentApiSuccessBody = {
  reply?: unknown;
  requestId?: unknown;
  deduplicated?: unknown;
  understandingReason?: unknown;
};

type AgentApiErrorBody = {
  error?: {
    code?: unknown;
  };
  requestId?: unknown;
};

export type AgentReplyInput = {
  source: AiReplySource;
  userKey: string;
  messageId: string | null;
  text: string;
};

export type AgentReply = {
  reply: string;
  requestId: string;
  deduplicated: boolean;
  understandingReason?: string;
};

export type BotControlStatus = {
  botInstanceId: string;
  autoReply: boolean;
  testOnly: boolean;
  mode: "automatic" | "manual" | "test_only";
  updatedAt: string;
};

export type ManualTranscriptInput = {
  userKey: string;
  role: "user" | "assistant";
  messageId: string | null;
  text: string;
};

export class AgentApiError extends Error {
  constructor(message: string, public readonly requestId?: string) {
    super(message);
    this.name = "AgentApiError";
  }
}

function getRequestId(data: unknown): string | undefined {
  if (!data || typeof data !== "object") {
    return undefined;
  }

  const requestId = (data as AgentApiSuccessBody | AgentApiErrorBody).requestId;
  return typeof requestId === "string" ? requestId : undefined;
}

export class AgentApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number
  ) {
    let parsed: URL;
    try { parsed = new URL(baseUrl); } catch { throw new AgentApiError("Selenium Agent API URL must be local"); }
    if (!["http:", "https:"].includes(parsed.protocol) ||
        !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname.toLowerCase()) ||
        parsed.username || parsed.password) {
      throw new AgentApiError("Selenium Agent API URL must be local");
    }
  }

  async reply(input: AgentReplyInput): Promise<AgentReply> {
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}/ai/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: input.source,
          userKey: input.userKey,
          ...(input.messageId ? { messageId: input.messageId } : {}),
          text: input.text
        }),
        signal: abortController.signal
      });

      const data: unknown = await response.json().catch(() => undefined);
      const requestId = getRequestId(data);

      if (!response.ok) {
        const errorCode =
          data &&
          typeof data === "object" &&
          typeof (data as AgentApiErrorBody).error?.code === "string"
            ? (data as AgentApiErrorBody).error?.code
            : "UNKNOWN_ERROR";

        throw new AgentApiError(
          `API xử lý tin trả lỗi HTTP ${response.status} (${errorCode})`,
          requestId
        );
      }

      const success = data as AgentApiSuccessBody | undefined;
      if (
        typeof success?.reply !== "string" ||
        typeof success.requestId !== "string" ||
        typeof success.deduplicated !== "boolean"
      ) {
        throw new AgentApiError("API xử lý tin trả dữ liệu không hợp lệ", requestId);
      }

      return {
        reply: success.reply,
        requestId: success.requestId,
        deduplicated: success.deduplicated,
        ...(typeof success.understandingReason === "string" ? { understandingReason: success.understandingReason } : {})
      };
    } catch (error) {
      if (error instanceof AgentApiError) {
        throw error;
      }

      const message = error instanceof Error && error.name === "AbortError"
        ? "Hết thời gian chờ API xử lý tin"
        : "Không kết nối được API xử lý tin";
      throw new AgentApiError(message);
    } finally {
      clearTimeout(timeout);
    }
  }

  async getBotControlStatus(): Promise<BotControlStatus> {
    const response = await this.request("/bot-control/status", "GET");
    const data = response.data;

    if (
      !data ||
      typeof data !== "object" ||
      typeof (data as BotControlStatus).botInstanceId !== "string" ||
      typeof (data as BotControlStatus).autoReply !== "boolean" ||
      typeof (data as BotControlStatus).testOnly !== "boolean" ||
      ((data as BotControlStatus).mode !== "automatic" &&
        (data as BotControlStatus).mode !== "manual" &&
        (data as BotControlStatus).mode !== "test_only") ||
      typeof (data as BotControlStatus).updatedAt !== "string"
    ) {
      throw new AgentApiError("API quản lý bot trả dữ liệu không hợp lệ", response.requestId);
    }

    return data as BotControlStatus;
  }

  async recordManualTranscript(input: ManualTranscriptInput): Promise<void> {
    await this.request("/bot-control/transcript", "POST", {
      userKey: input.userKey,
      role: input.role,
      ...(input.messageId ? { messageId: input.messageId } : {}),
      text: input.text
    });
  }

  private async request(path: string, method: "GET" | "POST", body?: object): Promise<{ data: unknown; requestId?: string }> {
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), this.timeoutMs);

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { ...(body ? { "Content-Type": "application/json" } : {}),
          ...(env.admin.apiKey ? { "x-admin-api-key": env.admin.apiKey } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: abortController.signal
      });
      const data: unknown = await response.json().catch(() => undefined);
      const requestId = getRequestId(data);

      if (!response.ok) {
        throw new AgentApiError(`API quản lý bot trả lỗi HTTP ${response.status}`, requestId);
      }

      return { data, requestId };
    } catch (error) {
      if (error instanceof AgentApiError) {
        throw error;
      }

      const message = error instanceof Error && error.name === "AbortError"
        ? "Hết thời gian chờ API quản lý bot"
        : "Không kết nối được API quản lý bot";
      throw new AgentApiError(message);
    } finally {
      clearTimeout(timeout);
    }
  }
}
