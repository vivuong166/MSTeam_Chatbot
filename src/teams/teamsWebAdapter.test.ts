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

test("uses the complete author text with a numeric identifier for local conversation keys", async () => {
  const driver = {
    async findElements() { return [message("mid-unknown", "Cây IT3030")]; },
    async findElement() { return { async getAttribute() { return null; }, async getText() { return "  Nguyễn Văn A 20235663  "; } }; }
  };
  const result = await new TeamsWebAdapter(driver as unknown as WebDriver).getLatestMessage();
  assert.equal(result?.senderId, "teams-display:Nguyễn Văn A 20235663");
});

test("skips a display name lacking a numeric identifier", async () => {
  const driver = {
    async findElements() { return [message("mid-unknown", "Cây IT3030")]; },
    async findElement() { return { async getAttribute() { return null; }, async getText() { return "Cùng tên"; } }; }
  };
  const result = await new TeamsWebAdapter(driver as unknown as WebDriver).getLatestMessage();
  assert.equal(result?.senderId, null);
});

test("keeps the chosen display key when Teams also supplies an internal user ID", async () => {
  const driver = {
    async findElements() { return [message("m1", "hello")]; },
    async findElement() { return {
      async getAttribute(name: string) { return name === "data-user-id" ? "internal-user" : null; },
      async getText() { return "Nguyễn  Văn A 20235663"; }
    }; }
  };
  const result = await new TeamsWebAdapter(driver as unknown as WebDriver).getLatestMessage();
  assert.equal(result?.senderId, "teams-display:Nguyễn Văn A 20235663");
});

test("does not deduplicate messages from different test senders with the same ID", () => {
  const first = { messageId: "message-1", senderId: "teams:id-a", text: "same", direction: "external" as const };
  assert.notEqual(seleniumDeduplicationKey(first), seleniumDeduplicationKey({ ...first, senderId: "teams:id-b" }));
  assert.equal(seleniumDeduplicationKey(first), seleniumDeduplicationKey({ ...first }));
});

test("enters multiline text and clicks Send once, confirming a new outgoing message", async () => {
  const calls: string[][] = [];
  const text = "Dòng đầu\n- Dòng hai\n\n- Dòng bốn";
  let sent = false;
  let clicks = 0;
  const input = { async click() {}, async sendKeys(...keys: string[]) { calls.push(keys); } };
  const driver = { async findElement() { return input; },
    async executeScript(script: string) {
      if (script.includes("const buttons")) return [{ async click() { sent = true; clicks++; } }];
      return { draft: sent ? "" : text, messages: sent ? [{ id: "sent-1", text }] : [] };
    },
    async wait(check: () => Promise<boolean>) { assert.equal(await check(), true); }
  };
  await new TeamsWebAdapter(driver as unknown as WebDriver).sendReply("Dòng đầu\r\n- Dòng hai\n\n- Dòng bốn");
  assert.equal(calls.filter(keys => keys.length === 1 && keys[0] === Key.chord(Key.SHIFT, Key.ENTER)).length, 3);
  assert.equal(calls.filter(keys => keys.length === 1 && keys[0] === Key.RETURN).length, 0);
  assert.equal(clicks, 1);
  assert.ok(calls.some(keys => keys[0] === "Dòng đầu"));
  assert.ok(calls.some(keys => keys[0] === "- Dòng bốn"));
});

test("uses Ctrl+Enter once when the composer has no identifiable Send button", async () => {
  let sent = false;
  const calls: string[][] = [];
  const input = { async click() {}, async sendKeys(...keys: string[]) {
    calls.push(keys); if (keys[0] === Key.chord(Key.CONTROL, Key.RETURN)) sent = true;
  } };
  const driver = { async findElement() { return input; },
    async executeScript(script: string) {
      if (script.includes("const buttons")) return [];
      return { draft: sent ? "" : "reply", messages: sent ? [{ id: "new", text: "reply" }] : [] };
    }, async wait(check: () => Promise<boolean>) { assert.equal(await check(), true); }
  };
  await new TeamsWebAdapter(driver as unknown as WebDriver).sendReply("reply");
  assert.equal(calls.filter(keys => keys[0] === Key.chord(Key.CONTROL, Key.RETURN)).length, 1);
});

