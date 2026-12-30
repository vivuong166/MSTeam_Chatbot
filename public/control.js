(function () {
  "use strict";

  var state = { dirty: false, saving: false, control: null };
  var adminKey = "";
  var form = document.getElementById("settings-form");
  var autoReplyInput = document.getElementById("auto-reply-input");
  var testOnlyInput = document.getElementById("test-only-input");
  var responseProfileInput = document.getElementById("response-profile-input");
  var maxOutputTokensInput = document.getElementById("max-output-tokens-input");
  var dailyUserLimitInput = document.getElementById("daily-user-limit-input");
  var dailyGlobalLimitInput = document.getElementById("daily-global-limit-input");
  var saveButton = document.getElementById("save-button");
  var geminiSettings = null;
  var geminiModels = [];
  var geminiDirty = false;
  var geminiLimits = {};
  var geminiLimitEditing = false;
  var geminiSelectors = ["gemini-primary", "gemini-fallback-1", "gemini-fallback-2", "gemini-fallback-3"];

  function showSelectedGeminiLimit() {
    var model = document.getElementById("gemini-limit-model").value;
    document.getElementById("gemini-limit").value = geminiLimits[model] || "";
    setText("gemini-limit-notice", geminiLimits[model]
      ? "Mốc đã lưu cho " + model + ": " + geminiLimits[model] + " lượt/ngày."
      : "Chưa biết hạn mức Google của " + model + "; có thể nhập mốc sau khi kiểm tra AI Studio.");
    geminiLimitEditing = false;
  }

  function renderGeminiSelectors() {
    if (!geminiSettings) return;
    var values = [geminiSettings.primaryModel].concat(geminiSettings.fallbackModels);
    geminiSelectors.forEach(function (id, index) {
      var select = document.getElementById(id);
      select.textContent = "";
      if (index) select.add(new Option("Không chọn", ""));
      Array.from(new Set(geminiModels.concat(values).filter(Boolean))).forEach(function (model) {
        select.add(new Option(model, model));
      });
      select.value = values[index] || "";
    });
    document.getElementById("gemini-auto-fallback").checked = geminiSettings.autoFallback;
  }

  function loadGemini() {
    if (!adminKey) return;
    request("GET", "/bot-control/gemini").then(function (data) {
      if (!geminiDirty) { geminiSettings = data.settings; renderGeminiSelectors(); }
      geminiLimits = data.limits || {};
      var activity = data.activity || { running: [], lastCall: null, lastSuccess: null };
      var activeModels = Array.from(new Set(activity.running.map(function (item) { return item.model; })));
      var outcomeLabels = { success: "Thành công", MODEL_RATE_LIMITED: "Giới hạn API (429)",
        MODEL_TIMEOUT: "Hết thời gian chờ", MODEL_UNAVAILABLE: "Không khả dụng",
        OUTPUT_TRUNCATED: "Phản hồi bị cắt", SERVICE_NOT_CONFIGURED: "Chưa cấu hình" };
      var timeLabel = function (value) { return new Date(value).toLocaleString("vi-VN"); };
      var selectedModel = activity.selectedModel || data.settings.primaryModel;
      setText("gemini-current", "Model đang chọn để gọi: " + selectedModel + (activeModels.length ? " · Đang gọi: " + activeModels.join(", ") : " · Đang chờ câu hỏi"));
      setText("gemini-last-call", activity.lastCall ? "Lượt gọi gần nhất: " + activity.lastCall.model + " · " +
        (outcomeLabels[activity.lastCall.outcome] || "Lỗi khác") + " · " + timeLabel(activity.lastCall.createdAt) : "Chưa ghi nhận lượt gọi.");
      setText("gemini-last-success", activity.lastSuccess ? "Model gọi thành công gần nhất: " + activity.lastSuccess.model +
        " · " + timeLabel(activity.lastSuccess.createdAt) : "Chưa ghi nhận lượt gọi thành công.");
      var currentModels = [data.settings.primaryModel].concat(data.settings.fallbackModels);
      var limitSelect = document.getElementById("gemini-limit-model");
      var selected = limitSelect.value;
      limitSelect.textContent = "";
      currentModels.forEach(function (model) { limitSelect.add(new Option(model, model)); });
      limitSelect.value = currentModels.includes(selected) ? selected : currentModels[0];
      if (!geminiLimitEditing) showSelectedGeminiLimit();
      var allModels = Array.from(new Set(currentModels.concat(data.stats.map(function (item) { return item.model; }))));
      var node = document.getElementById("gemini-stats");
      node.replaceChildren();
      allModels.forEach(function (model) {
        var item = data.stats.find(function (entry) { return entry.model === model; }) ||
          { calls: 0, success: 0, failures: 0, tokens: 0, lastOutcome: null };
        var limit = geminiLimits[model];
        var card = document.createElement("article");
        card.className = "gemini-model-card";
        function add(parent, tag, className, value) {
          var element = document.createElement(tag);
          element.className = className;
          element.textContent = value;
          parent.appendChild(element);
          return element;
        }
        var header = add(card, "div", "gemini-model-header", "");
        add(header, "strong", "gemini-model-name", model);
        add(header, "span", "gemini-model-role", model === data.settings.primaryModel ? "Ưu tiên" :
          data.settings.fallbackModels.includes(model) ? "Dự phòng" : "Đã sử dụng");
        if (activeModels.includes(model)) add(card, "p", "gemini-model-active", "Đang xử lý yêu cầu");
        else if (selectedModel === model) add(card, "p", "gemini-model-active", "Đang được chọn để gọi");
        var total = add(card, "div", "gemini-model-total", "");
        add(total, "strong", "gemini-model-count", formatNumber(item.calls));
        add(total, "span", "gemini-model-limit", limit ? "/ " + formatNumber(limit) : "/ chưa đặt mốc");
        add(card, "p", "gemini-model-caption", "Lượt gọi bot hôm nay · mốc do admin nhập");
        var metrics = add(card, "div", "gemini-model-metrics", "");
        [["Thành công", item.success], ["Lỗi", item.failures], ["Token", item.tokens]].forEach(function (metric) {
          var cell = add(metrics, "div", "gemini-model-metric", "");
          add(cell, "span", "", metric[0]);
          add(cell, "strong", "", formatNumber(metric[1]));
        });
        add(card, "p", "gemini-model-last", "Gần nhất: " + (outcomeLabels[item.lastOutcome] || (item.lastOutcome ? "Lỗi khác" : "Chưa gọi")));
        node.appendChild(card);
      });
    }).catch(function () { setText("gemini-stats", "Không tải được thống kê. Hãy chạy migration bot-control và kiểm tra database."); });
  }

  function saveGeminiLimit(limit) {
    request("POST", "/bot-control/gemini/display-limit", { model: document.getElementById("gemini-limit-model").value, limit: limit })
      .then(function () { geminiLimitEditing = false; loadGemini(); })
      .catch(function (error) { setText("gemini-limit-notice", error.message); });
  }
  document.getElementById("gemini-limit-model").addEventListener("change", showSelectedGeminiLimit);
  document.getElementById("gemini-limit").addEventListener("input", function () { geminiLimitEditing = true; });
  document.getElementById("gemini-save-limit").addEventListener("click", function () {
    var value = Number(document.getElementById("gemini-limit").value);
    if (!Number.isInteger(value) || value < 1 || value > 10000000) {
      setText("gemini-limit-notice", "Nhập số nguyên từ 1 đến 10.000.000."); return;
    }
    saveGeminiLimit(value);
  });
  document.getElementById("gemini-clear-limit").addEventListener("click", function () { saveGeminiLimit(null); });

  document.getElementById("gemini-load-models").addEventListener("click", function () {
    request("GET", "/bot-control/gemini/models").then(function (data) {
      geminiModels = data.models;
      if (geminiDirty) {
        geminiSettings = { primaryModel: document.getElementById("gemini-primary").value,
          fallbackModels: geminiSelectors.slice(1).map(function (id) { return document.getElementById(id).value; }),
          autoFallback: document.getElementById("gemini-auto-fallback").checked };
      }
      renderGeminiSelectors();
      setText("gemini-notice", "Đã tải danh sách từ Google. Hãy chọn model và lưu.");
    }).catch(function (error) { setText("gemini-notice", error.message); });
  });
  geminiSelectors.concat(["gemini-auto-fallback"]).forEach(function (id) {
    document.getElementById(id).addEventListener("change", function () { geminiDirty = true; });
  });
  document.getElementById("gemini-save").addEventListener("click", function () {
    var settings = { primaryModel: document.getElementById("gemini-primary").value,
      fallbackModels: geminiSelectors.slice(1).map(function (id) { return document.getElementById(id).value; }).filter(Boolean),
      autoFallback: document.getElementById("gemini-auto-fallback").checked };
    request("POST", "/bot-control/gemini", settings).then(function (data) {
      geminiDirty = false; geminiSettings = data.settings; renderGeminiSelectors();
      setText("gemini-notice", "Đã lưu cấu hình model.");
      loadGemini();
    }).catch(function (error) { setText("gemini-notice", error.message); });
  });

  function request(method, url, payload) {
    if (!adminKey) {
      return Promise.reject(new Error("Cần nhập ADMIN_API_KEY để dùng bảng điều khiển."));
    }
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.setRequestHeader("Accept", "application/json");
      xhr.setRequestHeader("x-admin-api-key", adminKey);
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
          if (xhr.status === 401) {
            adminKey = "";
            setText("connection-label", "Khóa không hợp lệ");
            var authError = new Error("ADMIN_API_KEY không đúng. Kiểm tra giá trị ADMIN_API_KEY trong .env và khởi động lại server nếu vừa thay đổi.");
            authError.code = "ADMIN_UNAUTHORIZED";
            reject(authError);
            return;
          }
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
    if (!adminKey) {
      setText("connection-label", "Cần nhập khóa điều khiển");
      return Promise.resolve();
    }
    return request("GET", "/bot-control/overview").then(function (overview) {
      renderOverview(overview);
      loadGemini();
      return overview;
    }).catch(function (error) {
      document.getElementById("connection-dot").className = "status-dot is-error";
      setText("connection-label", error.code === "ADMIN_UNAUTHORIZED" ? "Khóa không hợp lệ" : "Không kết nối được Agent API");
      setNotice(error.message, false);
    });
  }

  document.getElementById("unlock-button").addEventListener("click", function () {
    var input = document.getElementById("admin-key-input");
    adminKey = input.value.trim();
    input.value = "";
    loadOverview();
  });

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
