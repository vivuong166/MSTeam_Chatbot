import { By, Key, type WebDriver } from "selenium-webdriver";
import { teamsSelectors } from "./selectors";

export type TeamsMessage = {
  messageId: string | null;
  senderId: string;
  text: string;
  direction: "external" | "self";
};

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
        const senderId = direction === "self" ? "manual_operator" : await this.getSenderId(messageId);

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
      await inputBox.sendKeys(reply);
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

  private async getSenderId(messageId: string | null): Promise<string> {
    if (!messageId) {
      return "teams:unknown";
    }

    try {
      const author = await this.driver.findElement(By.id(`author-${messageId}`));
      const stableId = await this.readStableSenderId(author);
      if (stableId) {
        return `teams:${stableId}`;
      }

      const displayName = (await author.getText()).trim();
      return displayName ? `teams-display:${displayName}` : "teams:unknown";
    } catch {
      return "teams:unknown";
    }
  }

  private async readStableSenderId(author: import("selenium-webdriver").WebElement): Promise<string | null> {
    for (const attribute of ["data-user-id", "data-userid", "data-person-id", "data-aad-object-id"]) {
      const value = (await author.getAttribute(attribute))?.trim();
      if (value) {
        return value;
      }
    }

    return null;
  }
}