test("does not report success or retry when Send leaves the draft in the input", async () => {
  let clicks = 0;
  const input = { async click() {}, async sendKeys() {} };
  const driver = { async findElement() { return input; },
    async executeScript(script: string) {
      if (script.includes("const buttons")) return [{ async click() { clicks++; } }];
      return { draft: "reply", messages: [] };
    }, async wait(check: () => Promise<boolean>) { if (!await check()) throw new Error("timeout"); }
  };
  await assert.rejects(new TeamsWebAdapter(driver as unknown as WebDriver).sendReply("reply"),
    (error: unknown) => error instanceof TeamsAdapterError && error.code === "TEAMS_SEND_UNCONFIRMED");
  assert.equal(clicks, 1);
});

test("reads all rendered messages in order rather than only the latest", async () => {
  const driver = {
    async findElements() { return [message("m1", "first", "ChatMyMessage"), message("m2", "second", "ChatMyMessage")]; }
  };
  const visible = await new TeamsWebAdapter(driver as unknown as WebDriver).getVisibleMessages();
  assert.deepEqual(visible.map(item => item.messageId), ["m1", "m2"]);
});

test("refuses to send when the selected chat changes before Enter", async () => {
  let chatId = "chat-a";
  const keys: string[][] = [];
  const pane = { async getAttribute() { return chatId; } };
  const composer = { async click() {}, async sendKeys(...items: string[]) {
    keys.push(items);
    if (items.includes("reply")) chatId = "chat-b";
  } };
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement(by: { toString(): string }) { return by.toString().includes("chat-pane") ? pane : composer; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);
  const target = await adapter.captureChatTarget();
  assert.ok(target);
  await assert.rejects(adapter.sendReplyTo(target, "reply"), (error: unknown) =>
    error instanceof TeamsAdapterError && error.code === "TEAMS_COMPOSER_UNAVAILABLE");
  assert.equal(keys.some(items => items.includes(Key.RETURN)), false);
});

test("does not establish a send target when Teams exposes no stable chat ID", async () => {
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { return { async getAttribute() { return null; } }; }
  };
  assert.equal(await new TeamsWebAdapter(driver as unknown as WebDriver).captureChatTarget(), null);
});

test("accepts a chat ID from a message ancestor when the chat pane has no ID", async () => {
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { throw new Error("No chat pane ID"); },
    async executeScript() { return "thread-a"; }
  };
  assert.deepEqual(await new TeamsWebAdapter(driver as unknown as WebDriver).captureChatTarget(),
    { windowHandle: "tab-a", kind: "chat_id", chatId: "thread-a" });
});

test("message anchors identify the visible chat and block a switch before sending", async () => {
  let ids = ["a1", "a2", "a3", "a4"];
  const keys: string[][] = [];
  const composer = { async click() {}, async sendKeys(...items: string[]) {
    keys.push(items);
    if (items.includes("reply")) ids = ["b1", "b2", "b3", "b4"];
  } };
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { throw new Error("No chat pane ID"); },
    async executeScript(script: string) { return script.includes("return [...document.querySelectorAll") ? ids : null; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);
  const target = await adapter.captureChatTarget();
  assert.deepEqual(target, { windowHandle: "tab-a", kind: "message_anchors", messageIds: ["a1", "a2", "a3", "a4"] });
  // The fake composer is returned only after the target has been captured.
  driver.findElement = async () => composer as never;
  await assert.rejects(adapter.sendReplyTo(target!, "reply"), (error: unknown) =>
    error instanceof TeamsAdapterError && error.code === "TEAMS_COMPOSER_UNAVAILABLE");
  assert.equal(keys.some(items => items.includes(Key.RETURN)), false);
});

test("verifies all original anchors anywhere in visible messages and rejects missing anchors", async () => {
  let ids = ["a1", "a2", "a3", "a4"];
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { throw new Error("No chat pane ID"); },
    async executeScript(script: string) { return script.includes("return [...document.querySelectorAll") ? ids : null; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);
  const target = await adapter.captureChatTarget();
  assert.ok(target);
  ids = ["new", "a4", "a2", "a1", "a3"];
  assert.equal(await adapter.isSameChat(target), true);
  ids = ["a1", "a2", "a3", "different"];
  assert.equal(await adapter.isSameChat(target), false);
  ids = ["b1", "b2", "b3", "b4"];
  assert.equal(await adapter.isSameChat(target), false);
});

