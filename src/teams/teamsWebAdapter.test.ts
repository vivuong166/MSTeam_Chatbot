import assert from "node:assert/strict";
import test from "node:test";
import { Key, type WebDriver } from "selenium-webdriver";
import { seleniumDeduplicationKey, TeamsAdapterError, TeamsWebAdapter } from "./teamsWebAdapter";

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

test("does not use a display name as a sender identifier", async () => {
  let nameReads = 0;
  const driver = {
    async findElements() { return [message("mid-unknown", "Cây IT3030")]; },
    async findElement() { return { async getAttribute() { return null; }, async getText() { nameReads++; return "Cùng tên"; } }; }
  };
  const result = await new TeamsWebAdapter(driver as unknown as WebDriver).getLatestMessage();
  assert.equal(result?.senderId, null);
  assert.equal(nameReads, 0);
});

test("does not deduplicate messages from different test senders with the same ID", () => {
  const first = { messageId: "message-1", senderId: "teams:id-a", text: "same", direction: "external" as const };
  assert.notEqual(seleniumDeduplicationKey(first), seleniumDeduplicationKey({ ...first, senderId: "teams:id-b" }));
  assert.equal(seleniumDeduplicationKey(first), seleniumDeduplicationKey({ ...first }));
});

test("enters multiline text with Shift+Enter and sends once", async () => {
  const calls: string[][] = [];
  const input = { async click() {}, async sendKeys(...keys: string[]) { calls.push(keys); } };
  const driver = { async findElement() { return input; } };
  await new TeamsWebAdapter(driver as unknown as WebDriver).sendReply("Dòng đầu\r\n- Dòng hai\n\n- Dòng bốn");
  assert.equal(calls.filter(keys => keys.length === 1 && keys[0] === Key.chord(Key.SHIFT, Key.ENTER)).length, 3);
  assert.equal(calls.filter(keys => keys.length === 1 && keys[0] === Key.RETURN).length, 1);
  assert.deepEqual(calls.slice(-1), [[Key.RETURN]]);
  assert.ok(calls.some(keys => keys[0] === "Dòng đầu"));
  assert.ok(calls.some(keys => keys[0] === "- Dòng bốn"));
});
