(function () {
  "use strict";

  var state = { dirty: false, saving: false, control: null };
  var form = document.getElementById("settings-form");
  var autoReplyInput = document.getElementById("auto-reply-input");
  var testOnlyInput = document.getElementById("test-only-input");
  var responseProfileInput = document.getElementById("response-profile-input");
  var maxOutputTokensInput = document.getElementById("max-output-tokens-input");
  var dailyUserLimitInput = document.getElementById("daily-user-limit-input");
  var dailyGlobalLimitInput = document.getElementById("daily-global-limit-input");
  var saveButton = document.getElementById("save-button");

  function request(method, url, payload) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.setRequestHeader("Accept", "application/json");
      if (payload) {
        xhr.setRequestHeader("Content-Type", "application/json");
      }
      xhr.onreadystatechange = function () {
        var data = null;
        if (xhr.readyState !== 4) {
          return;
        }
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch (_error) {
          reject(new Error("Máy chủ trả về dữ liệu không hợp lệ."));
          return;
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(new Error((data && data.error && data.error.message) || "Không thể cập nhật bot."));
          return;
        }
        resolve(data);
      };
      xhr.onerror = function () {
        reject(new Error("Không kết nối được tới Agent API local."));
      };
      xhr.send(payload ? JSON.stringify(payload) : null);
    });
  }

  function setText(id, value) {
    document.getElementById(id).textContent = value;
  }

  function setNotice(message, success) {
    var notice = document.getElementById("notice");
    notice.textContent = message || "";
    notice.className = success ? "notice is-success" : "notice";
  }

  function formatNumber(value) {
    return new Intl.NumberFormat("vi-VN").format(Number(value || 0));
  }

  function formatPercent(value) {
    return new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 0 }).format(Number(value || 0));
  }

  function formatLatency(value) {
    return typeof value === "number" ? formatNumber(Math.round(value)) + " ms" : "—";
  }

  function markDirty() {
    if (state.saving) {
      return;
    }
    state.dirty = true;
    setText("save-state", "Có thay đổi chưa lưu.");
  }

  function readSettings() {
    return {
      autoReply: autoReplyInput.checked,
      testOnly: testOnlyInput.checked,
      responseProfile: responseProfileInput.value,
      maxOutputTokens: Number(maxOutputTokensInput.value),
      dailyTokenLimitPerUser: Number(dailyUserLimitInput.value),
      dailyTokenLimitGlobal: Number(dailyGlobalLimitInput.value)
    };
  }

  function writeSettings(control) {
    autoReplyInput.checked = control.autoReply;
    testOnlyInput.checked = control.testOnly;
    responseProfileInput.value = control.responseProfile;
    maxOutputTokensInput.value = control.maxOutputTokens;
    dailyUserLimitInput.value = control.dailyTokenLimitPerUser;
    dailyGlobalLimitInput.value = control.dailyTokenLimitGlobal;
  }

  function renderControl(control) {
    state.control = control;
    var badge = document.getElementById("mode-badge");
    var description = document.getElementById("mode-description");
    var modeText = control.mode === "test_only"
      ? "Test-only"
      : control.autoReply ? "Tự động trả lời" : "Manual mode";
    badge.textContent = modeText;
    badge.className = "mode-badge" + (control.mode === "automatic" ? " is-automatic" : control.mode === "test_only" ? " is-test" : "");

    if (control.mode === "test_only") {
      description.textContent = "Tin Teams được lưu vào lịch sử nhưng bot không gửi phản hồi tự động. Dùng Local Test Console để test an toàn.";
    } else if (control.autoReply) {
      description.textContent = "Bot đang trả lời tự động trong chat Teams đang mở. Cấu hình chất lượng và quota bên dưới áp dụng cho lượt kế tiếp.";
    } else {
      description.textContent = "Bot không gọi Gemini và không gửi phản hồi tự động. Tin nhắn thủ công vẫn có thể được ghi vào lịch sử.";
    }

    document.getElementById("pause-button").disabled = control.mode === "manual";
    document.getElementById("resume-button").disabled = control.mode === "automatic";
    setText("persistence-label", control.persistence === "database" ? "Đã lưu database" : "Chạy tạm trong memory");

    if (!state.dirty) {
      writeSettings(control);
      setText("save-state", "Không có thay đổi chưa lưu.");
    }
  }

  function renderOverview(overview) {
    renderControl(overview.control);
    var health = overview.health;
    var dot = document.getElementById("connection-dot");
    dot.className = "status-dot " + (health.status === "ok" ? "is-ok" : "is-error");
    setText("connection-label", health.status === "ok" ? "Agent API sẵn sàng" : "Agent API cần kiểm tra");
    setText("health-badge", health.status === "ok" ? "Ổn định" : "Degraded");
    setText("health-database", health.database === "connected" ? "Kết nối" : "Không kết nối");
    document.getElementById("health-database").className = health.database === "connected" ? "is-ok" : "is-bad";
    setText("health-gemini", health.geminiConfigured ? "Đã cấu hình" : "Chưa cấu hình");
    document.getElementById("health-gemini").className = health.geminiConfigured ? "is-ok" : "is-bad";
    setText("health-toolhub", health.toolhubBaseUrl ? "Sẵn sàng" : "Chưa cấu hình");
    document.getElementById("health-toolhub").className = health.toolhubBaseUrl ? "is-ok" : "is-bad";

    var today = overview.today;
    if (!today) {
      setText("metric-interactions", "—");
      setText("metric-tokens", "—");
      setText("metric-remaining", "Không có dữ liệu DB");
      setText("metric-success", "—");
      setText("metric-latency", "—");
      return;
    }
    setText("metric-interactions", formatNumber(today.totalInteractions));
    setText("metric-tokens", formatNumber(today.tokens.total));
    setText(
      "metric-remaining",
      overview.control.dailyTokenLimitGlobal > 0
        ? "còn " + formatNumber(Math.max(overview.control.dailyTokenLimitGlobal - today.tokens.total, 0))
        : "toàn bot không giới hạn"
    );
    setText("metric-success", formatPercent(today.answers.successRate));
    setText("metric-latency", formatLatency(today.latencyMs.p95));
  }

  function loadOverview() {
    return request("GET", "/bot-control/overview").then(function (overview) {
      renderOverview(overview);
      return overview;
    }).catch(function (error) {
      document.getElementById("connection-dot").className = "status-dot is-error";
      setText("connection-label", "Không kết nối được Agent API");
      setNotice(error.message, false);
    });
  }

  function setSaving(value) {
    state.saving = value;
    saveButton.disabled = value;
    saveButton.textContent = value ? "Đang lưu…" : "Lưu cấu hình";
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var settings = readSettings();
    if (!Number.isInteger(settings.maxOutputTokens) || settings.maxOutputTokens < 256 || settings.maxOutputTokens > 8192) {
      setNotice("Max output tokens phải từ 256 đến 8.192.", false);
      return;
    }
    if (!Number.isInteger(settings.dailyTokenLimitPerUser) || settings.dailyTokenLimitPerUser < 1000) {
      setNotice("Quota mỗi người dùng phải từ 1.000 token/ngày.", false);
      return;
    }
    if (!Number.isInteger(settings.dailyTokenLimitGlobal) || settings.dailyTokenLimitGlobal < 0) {
      setNotice("Quota toàn bot phải là số nguyên không âm.", false);
      return;
    }
    setSaving(true);
    request("POST", "/bot-control/settings", settings).then(function (control) {
      state.dirty = false;
      renderControl(control);
      setNotice("Đã lưu. Cấu hình sẽ áp dụng từ tin nhắn tiếp theo.", true);
      return loadOverview();
    }).catch(function (error) {
      setNotice(error.message, false);
    }).finally(function () {
      setSaving(false);
    });
  });

  document.getElementById("pause-button").addEventListener("click", function () {
    request("POST", "/bot-control/settings", { autoReply: false, testOnly: false }).then(function (control) {
      state.dirty = false;
      renderControl(control);
      setNotice("Bot đã chuyển sang Manual mode.", true);
    }).catch(function (error) {
      setNotice(error.message, false);
    });
  });

  document.getElementById("resume-button").addEventListener("click", function () {
    request("POST", "/bot-control/settings", { autoReply: true, testOnly: false }).then(function (control) {
      state.dirty = false;
      renderControl(control);
      setNotice("Bot đã chuyển sang Automatic mode.", true);
    }).catch(function (error) {
      setNotice(error.message, false);
    });
  });

  [autoReplyInput, testOnlyInput, responseProfileInput, maxOutputTokensInput, dailyUserLimitInput, dailyGlobalLimitInput].forEach(function (input) {
    input.addEventListener("input", markDirty);
    input.addEventListener("change", markDirty);
  });

  Array.prototype.forEach.call(document.querySelectorAll(".token-preset"), function (button) {
    button.addEventListener("click", function () {
      maxOutputTokensInput.value = button.getAttribute("data-tokens");
      markDirty();
      maxOutputTokensInput.focus();
    });
  });

  loadOverview();
  window.setInterval(loadOverview, 10000);
}());