test("private chat remains verified after all old message nodes are replaced", async () => {
  let authors = ["Nguyễn Văn A 20235663"];
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { throw new Error("No chat pane ID"); },
    async executeScript(script: string) {
      return script.includes("const titleNode") ? { title: "Nguyễn Văn A 20235663", authors } : null;
    }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);
  const target = await adapter.captureChatTarget();
  assert.deepEqual(target, { windowHandle: "tab-a", kind: "private_chat", title: "Nguyễn Văn A 20235663" });
  authors = [];
  assert.equal(await adapter.isSameChat(target!), true);
  authors = ["Nguyễn Văn B 20239999"];
  assert.equal(await adapter.isSameChat(target!), false);
});

test("captures the newly opened private chat and recognizes the previous one on return", async () => {
  let title = "Nguyễn Văn A 20235663";
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { throw new Error("No chat pane ID"); },
    async executeScript(script: string) { return script.includes("const titleNode") ? { title, authors: [title] } : null; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);
  const first = await adapter.captureChatTarget();
  title = "Nguyễn Văn B 20235664";
  const second = await adapter.captureChatTarget();
  assert.notDeepEqual(first, second);
  assert.equal(await adapter.isSameChat(first!), false);
  assert.equal(await adapter.isSameChat(second!), true);
  title = "Nguyễn Văn A 20235663";
  assert.deepEqual(await adapter.captureChatTarget(), first);
});

test("private chat blocks Enter if the title changes while composing", async () => {
  let title = "Nguyễn Văn A 20235663";
  const keys: string[][] = [];
  const composer = { async click() {}, async sendKeys(...items: string[]) {
    keys.push(items);
    if (items.includes("reply")) title = "Nguyễn Văn B 20239999";
  } };
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { throw new Error("No chat pane ID"); },
    async executeScript(script: string) { return script.includes("const titleNode") ? { title, authors: [title] } : null; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);
  const target = await adapter.captureChatTarget();
  driver.findElement = async () => composer as never;
  await assert.rejects(adapter.sendReplyTo(target!, "reply"), TeamsAdapterError);
  assert.equal(keys.some(items => items.includes(Key.RETURN)), false);
});

test("private chat rejects mismatched message authors and names without an identifier", async () => {
  let title = "Nguyễn Văn A";
  const driver = {
    async getWindowHandle() { return "tab-a"; },
    async findElement() { return { async getAttribute() { return null; }, async getText() { return "Nguyễn Văn B 20239999"; } }; },
    async executeScript(script: string) { return script.includes("const titleNode") ? { title, authors: [title] } : null; }
  };
  const adapter = new TeamsWebAdapter(driver as unknown as WebDriver);
  assert.equal(await adapter.captureChatTarget(), null);
  title = "Nguyễn Văn A 20235663";
  const target = await adapter.captureChatTarget();
  assert.equal(await adapter.messageMatchesTarget(target!, { messageId: "m2", senderId: "teams-display:Nguyễn Văn B 20239999", text: "hello", direction: "external" }), false);
});

test("diagnostics fingerprint selected chat identifiers without logging their raw values", async () => {
  const driver = { async getCurrentUrl() { return "https://teams.microsoft.com/private-chat-token"; },
    async executeScript() { return { messageCount: 1, ancestors: [], messageIds: ["private-message-id"],
    selectedCandidates: [{ attrs: ["id", "data-tid"], tid: "chat-tree-item", role: "treeitem", id: "private-chat-id-Alice", dataInp: "private-id" }] }; } };
  const diagnostic = await new TeamsWebAdapter(driver as unknown as WebDriver).chatIdentityDiagnostics();
  assert.match(diagnostic, /chat-tree-item/);
  assert.match(diagnostic, /idHash/);
  assert.match(diagnostic, /urlHash/);
  assert.match(diagnostic, /messageIdHashes/);
  assert.doesNotMatch(diagnostic, /private-chat-id-Alice|private-id|private-chat-token|private-message-id/);
});
