import { By, Key, type WebDriver } from "selenium-webdriver";
import { teamsSelectors } from "./selectors";

export type TeamsMessage = {
  messageId: string | null;
  senderId: string | null;
  text: string;
  direction: "external" | "self";
};

/** The same message ID from two local test senders is not the same message. */
export function seleniumDeduplicationKey(message: TeamsMessage): string {
  return JSON.stringify([message.direction, message.senderId, message.messageId || message.text]);
}

export class TeamsAdapterError extends Error {
  constructor(
    public readonly code: "TEAMS_SELECTOR_UNAVAILABLE" | "TEAMS_COMPOSER_UNAVAILABLE" | "TEAMS_RECONNECT_FAILED",
    message: string,
    public readonly cause?: unknown
  ) {
    super(message);
    this.name = "TeamsAdapterError";
  }
}

export class TeamsWebAdapter {
  constructor(private readonly driver: WebDriver) {}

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
      await inputBox.sendKeys(Key.RETURN);
    } catch (error) {
      throw new TeamsAdapterError(
        "TEAMS_COMPOSER_UNAVAILABLE",
        "Không tìm thấy ô soạn tin Teams; selector có thể đã thay đổi",
        error
      );
    }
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
      const stableId = await this.readStableSenderId(author);
      if (stableId) {
        return `teams:${stableId}`;
      }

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
