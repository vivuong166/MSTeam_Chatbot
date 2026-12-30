import dotenv from "dotenv";

dotenv.config();

function readPort(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
    ? parsed
    : fallback;
}

function readPositiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function readNonNegativeInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function readBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return fallback;
}

const agentApiBaseUrl = (process.env.AGENT_API_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
const agentPublicBaseUrl = (
  process.env.AGENT_PUBLIC_BASE_URL || agentApiBaseUrl
).replace(/\/+$/, "");

export const env = {
  port: readPort(process.env.PORT, 3000),
  database: {
    connectionString: process.env.DATABASE_URL,
    user: process.env.DB_USER || "postgres",
    host: process.env.DB_HOST || "127.0.0.1",
    name: process.env.DB_NAME || "chatbot",
    password: process.env.DB_PASSWORD,
    port: readPort(process.env.DB_PORT, 8888)
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY,
    timeoutMs: readPositiveInteger(process.env.GEMINI_TIMEOUT_MS, 30_000),
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash"
  },
  agent: {
    maxOutputTokens: readPositiveInteger(process.env.AGENT_MAX_OUTPUT_TOKENS, 600),
    dailyTokenLimitPerUser: readPositiveInteger(
      process.env.AGENT_DAILY_TOKEN_LIMIT_PER_USER,
      20_000
    ),
    timezone: process.env.AGENT_TIMEZONE || "Asia/Ho_Chi_Minh"
  },
  toolhub: {
    baseUrl: (process.env.TOOLHUB_BASE_URL || "https://api.toolhub.app").replace(/\/+$/, ""),
    timeoutMs: readPositiveInteger(process.env.TOOLHUB_TIMEOUT_MS, 8_000),
    retryCount: readNonNegativeInteger(process.env.TOOLHUB_RETRY_COUNT, 1)
  },
  agentApi: {
    baseUrl: agentApiBaseUrl,
    publicBaseUrl: agentPublicBaseUrl,
    timeoutMs: Math.max(readPositiveInteger(process.env.AGENT_API_TIMEOUT_MS, 90_000),
      readPositiveInteger(process.env.GEMINI_TIMEOUT_MS, 30_000) * 2 + 30_000)
  },
  teams: {
    autoReply: process.env.TEAMS_AUTO_REPLY !== "false",
    anchorTargetSendEnabled: readBoolean(process.env.TEAMS_ANCHOR_TARGET_SEND_ENABLED, false),
    windowWidth: readPositiveInteger(process.env.TEAMS_WINDOW_WIDTH, 960),
    windowHeight: readPositiveInteger(process.env.TEAMS_WINDOW_HEIGHT, 900)
  },
  controlPanel: {
    url: process.env.CONTROL_PANEL_URL || `${agentApiBaseUrl}/sidebar/`
  },
  testConsole: {
    enabled: readBoolean(process.env.LOCAL_TEST_CONSOLE_ENABLED, process.env.NODE_ENV !== "production"),
    url: process.env.TEST_CONSOLE_URL || `${agentApiBaseUrl}/tester/`
  },
  admin: {
    apiKey: process.env.ADMIN_API_KEY
  },
  bot: {
    instanceId: process.env.BOT_INSTANCE_ID || "teams-local"
  }
} as const;
