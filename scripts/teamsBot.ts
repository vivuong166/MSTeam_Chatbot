import { env } from "../src/config/env";
import { AgentApiClient, AgentApiError } from "../src/teams/agentApiClient";
import { seleniumDeduplicationKey, TeamsAdapterError, TeamsWebAdapter, type TeamsChatTarget } from "../src/teams/teamsWebAdapter";
import { logger } from "../src/utils/logger";
import { Builder } from "selenium-webdriver";

const POLL_INTERVAL_MS = 2_000;
const REPLY_WAIT_MS = 4_000;
const LOGIN_WAIT_MS = 30_000;
const BOT_REPLY_MEMORY_MS = 120_000;
const RECONNECT_AFTER_CONSECUTIVE_FAILURES = 3;

function consumeBotReply(
  expectedReplies: Map<string, number>,
  text: string
): boolean {
  const sentAt = expectedReplies.get(text);
  if (!sentAt) {
    return false;
  }

  expectedReplies.delete(text);
  return Date.now() - sentAt <= BOT_REPLY_MEMORY_MS;
}

async function startBot() {
  logger.info("Đã khởi động bot Teams bằng Selenium");

  const driver = await new Builder().forBrowser("chrome").build();
  const teams = new TeamsWebAdapter(driver);
  const agentApi = new AgentApiClient(
    env.agentApi.baseUrl,
    env.agentApi.timeoutMs
  );
  const seenMessages = new Set<string>();
  const seen = (key: string): boolean => {
    if (seenMessages.has(key)) return true;
    seenMessages.add(key);
    if (seenMessages.size > 5_000) seenMessages.delete(seenMessages.values().next().value!);
    return false;
  };
  const expectedBotReplies = new Map<string, number>();
  const observedChats = new Set<string>();
  let consecutiveFailures = 0;
  let lastChatDiagnostic = "";
  let anchorModeNoticeShown = false;
  let anchorTestChatKey: string | null = null;
  let anchorTestTarget: TeamsChatTarget | null = null;
  let otherAnchorNoticeShown = false;
  let unreadableChatKey: string | null = null;
  let lastActiveChatKey: string | null = null;

  try {
    await driver.get("https://teams.microsoft.com");
    const teamsTabHandle = await driver.getWindowHandle();
    await driver.manage().window().setRect({
      x: 0,
      y: 0,
      width: env.teams.windowWidth,
      height: env.teams.windowHeight
    });

    try {
      await driver.switchTo().newWindow("tab");
      await driver.get(env.controlPanel.url);
      await driver.switchTo().window(teamsTabHandle);
      logger.info(`Đã mở trang quản lý: ${env.controlPanel.url}`);
    } catch (error) {
      await driver.switchTo().window(teamsTabHandle);
      logger.error("Không mở được trang quản lý", error);
    }

    if (env.testConsole.enabled) {
      try {
        await driver.switchTo().newWindow("tab");
        await driver.get(env.testConsole.url);
        await driver.switchTo().window(teamsTabHandle);
        logger.info(`Đã mở trang thử chatbot: ${env.testConsole.url}`);
      } catch (error) {
        await driver.switchTo().window(teamsTabHandle);
        logger.error("Không mở được trang thử chatbot", error);
      }
    }

    logger.info("Đang chờ 30 giây để bạn đăng nhập Teams và mở chat; nếu đăng nhập lâu hơn, bot sẽ tiếp tục chờ.");
    await driver.sleep(LOGIN_WAIT_MS);

    logger.info("Bot đang theo dõi chat Teams đang mở");

    while (true) {
      try {
        const candidate = await teams.captureChatTarget();
        const target: TeamsChatTarget | null = candidate?.kind === "message_anchors" && anchorTestTarget ? anchorTestTarget : candidate;
        if (!target) {
          const diagnostic = await teams.chatIdentityDiagnostics();
          let signature = diagnostic;
          try {
            const parsed = JSON.parse(diagnostic) as Record<string, unknown>;
            const { messageCount: _count, ...stable } = parsed;
            signature = JSON.stringify(stable);
          } catch { /* retain diagnostic text */ }
          if (signature !== lastChatDiagnostic) {
            let messageCount = -1;
            try { messageCount = (JSON.parse(diagnostic) as { messageCount?: number }).messageCount ?? -1; } catch { /* retain unknown */ }
            if (messageCount === 0) logger.info("Đang chờ đăng nhập Teams hoặc mở chat có tin nhắn");
            else logger.warn(`Chưa nhận diện được chat; đang chờ Teams tải xong. Cấu trúc: ${diagnostic}`);
            lastChatDiagnostic = signature;
          }
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        const targetKey = target.kind === "chat_id" ? `chat:${target.chatId}` : target.kind === "private_chat"
          ? `private:${target.title}` : `anchors:${JSON.stringify(target.messageIds)}`;
        if (target.kind === "message_anchors" && !env.teams.anchorTargetSendEnabled) {
          if (!anchorModeNoticeShown) {
            logger.warn("Không đọc được tiêu đề chat kèm mã sinh viên; chế độ dự phòng dùng mốc tin đang tắt. Kiểm tra chat riêng đang mở.");
            anchorModeNoticeShown = true;
          }
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        if (target.kind === "message_anchors" && anchorTestTarget && !await teams.isSameChat(anchorTestTarget)) {
          if (!otherAnchorNoticeShown) {
            const diagnostic = await teams.anchorDiagnostics(anchorTestTarget);
            logger.warn(`Chế độ mốc tin chưa đối chiếu được chat gốc; đang chờ. Chi tiết: ${diagnostic}`);
            otherAnchorNoticeShown = true;
          }
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        otherAnchorNoticeShown = false;
        const visible = await teams.getVisibleMessages();
        if (!await teams.isSameChat(target)) {
          logger.warn("Chat đang tải lại hoặc đã đổi trong lúc đọc; bỏ lượt đọc này và kiểm tra lại");
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        if (visible.length === 0) {
          if (unreadableChatKey !== targetKey) {
            logger.warn("Chưa đọc được nội dung tin trong chat; đang chờ Teams tải lại");
            unreadableChatKey = targetKey;
          }
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        if (target.kind === "message_anchors" && !anchorTestChatKey) {
          anchorTestChatKey = targetKey;
          anchorTestTarget = target;
          logger.info("Đang dùng chế độ dự phòng: đối chiếu chat bằng mốc tin trong phiên thử này");
        }
        if (lastActiveChatKey !== targetKey) {
          lastActiveChatKey = targetKey;
          logger.info(target.kind === "private_chat"
            ? `Đang theo dõi chat: ${target.title}. Tin mới sẽ dùng lịch sử riêng của người này trong database.`
            : "Đã nhận diện chat đang mở; đang đối chiếu người gửi của từng tin mới.");
        }
        if (!observedChats.has(targetKey)) {
          observedChats.add(targetKey);
          for (const item of visible) seen(seleniumDeduplicationKey(item));
          logger.info("Đã ghi nhận các tin cũ của chat; từ bây giờ bot xử lý tin mới");
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        const message = visible.find(item => !seen(seleniumDeduplicationKey(item))) || null;
        consecutiveFailures = 0;

        if (!message) {
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }

        if (message.direction === "self") {
          if (consumeBotReply(expectedBotReplies, message.text)) {
            await driver.sleep(POLL_INTERVAL_MS);
            continue;
          }

          // The selected chat cannot be verified from the Selenium DOM. Do not
          // attach an operator's reply to a previously seen sender's transcript.

          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }

        if (!message.senderId || !message.messageId) {
          const diagnostic = await teams.senderIdentityDiagnostics(message.messageId);
          logger.warn(`Bỏ qua tin vì chưa đọc được người gửi hoặc mã tin. Cấu trúc: ${diagnostic}`);
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        if (!await teams.messageMatchesTarget(target, message)) {
          logger.warn("Người gửi không khớp tiêu đề chat; bỏ qua tin để tránh dùng nhầm lịch sử");
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }
        const userKey = target.kind === "private_chat" ? `teams-display:${target.title}` : message.senderId;
        const control = await agentApi.getBotControlStatus();
        if (!control.autoReply || control.testOnly) {
          await agentApi.recordManualTranscript({
            userKey,
            role: "user",
            messageId: message.messageId,
            text: message.text
          });
          logger.info(`Đã ghi tin vào bản ghi thử; chế độ ${control.testOnly ? "chỉ kiểm thử" : "thủ công"} đang bật nên không tự trả lời`);
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }

        logger.info("Đang lấy lịch sử riêng trong database và xử lý tin mới");
        let reply: string;

        try {
          const agentReply = await agentApi.reply({
            source: "teams",
            userKey,
            messageId: message.messageId,
            text: message.text
          });
          if (agentReply.deduplicated) {
            logger.info(`Tin đã được xử lý trước đó; bỏ qua lượt trùng. Mã yêu cầu: ${agentReply.requestId}`);
            await driver.sleep(POLL_INTERVAL_MS);
            continue;
          }
          reply = agentReply.reply;
          logger.info(`Đã nhận kết quả từ API. Mã yêu cầu: ${agentReply.requestId}`);
          if (agentReply.understandingReason) {
            const reasons: Record<string, string> = { timeout: "Gemini phản hồi quá lâu", gemini_rate_limit: "Gemini đã chạm hạn mức",
              quota: "đã chạm ngân sách token của bot", invalid: "kế hoạch truy vấn chưa hợp lệ", unavailable: "Gemini hoặc kết nối đang lỗi", truncated: "Gemini trả kết quả chưa đầy đủ" };
            logger.warn(`Chưa tạo được câu trả lời tư vấn: ${reasons[agentReply.understandingReason] || "cần kiểm tra log API"}. Phản hồi gửi lên Teams sẽ nêu lỗi.`);
          }
        } catch (error) {
          const requestId = error instanceof AgentApiError && error.requestId
            ? ` requestId=${error.requestId}`
            : "";
          logger.error(`Gọi API xử lý tin thất bại${requestId}`, error);
          await driver.sleep(POLL_INTERVAL_MS);
          continue;
        }

        const latestControl = await agentApi.getBotControlStatus();
        if (latestControl.autoReply && !latestControl.testOnly && await teams.isSameChat(target)) {
          await teams.sendReplyTo(target, reply);
          expectedBotReplies.set(reply, Date.now());
          logger.info("Đã xác nhận phản hồi rời ô soạn và xuất hiện thành tin mới trong đúng chat Teams");
        } else {
          logger.info("Chưa gửi phản hồi vì bot đã tạm dừng hoặc bạn đã chuyển chat trong lúc xử lý");
        }

        await driver.sleep(REPLY_WAIT_MS);
      } catch (error) {
        consecutiveFailures += 1;
        const errorCode = error instanceof TeamsAdapterError ? ` code=${error.code}` : "";
        logger.error(`Lỗi khi theo dõi Teams${errorCode}`, error);
        if (consecutiveFailures >= RECONNECT_AFTER_CONSECUTIVE_FAILURES) {
          try {
            await teams.reconnect();
            consecutiveFailures = 0;
            logger.info("Đã tải lại Teams sau các lỗi liên tiếp");
          } catch (reconnectError) {
            logger.error("Không tải lại được Teams; chạy lại npm run bot nếu lỗi tiếp diễn", reconnectError);
          }
        }
        await driver.sleep(POLL_INTERVAL_MS);
      }
    }

  } catch (error) {
    logger.error("Không khởi động được bot Teams", error);
  }
}

startBot();
