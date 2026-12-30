import { By, Key, type WebDriver } from "selenium-webdriver";
import { createHmac, randomBytes } from "crypto";
import { teamsSelectors } from "./selectors";

const diagnosticKey = randomBytes(32);
const fingerprint = (value: unknown): string | undefined => typeof value === "string" && value.length
  ? createHmac("sha256", diagnosticKey).update(value).digest("hex").slice(0, 12) : undefined;

export type TeamsMessage = {
  messageId: string | null;
  senderId: string | null;
  text: string;
  direction: "external" | "self";
};
export type TeamsChatTarget = { windowHandle: string; kind: "chat_id"; chatId: string } |
  { windowHandle: string; kind: "private_chat"; title: string } |
  { windowHandle: string; kind: "message_anchors"; messageIds: string[] };

const normalizeDisplay = (value: string): string => value.normalize("NFC").replace(/\s+/g, " ").trim();

/** The same message ID from two local test senders is not the same message. */
export function seleniumDeduplicationKey(message: TeamsMessage): string {
  return JSON.stringify([message.direction, message.senderId, message.messageId || message.text]);
}

export class TeamsAdapterError extends Error {
  constructor(
    public readonly code: "TEAMS_SELECTOR_UNAVAILABLE" | "TEAMS_COMPOSER_UNAVAILABLE" | "TEAMS_RECONNECT_FAILED" | "TEAMS_SEND_UNCONFIRMED",
    message: string,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = "TeamsAdapterError";
  }
}

export class TeamsWebAdapter {
  constructor(private readonly driver: WebDriver) {}

  async captureChatTarget(): Promise<TeamsChatTarget | null> {
    try {
      let chatId: string | null = null;
      try {
        const pane = await this.driver.findElement(By.css(teamsSelectors.chatIdentity));
        chatId = await pane.getAttribute("data-chat-id");
      } catch { /* Teams may keep the chat ID on an ancestor of the message instead. */ }
      if (!chatId) chatId = await this.driver.executeScript<string | null>(`
        const message = document.querySelector('[data-tid="chat-pane-message"]');
        for (let node = message; node && node !== document.body; node = node.parentElement) {
          for (const name of ['data-chat-id', 'data-thread-id', 'data-conversation-id']) {
            const value = node.getAttribute(name);
            if (value) return value;
          }
        }
        return null;
      `);
      chatId = chatId?.trim() || null;
      const windowHandle = await this.driver.getWindowHandle();
      if (chatId && chatId.length <= 500 && !/[\u0000-\u001f\u007f]/.test(chatId))
        return { windowHandle, kind: "chat_id", chatId };
      const privateChat = await this.readPrivateChat();
      if (privateChat && privateChat.authors.every(author => author === privateChat.title))
        return { windowHandle, kind: "private_chat", title: privateChat.title };
      const messageIds = await this.driver.executeScript<string[]>(`
        return [...document.querySelectorAll('[data-tid="chat-pane-message"][data-mid]')]
          .slice(0, 4).map(node => node.getAttribute('data-mid')).filter(Boolean);
      `);
      if (!Array.isArray(messageIds) || messageIds.length !== 4 || new Set(messageIds).size !== 4 ||
          messageIds.some(id => typeof id !== "string" || id.length > 500 || /[\u0000-\u001f\u007f]/.test(id))) return null;
      return { windowHandle, kind: "message_anchors", messageIds };
    } catch { return null; }
  }

  async isSameChat(target: TeamsChatTarget): Promise<boolean> {
    if (target.kind === "private_chat") {
      try {
        if (await this.driver.getWindowHandle() !== target.windowHandle) return false;
        const current = await this.readPrivateChat();
        return !!current && current.title === target.title && current.authors.every(author => author === target.title);
      } catch { return false; }
    }
    if (target.kind === "message_anchors") {
      try {
        if (await this.driver.getWindowHandle() !== target.windowHandle) return false;
        const ids = await this.driver.executeScript<string[]>(`
          return [...document.querySelectorAll('[data-tid="chat-pane-message"][data-mid]')]
            .map(node => node.getAttribute('data-mid')).filter(Boolean);
        `);
        return Array.isArray(ids) && target.messageIds.length === 4 &&
          new Set(target.messageIds).size === 4 && target.messageIds.every(id => ids.includes(id));
      } catch { return false; }
    }
    const current = await this.captureChatTarget();
    if (!current || current.windowHandle !== target.windowHandle || current.kind !== target.kind) return false;
    return current.kind === "chat_id" && current.chatId === target.chatId;
  }

