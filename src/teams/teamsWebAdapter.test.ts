import assert from "node:assert/strict";
import test from "node:test";
import type { WebDriver } from "selenium-webdriver";
import { TeamsAdapterError, TeamsWebAdapter } from "./teamsWebAdapter";

type FakeMessage = {
  getAttribute(name: string): Promise<string | null>;
  findElement(): Promise<{ getText(): Promise<string> }>;
};

function message(id: string, text: string, className = "", unreadable = false): FakeMessage {
  return {
    async getAttribute(name: string) {
      if (name === "data-mid") {
        return id;
      }
      if (name === "class") {
        return className;
      }
      return null;
    },
    async findElement() {
      if (unreadable) {
        throw new Error("DOM was replaced");
      }
      return { async getText() { return text; } };
    }
  };
}

test("skips a stale Teams message and reads the next valid external message", async () => {
  const author = {
    async getAttribute(name: string) {
      return name === "data-aad-object-id" ? "aad-user-1" : null;
    },
    async getText() { return "Người dùng"; }
  };
  const driver = {
    async findElements() {
      return [message("mid-valid", "Cây IT3030"), message("mid-stale", "ignored", "", true)];
    },
    async findElement() { return author; },
    navigate() { return { async refresh() {} }; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);

  const result = await adapter.getLatestMessage();

  assert.deepEqual(result, {
    messageId: "mid-valid",
    senderId: "teams:aad-user-1",
    text: "Cây IT3030",
    direction: "external"
  });
});

test("reports a clear selector error when the chat pane cannot be read", async () => {
  const driver = {
    async findElements() { throw new Error("selector missing"); },
    navigate() { return { async refresh() {} }; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);

  await assert.rejects(adapter.getLatestMessage(), (error: unknown) =>
    error instanceof TeamsAdapterError && error.code === "TEAMS_SELECTOR_UNAVAILABLE"
  );
});

test("refreshes the Teams session during reconnect", async () => {
  let refreshes = 0;
  const driver = {
    async findElements() { return []; },
    navigate() {
      return { async refresh() { refreshes += 1; } };
    }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);

  await adapter.reconnect();

  assert.equal(refreshes, 1);
});
