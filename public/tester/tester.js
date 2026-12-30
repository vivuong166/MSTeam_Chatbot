(function () {
  "use strict";

  var defaults = { api: "local-tester", teams: "teams:local-tester" };
  var lastMessageId = null;
  var submitting = false;

  var sourceMode = document.getElementById("source-mode");
  var userKey = document.getElementById("user-key");
  var replayMessage = document.getElementById("replay-message");
  var modeHint = document.getElementById("mode-hint");
  var transcript = document.getElementById("transcript");
  var form = document.getElementById("message-form");
  var messageInput = document.getElementById("message-input");
  var sendButton = document.getElementById("send-button");
  var notice = document.getElementById("request-notice");
  var responseSummary = document.getElementById("response-summary");
  var metadata = document.getElementById("response-metadata");
  var courseLinks = document.getElementById("course-links");
  var healthStatus = document.getElementById("health-status");

  function setText(element, value) {
    element.textContent = value;
  }

  function makeMessageId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return "tester-" + window.crypto.randomUUID();
    }
    return "tester-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  }

  function setModeHint() {
    var mode = sourceMode.value;
    setText(
      modeHint,
      mode === "teams"
        ? "Mirror Teams gửi payload source=teams với user test tổng hợp. Không đại diện cho tài khoản Microsoft thật."
        : "Safe test dùng source API và user thử nghiệm; đây không phải danh tính đã xác thực."
    );
  }

  function getMessageId() {
    if (replayMessage.checked && lastMessageId) {
      return lastMessageId;
    }
    lastMessageId = makeMessageId();
    return lastMessageId;
  }

  function removeEmptyState() {
    var empty = transcript.querySelector(".empty-state");
    if (empty) {
      empty.remove();
    }
  }

  function appendMessage(role, text) {
    removeEmptyState();
    var article = document.createElement("article");
    article.className = "message " + role;
    var label = document.createElement("span");
    label.className = "message-label";
    label.textContent = role === "user" ? "Test input" : role === "error" ? "Request error" : "Bot reply";
    var content = document.createElement("p");
    content.className = "message-text";
    content.textContent = text;
    article.append(label, content);
    transcript.appendChild(article);
    transcript.scrollTop = transcript.scrollHeight;
  }

  function isPngTreeUrl(value) {
    try {
      var url = new URL(value);
      return /\.(?:png|svg)$/i.test(url.pathname) || url.searchParams.get("type") === "png";
    } catch (_error) {
      return false;
    }
  }

  function renderMetadata(data, latencyMs) {
    var reasons = { quota: "đã đạt giới hạn token của ứng dụng", gemini_rate_limit: "Gemini báo lỗi 429 (giới hạn sử dụng)",
      timeout: "Gemini phản hồi quá lâu", invalid: "chưa kiểm chứng được kết quả Gemini",
      unavailable: "Gemini hoặc kết nối chưa sẵn sàng", truncated: "kết quả Gemini bị cắt" };
    var understanding = data.understandingMode === "gemini" ? "Gemini" :
      data.understandingMode === "rules" ? "Quy tắc (không gọi Gemini)" :
      data.understandingMode === "fallback" ? "Gemini chưa xử lý được (" + (reasons[data.understandingReason] || "cần thử lại") + ")" : "—";
    var values = [
      ["Intent", data.intent || "—"],
      ["Tool", data.toolUsed || "—"],
      ["Hiểu câu hỏi", understanding],
      ["Diễn đạt", data.answerMode === "gemini" ? "Gemini từ dữ liệu đã kiểm tra" :
        data.answerMode === "verified_fallback" ? "Bản dữ kiện đã kiểm tra" : "—"],
      ["Latency", latencyMs + " ms"],
      ["Request ID", data.requestId || "—"]
    ];
    metadata.replaceChildren();
    values.forEach(function (item) {
      var group = document.createElement("div");
      var term = document.createElement("dt");
      var definition = document.createElement("dd");
      term.textContent = item[0];
      definition.textContent = item[1];
      group.append(term, definition);
      metadata.appendChild(group);
    });

    setText(responseSummary, data.deduplicated ? "Duplicate response đã lấy từ audit" : "Request mới đã được xử lý");
    courseLinks.replaceChildren();
    var links = Array.isArray(data.courseLinks) ? data.courseLinks : [];
    if (links.length === 0) {
      courseLinks.hidden = true;
      return;
    }
    var title = document.createElement("p");
    title.textContent = "Cây học phần";
    courseLinks.appendChild(title);
    links.forEach(function (url) {
      var link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = url;
      courseLinks.appendChild(link);

      if (isPngTreeUrl(url)) {
        var image = document.createElement("img");
        image.className = "tree-preview";
        image.src = url;
        image.alt = "Cây phụ thuộc học phần";
        image.loading = "lazy";
        image.referrerPolicy = "no-referrer";
        courseLinks.appendChild(image);
      }
    });
    courseLinks.hidden = false;
  }

  function setSubmitting(value) {
    submitting = value;
    sendButton.disabled = value;
    sendButton.textContent = value ? "Đang chờ reply…" : "Gửi và nhận reply";
  }

  function setNotice(value, isError) {
    notice.className = isError ? "request-notice is-error" : "request-notice";
    setText(notice, value);
  }

  async function sendMessage(text) {
    if (submitting) {
      return;
    }
    var normalizedText = text.trim();
    var normalizedUserKey = userKey.value.trim();
    if (!normalizedText || !normalizedUserKey) {
      setNotice("Cần nhập user test và nội dung tin nhắn.", true);
      return;
    }

    var payload = {
      source: sourceMode.value,
      userKey: "local-tester:" + normalizedUserKey,
      messageId: getMessageId(),
      text: normalizedText
    };
    appendMessage("user", normalizedText);
    setNotice("Đang gọi /ai/reply…", false);
    setSubmitting(true);
    var startedAt = window.performance.now();

    try {
      var response = await fetch("/ai/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      var data = await response.json().catch(function () { return null; });
      var latencyMs = Math.round(window.performance.now() - startedAt);
      if (!response.ok) {
        throw new Error(data && data.error && data.error.message ? data.error.message : "Agent API trả về lỗi HTTP " + response.status);
      }
      if (!data || typeof data.reply !== "string") {
        throw new Error("Agent API trả về dữ liệu không hợp lệ.");
      }
      appendMessage("assistant", data.reply);
      renderMetadata(data, latencyMs);
      setNotice("Hoàn tất trong " + latencyMs + " ms. messageId=" + payload.messageId, false);
    } catch (error) {
      var message = error instanceof Error ? error.message : "Không thể gọi Agent API.";
      appendMessage("error", message);
      setNotice(message, true);
    } finally {
      setSubmitting(false);
    }
  }

  async function refreshHealth() {
    try {
      var response = await fetch("/health");
      var data = await response.json();
      healthStatus.className = response.ok ? "health-status is-ok" : "health-status is-degraded";
      setText(healthStatus, response.ok ? "API sẵn sàng" : "API degraded: " + (data.database || "unknown"));
    } catch (_error) {
      healthStatus.className = "health-status is-degraded";
      setText(healthStatus, "Không kết nối được API");
    }
  }

  sourceMode.addEventListener("change", function () {
    var current = userKey.value.trim();
    if (current === defaults.api || current === defaults.teams) {
      userKey.value = defaults[sourceMode.value];
    }
    setModeHint();
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var text = messageInput.value;
    if (!text.trim()) {
      return;
    }
    messageInput.value = "";
    sendMessage(text);
  });

  document.querySelectorAll("[data-message]").forEach(function (button) {
    button.addEventListener("click", function () {
      sendMessage(button.getAttribute("data-message") || "");
    });
  });

  document.getElementById("clear-display").addEventListener("click", function () {
    transcript.replaceChildren();
    var empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "Gửi một tin nhắn để bắt đầu test.";
    transcript.appendChild(empty);
    setNotice("Đã xóa hiển thị. Lịch sử/audit trong database không bị xóa.", false);
  });

  setModeHint();
  refreshHealth();
})();