  private async readPrivateChat(): Promise<{ title: string; authors: string[] } | null> {
    try {
      const snapshot = await this.driver.executeScript<{ title?: unknown; authors?: unknown }>(`
        const titleNode = document.querySelector('[data-tid="chat-title"]');
        if (!titleNode) return null;
        const authors = [...document.querySelectorAll('[data-tid="chat-pane-message"][data-mid]')]
          .filter(node => !String(node.className).includes('ChatMyMessage'))
          .map(node => document.getElementById('author-' + node.getAttribute('data-mid')))
          .filter(Boolean).map(node => node.innerText || '').filter(text => text.trim());
        return { title: titleNode.innerText || '', authors };
      `);
      if (!snapshot || typeof snapshot.title !== "string" || !Array.isArray(snapshot.authors) ||
          !snapshot.authors.every(author => typeof author === "string")) return null;
      const title = normalizeDisplay(snapshot.title);
      if (title.length > 480 || !/\p{L}/u.test(title) || !/\p{N}/u.test(title) || /[\u0000-\u001f\u007f]/.test(title)) return null;
      return { title, authors: snapshot.authors.map(author => normalizeDisplay(author as string)) };
    } catch { return null; }
  }

  async messageMatchesTarget(target: TeamsChatTarget, message: TeamsMessage): Promise<boolean> {
    if (target.kind !== "private_chat" || message.direction === "self") return true;
    if (!message.messageId || !message.senderId) return false;
    try {
      const author = await this.driver.findElement(By.id(`author-${message.messageId}`));
      return normalizeDisplay(await author.getText()) === target.title;
    } catch { return false; }
  }

  /** Counts only; no message identifiers or message contents leave this diagnostic. */
  async anchorDiagnostics(target: TeamsChatTarget): Promise<string> {
    if (target.kind !== "message_anchors") return "not-anchor-target";
    try {
      const sameWindow = await this.driver.getWindowHandle() === target.windowHandle;
      const ids = await this.driver.executeScript<string[]>(`
        return [...document.querySelectorAll('[data-tid="chat-pane-message"][data-mid]')]
          .map(node => node.getAttribute('data-mid')).filter(Boolean);
      `);
      if (!Array.isArray(ids)) return "diagnostic-unavailable";
      return JSON.stringify({ sameWindow, visibleMessages: ids.length,
        originalAnchors: target.messageIds.length, matchedAnchors: target.messageIds.filter(id => ids.includes(id)).length });
    } catch { return "diagnostic-unavailable"; }
  }

  /** Structural diagnostics only: no chat title, sender, URL value or message text. */
  async chatIdentityDiagnostics(): Promise<string> {
    try {
      const result = await this.driver.executeScript<unknown>(`
        const attributes = node => node ? [...node.attributes].map(item => item.name)
          .filter(name => name === 'id' || name === 'href' || name.startsWith('data-') || name.startsWith('aria-')).slice(0, 20) : [];
        const message = document.querySelector('[data-tid="chat-pane-message"]');
        const ancestors = [];
        for (let node = message, depth = 0; node && depth < 7; node = node.parentElement, depth++) {
          ancestors.push({ tag: node.tagName.toLowerCase(), attrs: attributes(node) });
        }
        const title = document.querySelector('[data-tid="chat-title"]');
        const selected = document.querySelector('[aria-selected="true"], [aria-current="page"]');
        const selectedCandidates = [...document.querySelectorAll('[aria-selected="true"], [aria-current="page"]')]
          .slice(0, 6).map(node => ({ attrs: attributes(node), tid: node.getAttribute('data-tid'),
            role: node.getAttribute('role'), id: node.getAttribute('id'), dataInp: node.getAttribute('data-inp') }));
        const messageIds = [...document.querySelectorAll('[data-tid="chat-pane-message"][data-mid]')]
          .slice(0, 4).map(node => node.getAttribute('data-mid')).filter(Boolean);
        return { messageCount: document.querySelectorAll('[data-tid="chat-pane-message"]').length,
          ancestors, titleAttrs: attributes(title), selectedAttrs: attributes(selected), selectedCandidates, messageIds };
      `);
      const value = result as { messageIds?: string[]; selectedCandidates?: Array<{ attrs?: string[]; tid?: string | null; role?: string | null;
        id?: string | null; dataInp?: string | null }> } & Record<string, unknown>;
      const { messageIds, ...withoutMessageIds } = value;
      const safe = { ...withoutMessageIds, messageIdHashes: messageIds?.map(fingerprint),
        selectedCandidates: value.selectedCandidates?.map(item => ({ attrs: item.attrs,
        tid: item.tid && /^[a-z-]{1,60}$/.test(item.tid) ? item.tid : undefined,
        role: item.role && /^[a-z-]{1,30}$/.test(item.role) ? item.role : undefined,
        idHash: fingerprint(item.id), dataInpHash: fingerprint(item.dataInp) })) };
      const urlHash = fingerprint(await this.driver.getCurrentUrl().catch(() => null));
      return JSON.stringify({ ...safe, urlHash }).slice(0, 2200);
    } catch { return "diagnostic-unavailable"; }
  }

