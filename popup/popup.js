/**
 * popup.js — Main popup logic for the Bug Reporter extension.
 * Handles screenshot capture, form interactions, log previews,
 * environment info, submit flow, auto-purge, and settings.
 */

(() => {
  // ── State ──────────────────────────────────────────────────────────────
  const state = {
    screenshots: [],          // { id, dataUrl, order }
    consoleLogs: [],
    networkLogs: [],
    environment: {},
  };

  // ── DOM references ─────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const dom = {
    captureBtn:       $("#btn-capture"),
    screenshotTray:   $("#screenshot-tray"),
    emptyTray:        $("#empty-tray"),
    titleInput:       $("#bug-title"),
    descInput:        $("#bug-description"),
    severitySelect:   $("#bug-severity"),
    prioritySelect:   $("#bug-priority"),
    stepsContainer:   $("#steps-container"),
    addStepBtn:       $("#btn-add-step"),
    toggleLogsBtn:    $("#btn-toggle-logs"),
    logsSummaryText:  $("#logs-summary-text"),
    logsContent:      $("#logs-content"),
    consoleLogs:      $("#console-logs"),
    networkLogs:      $("#network-logs"),
    envUrl:           $("#env-url"),
    envPage:          $("#env-page"),
    envBrowser:       $("#env-browser"),
    envScreen:        $("#env-screen"),
    envViewport:      $("#env-viewport"),
    submitBtn:        $("#btn-submit"),
    successOverlay:   $("#success-overlay"),
    newReportBtn:     $("#btn-new-report"),
    closeBtn:         $("#btn-close"),
    settingsBtn:      $("#btn-settings"),
    settingsOverlay:  $("#settings-overlay"),
    closeSettingsBtn: $("#btn-close-settings"),
    autoPurgeToggle:  $("#setting-autopurge"),
    purgeNotice:      $("#purge-notice"),
    purgeText:        $("#purge-text"),
    purgeDismiss:     $("#purge-dismiss"),
  };

  // ── Initialization ─────────────────────────────────────────────────────
  async function init() {
    bindEvents();
    await loadSettings();
    await runAutoPurge();
    await fetchLogs();
    await fetchEnvironment();
    validateForm();
  }

  // ── Event Binding ──────────────────────────────────────────────────────
  function bindEvents() {
    // Screenshot capture
    dom.captureBtn.addEventListener("click", captureScreenshot);

    // Form validation on input
    dom.titleInput.addEventListener("input", validateForm);

    // Steps to reproduce
    dom.addStepBtn.addEventListener("click", addStep);

    // Logs toggle
    dom.toggleLogsBtn.addEventListener("click", toggleLogs);

    // Log tabs
    $$(".log-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchLogTab(tab.dataset.tab));
    });

    // Submit
    dom.submitBtn.addEventListener("click", submitReport);

    // Success overlay
    dom.newReportBtn.addEventListener("click", resetForm);
    dom.closeBtn.addEventListener("click", () => window.close());

    // Settings
    dom.settingsBtn.addEventListener("click", () =>
      dom.settingsOverlay.classList.remove("hidden")
    );
    dom.closeSettingsBtn.addEventListener("click", () =>
      dom.settingsOverlay.classList.add("hidden")
    );
    dom.settingsOverlay.addEventListener("click", (e) => {
      if (e.target === dom.settingsOverlay)
        dom.settingsOverlay.classList.add("hidden");
    });
    dom.autoPurgeToggle.addEventListener("change", saveSettings);

    // Purge notice dismiss
    dom.purgeDismiss.addEventListener("click", () =>
      dom.purgeNotice.classList.add("hidden")
    );
  }

  // ── Screenshot Capture ─────────────────────────────────────────────────
  async function captureScreenshot() {
    dom.captureBtn.disabled = true;
    dom.captureBtn.classList.add("capturing");
    dom.captureBtn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
      </svg>
      Capturing…`;

    try {
      const response = await chrome.runtime.sendMessage({
        type: "CAPTURE_SCREENSHOT",
      });

      if (response.error) {
        throw new Error(response.error);
      }

      const screenshotId = BugStore.uuid();
      const entry = {
        id: screenshotId,
        bugId: null, // will be set on submit
        imagePng: response.screenshot,
        fabricJson: null,
        order: state.screenshots.length,
        createdAt: new Date().toISOString(),
      };

      // Save to IndexedDB
      await ScreenshotStore.save(entry);

      // Track in state
      state.screenshots.push({
        id: screenshotId,
        dataUrl: response.screenshot,
        order: entry.order,
      });

      renderScreenshotTray();
    } catch (err) {
      console.error("Screenshot capture failed:", err);
    } finally {
      dom.captureBtn.disabled = false;
      dom.captureBtn.classList.remove("capturing");
      dom.captureBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
          <circle cx="12" cy="13" r="4"/>
        </svg>
        Capture`;
    }
  }

  // ── Screenshot Tray ────────────────────────────────────────────────────
  function renderScreenshotTray() {
    // Clear existing thumbnails (keep empty-tray element)
    dom.screenshotTray
      .querySelectorAll(".screenshot-thumb")
      .forEach((el) => el.remove());

    if (state.screenshots.length === 0) {
      dom.emptyTray.classList.remove("hidden");
      return;
    }

    dom.emptyTray.classList.add("hidden");

    state.screenshots.forEach((ss) => {
      const thumb = document.createElement("div");
      thumb.className = "screenshot-thumb";
      thumb.dataset.id = ss.id;
      thumb.innerHTML = `
        <img src="${ss.dataUrl}" alt="Screenshot">
        <div class="screenshot-actions">
          <button class="ss-action-btn ss-edit-btn" title="Edit" data-id="${ss.id}">✎</button>
          <button class="ss-action-btn ss-delete-btn" title="Delete" data-id="${ss.id}">✕</button>
        </div>
      `;

      // Edit button → open editor in new tab
      thumb.querySelector(".ss-edit-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        openEditor(ss.id);
      });

      // Delete button
      thumb.querySelector(".ss-delete-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        deleteScreenshot(ss.id);
      });

      dom.screenshotTray.appendChild(thumb);
    });
  }

  function openEditor(screenshotId) {
    const editorUrl = chrome.runtime.getURL(
      `editor/editor.html?id=${screenshotId}`
    );
    chrome.tabs.create({ url: editorUrl });
  }

  async function deleteScreenshot(id) {
    await ScreenshotStore.remove(id);
    state.screenshots = state.screenshots.filter((s) => s.id !== id);
    renderScreenshotTray();
  }

  // ── Steps to Reproduce ─────────────────────────────────────────────────
  function addStep() {
    const stepRows = dom.stepsContainer.querySelectorAll(".step-row");
    const num = stepRows.length + 1;

    const row = document.createElement("div");
    row.className = "step-row";
    row.dataset.step = num;
    row.innerHTML = `
      <span class="step-num">${num}.</span>
      <input type="text" class="step-input" placeholder="Step ${num}...">
      <button class="step-remove-btn" title="Remove step">&times;</button>
    `;

    row.querySelector(".step-remove-btn").addEventListener("click", () => {
      row.remove();
      renumberSteps();
    });

    dom.stepsContainer.appendChild(row);

    // Show remove buttons when > 1 step
    updateStepRemoveButtons();

    // Focus the new input
    row.querySelector(".step-input").focus();
  }

  function renumberSteps() {
    const rows = dom.stepsContainer.querySelectorAll(".step-row");
    rows.forEach((row, i) => {
      row.dataset.step = i + 1;
      row.querySelector(".step-num").textContent = `${i + 1}.`;
      row.querySelector(".step-input").placeholder = `Step ${i + 1}...`;
    });
    updateStepRemoveButtons();
  }

  function updateStepRemoveButtons() {
    const rows = dom.stepsContainer.querySelectorAll(".step-row");
    rows.forEach((row) => {
      const btn = row.querySelector(".step-remove-btn");
      if (rows.length <= 1) {
        btn.classList.add("hidden");
      } else {
        btn.classList.remove("hidden");
      }
    });
  }

  function getSteps() {
    const inputs = dom.stepsContainer.querySelectorAll(".step-input");
    return Array.from(inputs)
      .map((inp) => inp.value.trim())
      .filter((v) => v.length > 0);
  }

  // ── Logs ───────────────────────────────────────────────────────────────
  async function fetchLogs() {
    try {
      // Get console logs from content script
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab && tab.id) {
        try {
          const consoleResp = await chrome.tabs.sendMessage(tab.id, {
            type: "GET_CONSOLE_LOGS",
          });
          if (consoleResp && consoleResp.logs) {
            state.consoleLogs = consoleResp.logs;
          }
        } catch {
          // Content script may not be injected on this page
        }
      }

      // Get network logs from service worker
      const networkResp = await chrome.runtime.sendMessage({
        type: "GET_NETWORK_LOGS",
      });
      if (networkResp && networkResp.logs) {
        state.networkLogs = networkResp.logs;
      }
    } catch (err) {
      console.warn("Failed to fetch logs:", err);
    }

    renderLogsSummary();
    renderConsoleLogs();
    renderNetworkLogs();
  }

  function renderLogsSummary() {
    const errorCount = state.consoleLogs.filter(
      (l) => l.level === "error"
    ).length;
    const totalConsole = state.consoleLogs.length;
    const totalNetwork = state.networkLogs.length;

    const parts = [];
    if (errorCount > 0) {
      parts.push(`${errorCount} console error${errorCount !== 1 ? "s" : ""}`);
    } else if (totalConsole > 0) {
      parts.push(
        `${totalConsole} console log${totalConsole !== 1 ? "s" : ""}`
      );
    } else {
      parts.push("No console logs");
    }

    parts.push(
      `${totalNetwork} network request${totalNetwork !== 1 ? "s" : ""}`
    );

    dom.logsSummaryText.textContent = parts.join(" · ");
  }

  function renderConsoleLogs() {
    if (state.consoleLogs.length === 0) {
      dom.consoleLogs.innerHTML = `<div class="log-empty">No console logs captured</div>`;
      return;
    }

    dom.consoleLogs.innerHTML = state.consoleLogs
      .map(
        (log) => `
      <div class="log-entry">
        <span class="log-level ${log.level}">${log.level}</span>
        <span class="log-message">${escapeHtml(log.message)}</span>
      </div>
    `
      )
      .join("");
  }

  function renderNetworkLogs() {
    if (state.networkLogs.length === 0) {
      dom.networkLogs.innerHTML = `<div class="log-empty">No network logs captured</div>`;
      return;
    }

    dom.networkLogs.innerHTML = state.networkLogs
      .map((log) => {
        const isError = log.status >= 400;
        return `
        <div class="log-entry">
          <span class="net-status ${isError ? "err" : "ok"}">${log.status}</span>
          <span class="net-method">${log.method}</span>
          <span class="net-url" title="${escapeHtml(log.url)}">${escapeHtml(truncateUrl(log.url))}</span>
        </div>
      `;
      })
      .join("");
  }

  function toggleLogs() {
    dom.logsContent.classList.toggle("hidden");
    dom.toggleLogsBtn.classList.toggle("open");
  }

  function switchLogTab(tab) {
    $$(".log-tab").forEach((t) => t.classList.remove("active"));
    document
      .querySelector(`.log-tab[data-tab="${tab}"]`)
      .classList.add("active");

    if (tab === "console") {
      dom.consoleLogs.classList.remove("hidden");
      dom.networkLogs.classList.add("hidden");
    } else {
      dom.consoleLogs.classList.add("hidden");
      dom.networkLogs.classList.remove("hidden");
    }
  }

  // ── Environment ────────────────────────────────────────────────────────
  async function fetchEnvironment() {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "GET_ENVIRONMENT",
      });

      if (response && response.environment) {
        const env = response.environment;
        state.environment = {
          url: env.url,
          pageTitle: env.pageTitle,
          browser: parseBrowserName(env.browser),
          os: parseOS(env.browser),
          screenResolution: `${screen.width}x${screen.height}`,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          timestamp: env.timestamp,
        };

        dom.envUrl.textContent = state.environment.url || "—";
        dom.envUrl.title = state.environment.url || "";
        dom.envPage.textContent = state.environment.pageTitle || "—";
        dom.envBrowser.textContent = state.environment.browser || "—";
        dom.envScreen.textContent = state.environment.screenResolution;
        dom.envViewport.textContent = state.environment.viewport;
      }
    } catch (err) {
      console.warn("Failed to fetch environment:", err);
    }
  }

  function parseBrowserName(ua) {
    if (!ua) return "Unknown";
    const match = ua.match(/Chrome\/(\d+)/);
    return match ? `Chrome ${match[1]}` : "Chrome";
  }

  function parseOS(ua) {
    if (!ua) return "Unknown";
    if (ua.includes("Windows NT 10.0")) return "Windows 10/11";
    if (ua.includes("Windows")) return "Windows";
    if (ua.includes("Mac OS X")) return "macOS";
    if (ua.includes("Linux")) return "Linux";
    if (ua.includes("CrOS")) return "Chrome OS";
    return "Unknown";
  }

  // ── Form Validation ────────────────────────────────────────────────────
  function validateForm() {
    const title = dom.titleInput.value.trim();
    dom.submitBtn.disabled = title.length === 0;
  }

  // ── Submit ─────────────────────────────────────────────────────────────
  async function submitReport() {
    dom.submitBtn.disabled = true;
    dom.submitBtn.innerHTML = `
      <svg class="spinning" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      Saving…`;

    try {
      const screenshotIds = state.screenshots.map((s) => s.id);

      const bugData = {
        title: dom.titleInput.value.trim(),
        description: dom.descInput.value.trim(),
        stepsToReproduce: getSteps(),
        severity: dom.severitySelect.value,
        priority: dom.prioritySelect.value,
        screenshotIds,
        environment: state.environment,
        consoleLogs: state.consoleLogs,
        networkLogs: state.networkLogs,
      };

      const bug = await BugStore.create(bugData);

      // Update screenshot entries with the bug ID
      for (const ssId of screenshotIds) {
        const ss = await ScreenshotStore.getById(ssId);
        if (ss) {
          ss.bugId = bug.id;
          await ScreenshotStore.save(ss);
        }
      }

      // Show success overlay
      dom.successOverlay.classList.remove("hidden");
    } catch (err) {
      console.error("Failed to save bug report:", err);
      dom.submitBtn.disabled = false;
      dom.submitBtn.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
          <polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
        Submit Bug Report`;
    }
  }

  // ── Reset Form ─────────────────────────────────────────────────────────
  function resetForm() {
    // Hide overlays
    dom.successOverlay.classList.add("hidden");

    // Clear form
    dom.titleInput.value = "";
    dom.descInput.value = "";
    dom.severitySelect.value = "medium";
    dom.prioritySelect.value = "p3";

    // Reset steps
    dom.stepsContainer.innerHTML = `
      <div class="step-row" data-step="1">
        <span class="step-num">1.</span>
        <input type="text" class="step-input" placeholder="First step...">
        <button class="step-remove-btn hidden" title="Remove step">&times;</button>
      </div>
    `;

    // Reset screenshots
    state.screenshots = [];
    renderScreenshotTray();

    // Reset submit button
    dom.submitBtn.disabled = true;
    dom.submitBtn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
        <polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
      Submit Bug Report`;

    // Re-fetch logs and environment
    fetchLogs();
    fetchEnvironment();
  }

  // ── Settings ───────────────────────────────────────────────────────────
  async function loadSettings() {
    try {
      const result = await chrome.storage.sync.get("settings");
      const settings = result.settings || { autoPurge: true };
      dom.autoPurgeToggle.checked = settings.autoPurge;
    } catch {
      dom.autoPurgeToggle.checked = true;
    }
  }

  async function saveSettings() {
    const settings = {
      autoPurge: dom.autoPurgeToggle.checked,
    };
    await chrome.storage.sync.set({ settings });
  }

  // ── Auto-Purge ─────────────────────────────────────────────────────────
  async function runAutoPurge() {
    try {
      const result = await chrome.storage.sync.get("settings");
      const settings = result.settings || { autoPurge: true };
      if (!settings.autoPurge) return;

      const { count, purgedBugIds } = await BugStore.purgeOlderThan(30);

      // Also remove screenshots for purged bugs
      for (const bugId of purgedBugIds) {
        await ScreenshotStore.removeByBugId(bugId);
      }

      if (count > 0) {
        dom.purgeText.textContent = `${count} old report${
          count !== 1 ? "s were" : " was"
        } cleared`;
        dom.purgeNotice.classList.remove("hidden");
      }
    } catch (err) {
      console.warn("Auto-purge failed:", err);
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────
  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  function truncateUrl(url) {
    if (!url) return "";
    try {
      const u = new URL(url);
      const path = u.pathname + u.search;
      return path.length > 60 ? path.substring(0, 57) + "…" : path;
    } catch {
      return url.length > 60 ? url.substring(0, 57) + "…" : url;
    }
  }

  // ── Listen for screenshot updates from editor tab ──────────────────────
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "SCREENSHOT_UPDATED") {
      // Reload updated screenshot into state
      refreshScreenshot(message.screenshotId);
      sendResponse({ ok: true });
    }
  });

  async function refreshScreenshot(id) {
    const entry = await ScreenshotStore.getById(id);
    if (!entry) return;

    const idx = state.screenshots.findIndex((s) => s.id === id);
    if (idx !== -1) {
      state.screenshots[idx].dataUrl = entry.imagePng;
      renderScreenshotTray();
    }
  }

  // ── Spin animation CSS (injected for submit button) ────────────────────
  const style = document.createElement("style");
  style.textContent = `
    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    .spinning { animation: spin 0.8s linear infinite; }
  `;
  document.head.appendChild(style);

  // ── Boot ───────────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", init);
})();