  /** Only report DOM structure; never report message text, names, IDs or attribute values. */
  async senderIdentityDiagnostics(messageId: string | null): Promise<string> {
    try {
      const structure = await this.driver.executeScript<unknown>(`
        const mid = arguments[0];
        const message = mid ? [...document.querySelectorAll('[data-tid="chat-pane-message"][data-mid]')]
          .find(node => node.getAttribute('data-mid') === mid) : null;
        const author = mid ? document.getElementById('author-' + mid) : null;
        const describe = node => node ? { tag: node.tagName.toLowerCase(),
          attrs: [...node.attributes].map(attr => attr.name)
            .filter(name => name === 'id' || name === 'role' || name.startsWith('data-') || name.startsWith('aria-')).slice(0, 25) } : null;
        return { hasMessageId: Boolean(mid), messageFound: Boolean(message), authorFound: Boolean(author),
          message: describe(message), author: describe(author),
          authorChildren: author ? [...author.querySelectorAll('*')].slice(0, 8).map(describe) : [],
          messageCandidates: message ? [...message.querySelectorAll('[data-user-id], [data-userid], [data-person-id], [data-aad-object-id], [data-tid*="author"]')]
            .slice(0, 8).map(describe) : [] };
      `, messageId);
      return JSON.stringify(structure).slice(0, 2000);
    } catch { return "diagnostic-unavailable"; }
  }

  /** Return all currently rendered messages in DOM order; virtualization may omit older ones. */
  async getVisibleMessages(): Promise<TeamsMessage[]> {
    let messages;
    try { messages = await this.driver.findElements(By.css(teamsSelectors.chatMessage)); }
    catch (error) { throw new TeamsAdapterError("TEAMS_SELECTOR_UNAVAILABLE", "Không tìm thấy vùng tin nhắn Teams", error); }
    const result: TeamsMessage[] = [];
    for (const message of messages) {
      try {
        const className = (await message.getAttribute("class")) || "";
        const content = await message.findElement(By.css(teamsSelectors.messageContent));
        const text = (await content.getText()).trim();
        if (!text) continue;
        const messageId = await message.getAttribute("data-mid");
        const direction = className.includes("ChatMyMessage") ? "self" : "external";
        const senderId = direction === "self" ? null : await this.getSenderId(messageId);
        result.push({ messageId, senderId, text, direction });
      } catch { /* DOM changed while reading this message. */ }
    }
    return result;
  }

  async getLatestMessage(): Promise<TeamsMessage | null> {
    let messages;
    try {
      messages = await this.driver.findElements(By.css(teamsSelectors.chatMessage));
    } catch (error) {
      throw new TeamsAdapterError(
        "TEAMS_SELECTOR_UNAVAILABLE",
        "Không tìm thấy vùng tin nhắn Teams; selector có thể đã thay đổi",
        error
      );
    }

    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      try {
        const className = (await message.getAttribute("class")) || "";
        const content = await message.findElement(By.css(teamsSelectors.messageContent));
        const text = (await content.getText()).trim();
        if (!text) {
          continue;
        }

        const messageId = await message.getAttribute("data-mid");
        const direction = className.includes("ChatMyMessage") ? "self" : "external";
        const senderId = direction === "self" ? null : await this.getSenderId(messageId);

        return { messageId, senderId, text, direction };
      } catch {
        // Teams có thể render lại DOM trong khi đang đọc; thử message kế tiếp thay vì dừng bot.
        continue;
      }
    }

    return null;
  }

  async getLatestExternalMessage(): Promise<TeamsMessage | null> {
    const message = await this.getLatestMessage();
    return message?.direction === "external" ? message : null;
  }

  async sendReply(reply: string): Promise<void> {
    return this.writeReply(reply);
  }

  async sendReplyTo(target: TeamsChatTarget, reply: string): Promise<void> {
    if (!await this.isSameChat(target)) throw new TeamsAdapterError("TEAMS_COMPOSER_UNAVAILABLE", "Không xác minh được chat gốc trước khi gửi");
    return this.writeReply(reply, target);
  }

  private async writeReply(reply: string, target?: TeamsChatTarget): Promise<void> {
    try {
      const inputBox = await this.driver.findElement(By.css(teamsSelectors.composer));

      await inputBox.click();
      await inputBox.sendKeys(Key.CONTROL, "a");
      await inputBox.sendKeys(Key.DELETE);
      const lines = reply.replace(/\r\n?/g, "\n").split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (i) await inputBox.sendKeys(Key.chord(Key.SHIFT, Key.ENTER));
        if (lines[i]) await inputBox.sendKeys(lines[i]);
      }
      if (target && !await this.isSameChat(target)) throw new Error("Chat changed before send");
      const before = await this.deliverySnapshot(inputBox);
      const normalize = (text: string) => text.normalize("NFC").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
      const expected = normalize(before.draft);
      if (!expected) throw new Error("Ô soạn tin chưa có nội dung để gửi");
      const previousIds = new Set(before.messages.map(message => message.id));
      // Select a visible, enabled send action in the same composer area. Never
      // assume Enter sends: expanded Teams editors use it for new paragraphs.
      const buttons = await this.driver.executeScript<import("selenium-webdriver").WebElement[]>(`
        const editor = arguments[0];
        for (let node = editor.parentElement, depth = 0; node && depth < 8; node = node.parentElement, depth++) {
          const buttons = [...node.querySelectorAll('button, [role="button"]')].filter(button => {
            const label = (button.getAttribute('aria-label') || button.getAttribute('title') || button.innerText || '').trim();
            return /^(?:Send|Gửi)(?:\\s+(?:message|tin nhắn))?(?:\\s*\\([^)]*\\))?$/i.test(label) &&
              button.getClientRects().length > 0 && !button.disabled && button.getAttribute('aria-disabled') !== 'true';
          });
          if (buttons.length) return buttons;
        }
        return [];
      `, inputBox);
      if (target && !await this.isSameChat(target)) throw new Error("Chat changed before send");
      if (Array.isArray(buttons) && buttons.length === 1) await buttons[0]!.click();
      else if (Array.isArray(buttons) && buttons.length === 0) await inputBox.sendKeys(Key.chord(Key.CONTROL, Key.RETURN));
      else throw new Error("Có nhiều nút gửi, chưa xác định được đúng nút của ô soạn");
      try {
        await this.driver.wait(async () => {
          if (target && !await this.isSameChat(target)) return false;
          const after = await this.deliverySnapshot(inputBox);
          return !normalize(after.draft) && after.messages.some(message =>
            !previousIds.has(message.id) && normalize(message.text) === expected);
        }, 10_000);
      } catch {
        throw new TeamsAdapterError("TEAMS_SEND_UNCONFIRMED", "Chưa xác nhận được tin đã rời ô soạn và xuất hiện trong hội thoại. Bot không gửi lại để tránh trùng tin; hãy kiểm tra Teams.");
      }
    } catch (error) {
      if (error instanceof TeamsAdapterError) throw error;
      throw new TeamsAdapterError(
        "TEAMS_COMPOSER_UNAVAILABLE",
        "Không tìm thấy ô soạn tin Teams; selector có thể đã thay đổi",
        error
      );
    }
  }

  private async deliverySnapshot(editor: import("selenium-webdriver").WebElement): Promise<{ draft: string; messages: { id: string; text: string }[] }> {
    return this.driver.executeScript(`
      const editor = arguments[0];
      const current = editor.isConnected ? editor : document.querySelector('[contenteditable="true"]');
      return { draft: current ? current.innerText || '' : 'editor-unavailable',
        messages: [...document.querySelectorAll('[data-tid="chat-pane-message"][data-mid]')]
          .filter(node => String(node.className).includes('ChatMyMessage'))
          .map(node => ({ id: node.getAttribute('data-mid'),
            text: (node.querySelector('[data-message-content], [id^="content-"]') || node).innerText || '' })) };
    `, editor);
  }

  async reconnect(): Promise<void> {
    try {
      await this.driver.navigate().refresh();
    } catch (error) {
      throw new TeamsAdapterError(
        "TEAMS_RECONNECT_FAILED",
        "Không thể refresh phiên Teams để kết nối lại",
        error
      );
    }
  }

  private async getSenderId(messageId: string | null): Promise<string | null> {
    if (!messageId) {
      return null;
    }

    try {
      const author = await this.driver.findElement(By.id(`author-${messageId}`));
      // Local test identity: retain the complete author text only when it includes
      // both a name and a numeric identifier. This is not a verified Teams identity.
      const display = normalizeDisplay(await author.getText());
      if (display.length <= 480 && /\p{L}/u.test(display) && /\p{N}/u.test(display) &&
          !/[\u0000-\u001f\u007f]/.test(display)) return `teams-display:${display}`;
      const stableId = await this.readStableSenderId(author);
      if (stableId) return `teams:${stableId}`;
      return null;
    } catch {
      return null;
    }
  }

  private async readStableSenderId(author: import("selenium-webdriver").WebElement): Promise<string | null> {
    for (const attribute of ["data-user-id", "data-userid", "data-person-id", "data-aad-object-id"]) {
      const value = (await author.getAttribute(attribute))?.trim();
      if (value && value.length <= 500 && !/[\u0000-\u001f\u007f]/.test(value) && !/^(?:unknown|null|undefined)$/i.test(value)) {
        return value;
      }
    }

    return null;
  }
}
