/**
 * popup.js — Main popup logic for the Bug Reporter extension (Stage 3).
 */

import { MAX_SCREENSHOTS } from '../lib/constants.js';
import { BugStore } from '../storage/bug-store.js';
import { ScreenshotStore } from '../storage/screenshot-store.js';
import { PdfExport } from '../export/pdf-export.js';
import { MarkdownExport } from '../export/markdown-export.js';

  const DRAFT_KEY = "bugReporterDraft";

  // ── State ──────────────────────────────────────────────────────────────
  const state = {
    screenshots: [],          // { id, dataUrl, order }
    consoleLogs: [],
    networkLogs: [],
    excludedLogIds: new Set(), // IDs of deselected log entries
    environment: {},
    lastSavedBug: null,       // For PDF/Markdown export after submit
  };

  // ── DOM references ─────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  const dom = {
    captureBtn:        $("#btn-capture"),
    snipBtn:           $("#btn-snip"),
    screenshotTray:    $("#screenshot-tray"),
    emptyTray:         $("#empty-tray"),
    ssCounter:         $("#ss-counter"),
    removeAllSsBtn:    $("#btn-remove-all-ss"),
    titleInput:        $("#bug-title"),
    descInput:         $("#bug-description"),
    stepsContainer:    $("#steps-container"),
    addStepBtn:        $("#btn-add-step"),
    stepWarning:       $("#step-warning"),
    toggleLogsBtn:     $("#btn-toggle-logs"),
    logsSummaryText:   $("#logs-summary-text"),
    logsSection:       $("#logs-section"),
    logsContent:       $("#logs-content"),
    consoleLogs:       $("#console-logs"),
    networkLogs:       $("#network-logs"),
    clearLogsBtn:      $("#btn-clear-logs"),
    envUrl:            $("#env-url"),
    envPage:           $("#env-page"),
    envBrowser:        $("#env-browser"),
    envScreen:         $("#env-screen"),
    envViewport:       $("#env-viewport"),
    submitBtn:         $("#btn-submit"),
    clearAllBtn:       $("#btn-clear-all"),
    successOverlay:    $("#success-overlay"),
    newReportBtn:      $("#btn-new-report"),
    closeBtn:          $("#btn-close"),
    downloadPdfBtn:    $("#btn-download-pdf"),
    copyMarkdownBtn:   $("#btn-copy-markdown"),
    copyJiraBtn:       $("#btn-copy-jira"),
    settingsBtn:       $("#btn-settings"),
    myReportsBtn:      $("#btn-my-reports"),
    settingsOverlay:   $("#settings-overlay"),
    closeSettingsBtn:  $("#btn-close-settings"),
    autoPurgeToggle:   $("#setting-autopurge"),
    purgeNotice:       $("#purge-notice"),
    purgeText:         $("#purge-text"),
    purgeDismiss:      $("#purge-dismiss"),
  };

  // ── Initialization ─────────────────────────────────────────────────────
  async function init() {
    // Block chrome:// URLs immediately
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tab = tabs[0];
      if (tab && (tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-extension://"))) {
        document.body.innerHTML = `
          <div style="padding:40px;text-align:center;color:#6b7280;font-family:sans-serif;">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom:16px;">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <h2 style="color:#111827;font-size:18px;margin-bottom:8px;">Cannot run here</h2>
            <p style="font-size:14px;">Bug Reporter cannot run on Chrome internal pages. Navigate to a web page first.</p>
          </div>
        `;
        return;
      }
      bindEvents();
      await loadSettings();
      await runAutoPurge();
      await restoreDraft();
      await fetchLogs();
      await fetchEnvironment();
      validateForm();
      updateScreenshotCounter();
    });
  }

  // ── Event Binding ──────────────────────────────────────────────────────
  function bindEvents() {
    // Screenshot capture
    dom.captureBtn.addEventListener("click", captureScreenshot);
    dom.snipBtn.addEventListener("click", snipScreenshot);

    // Bulk delete screenshots
    dom.removeAllSsBtn.addEventListener("click", removeAllScreenshots);

    // Form validation on input + auto-save draft
    dom.titleInput.addEventListener("input", () => { validateForm(); debouncedSaveDraft(); });
    dom.descInput.addEventListener("input", debouncedSaveDraft);

    // Steps to reproduce
    dom.addStepBtn.addEventListener("click", () => addStep());
    bindStepEvents(dom.stepsContainer.querySelector(".step-row"));

    // Logs toggle
    dom.toggleLogsBtn.addEventListener("click", toggleLogs);

    // Log tabs
    $$(".log-tab:not(.log-tab-action)").forEach((tab) => {
      tab.addEventListener("click", () => switchLogTab(tab.dataset.tab));
    });

    // Clear logs
    dom.clearLogsBtn.addEventListener("click", clearAllLogs);

    // Submit & Clear All
    dom.submitBtn.addEventListener("click", submitReport);
    dom.clearAllBtn.addEventListener("click", handleClearAll);

    // Success overlay
    dom.newReportBtn.addEventListener("click", resetForm);
    dom.closeBtn.addEventListener("click", () => window.close());
    dom.downloadPdfBtn.addEventListener("click", handleDownloadPdf);
    dom.copyMarkdownBtn.addEventListener("click", handleCopyMarkdown);
    dom.copyJiraBtn.addEventListener("click", handleCopyJira);

    // My Reports
    dom.myReportsBtn.addEventListener("click", () => {
      chrome.tabs.create({ url: chrome.runtime.getURL("reports/reports.html") });
    });

    // Settings
    dom.settingsBtn.addEventListener("click", () => {
      chrome.tabs.create({ url: chrome.runtime.getURL("settings/settings.html") });
    });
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

  // ══════════════════════════════════════════════════════════════════════
  //  SCREENSHOTS
  // ══════════════════════════════════════════════════════════════════════

  async function captureScreenshot() {
    if (state.screenshots.length >= MAX_SCREENSHOTS) return;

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

      if (response.error) throw new Error(response.error);

      const screenshotId = BugStore.uuid();
      const entry = {
        id: screenshotId,
        bugId: null,
        imagePng: response.screenshot,
        fabricJson: null,
        order: state.screenshots.length,
        createdAt: new Date().toISOString(),
      };

      await ScreenshotStore.save(entry);

      state.screenshots.push({
        id: screenshotId,
        dataUrl: response.screenshot,
        order: entry.order,
      });

      renderScreenshotTray();
      updateScreenshotCounter();
      saveDraft();
    } catch (err) {
      console.error("Screenshot capture failed:", err);
    } finally {
      dom.captureBtn.disabled = false;
      dom.captureBtn.classList.remove("capturing");
      resetCaptureButton();
    }
  }

  async function snipScreenshot() {
    dom.snipBtn.disabled = true;
    
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) throw new Error("No active tab.");

      // Check if it's a restricted URL
      if (tab.url.startsWith("chrome://") || 
          tab.url.startsWith("chrome-extension://") || 
          tab.url.startsWith("edge://") || 
          tab.url.startsWith("about:") ||
          tab.url.startsWith("https://chrome.google.com/webstore")) {
        alert("Cannot snip on protected browser pages. Please use 'Capture' instead.");
        dom.snipBtn.disabled = false;
        return;
      }

      await saveDraft();
      
      // Try sending message, if it fails, inject the script dynamically
      try {
        await chrome.tabs.sendMessage(tab.id, { action: "START_SNIPPING" });
      } catch (err) {
        console.log("Content script not found, injecting dynamically...");
        try {
          await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["content/content.css"] });
          await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/content.js"] });
          await new Promise(r => setTimeout(r, 50)); // Wait for initialization
          await chrome.tabs.sendMessage(tab.id, { action: "START_SNIPPING" });
        } catch (injectErr) {
          alert("Could not initialize snipping tool on this page. Try refreshing the page.");
          throw injectErr;
        }
      }
      
      // Close popup to let user snip
      window.close();
    } catch (err) {
      console.error("Snipping failed:", err);
      dom.snipBtn.disabled = false;
    }
  }

  function resetCaptureButton() {
    if (state.screenshots.length >= MAX_SCREENSHOTS) {
      dom.captureBtn.disabled = true;
      dom.snipBtn.disabled = true;
      dom.captureBtn.title = "Maximum 10 screenshots reached";
      dom.snipBtn.title = "Maximum 10 screenshots reached";
      dom.captureBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
          <circle cx="12" cy="13" r="4"/>
        </svg>
        Max Reached`;
    } else {
      dom.captureBtn.disabled = false;
      dom.snipBtn.disabled = false;
      dom.captureBtn.title = "";
      dom.snipBtn.title = "";
      dom.captureBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
          <circle cx="12" cy="13" r="4"/>
        </svg>
        Capture`;
    }
  }

  function updateScreenshotCounter() {
    dom.ssCounter.textContent = `${state.screenshots.length} / ${MAX_SCREENSHOTS}`;
    if (state.screenshots.length > 0) {
      dom.removeAllSsBtn.classList.remove("hidden");
    } else {
      dom.removeAllSsBtn.classList.add("hidden");
    }
    resetCaptureButton();
  }

  function renderScreenshotTray() {
    dom.screenshotTray
      .querySelectorAll(".screenshot-thumb")
      .forEach((el) => el.remove());

    if (state.screenshots.length === 0) {
      dom.emptyTray.classList.remove("hidden");
      return;
    }

    dom.emptyTray.classList.add("hidden");

    state.screenshots.forEach((ss, idx) => {
      const thumb = document.createElement("div");
      thumb.className = "screenshot-thumb";
      thumb.dataset.id = ss.id;
      thumb.dataset.index = idx;
      thumb.draggable = true;
      thumb.innerHTML = `
        <img src="${ss.dataUrl}" alt="Screenshot ${idx + 1}">
        <span class="ss-number-badge">${idx + 1}</span>
        <div class="screenshot-actions">
          <button class="ss-action-btn ss-edit-btn" title="Edit" data-id="${ss.id}">✎</button>
          <button class="ss-action-btn ss-delete-btn" title="Delete" data-id="${ss.id}">✕</button>
        </div>
      `;

      // Edit button
      thumb.querySelector(".ss-edit-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        openEditor(ss.id);
      });

      // Delete button
      thumb.querySelector(".ss-delete-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        deleteScreenshot(ss.id);
      });

      // Drag-and-drop
      thumb.addEventListener("dragstart", onThumbDragStart);
      thumb.addEventListener("dragover", onThumbDragOver);
      thumb.addEventListener("drop", onThumbDrop);
      thumb.addEventListener("dragend", onThumbDragEnd);

      dom.screenshotTray.appendChild(thumb);
    });
  }

  // ── Screenshot Drag & Drop ─────────────────────────────────────────────
  let dragSrcIndex = null;

  function onThumbDragStart(e) {
    dragSrcIndex = parseInt(e.currentTarget.dataset.index, 10);
    e.currentTarget.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragSrcIndex);
  }

  function onThumbDragOver(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    e.currentTarget.classList.add("drag-over");
  }

  function onThumbDrop(e) {
    e.preventDefault();
    e.currentTarget.classList.remove("drag-over");
    const targetIndex = parseInt(e.currentTarget.dataset.index, 10);
    if (dragSrcIndex === null || dragSrcIndex === targetIndex) return;

    // Reorder state
    const [moved] = state.screenshots.splice(dragSrcIndex, 1);
    state.screenshots.splice(targetIndex, 0, moved);

    // Update order values
    state.screenshots.forEach((ss, i) => (ss.order = i));

    renderScreenshotTray();
  }

  function onThumbDragEnd(e) {
    e.currentTarget.classList.remove("dragging");
    dom.screenshotTray
      .querySelectorAll(".drag-over")
      .forEach((el) => el.classList.remove("drag-over"));
    dragSrcIndex = null;
  }

  function openEditor(screenshotId) {
    const editorUrl = chrome.runtime.getURL(`editor/editor.html?id=${screenshotId}`);
    chrome.tabs.create({ url: editorUrl });
  }

  async function deleteScreenshot(id) {
    await ScreenshotStore.remove(id);
    state.screenshots = state.screenshots.filter((s) => s.id !== id);
    state.screenshots.forEach((ss, i) => (ss.order = i));
    renderScreenshotTray();
    updateScreenshotCounter();
    saveDraft();
  }

  async function removeAllScreenshots() {
    if (!confirm("Remove all screenshots? This cannot be undone.")) return;
    for (const ss of state.screenshots) {
      await ScreenshotStore.remove(ss.id);
    }
    state.screenshots = [];
    renderScreenshotTray();
    updateScreenshotCounter();
    saveDraft();
  }

  // ══════════════════════════════════════════════════════════════════════
  //  STEPS TO REPRODUCE
  // ══════════════════════════════════════════════════════════════════════

  function addStep(focusNew = true) {
    const stepRows = dom.stepsContainer.querySelectorAll(".step-row");
    const num = stepRows.length + 1;

    const row = document.createElement("div");
    row.className = "step-row";
    row.dataset.step = num;
    row.draggable = true;
    row.innerHTML = `
      <span class="step-drag-handle" title="Drag to reorder">⠿</span>
      <span class="step-num">${num}.</span>
      <input type="text" class="step-input" placeholder="Step ${num}...">
      <button class="step-remove-btn" title="Remove step">&times;</button>
    `;

    bindStepEvents(row);
    dom.stepsContainer.appendChild(row);
    updateStepRemoveButtons();

    if (focusNew) {
      row.querySelector(".step-input").focus();
    }

    return row;
  }

  function bindStepEvents(row) {
    const input = row.querySelector(".step-input");
    const removeBtn = row.querySelector(".step-remove-btn");

    // Remove step
    removeBtn.addEventListener("click", () => {
      row.remove();
      renumberSteps();
      saveDraft();
    });

    // Auto-save on step text input
    input.addEventListener("input", debouncedSaveDraft);

    // Enter → create next step
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addStep();
      }

      // Backspace on empty → delete row and focus previous
      if (e.key === "Backspace" && input.value === "") {
        e.preventDefault();
        const rows = Array.from(dom.stepsContainer.querySelectorAll(".step-row"));
        const idx = rows.indexOf(row);
        if (rows.length <= 1) return; // keep at least one

        row.remove();
        renumberSteps();

        // Focus previous
        const remaining = dom.stepsContainer.querySelectorAll(".step-row");
        const focusIdx = Math.max(0, idx - 1);
        if (remaining[focusIdx]) {
          remaining[focusIdx].querySelector(".step-input").focus();
        }
      }
    });

    // Paste multi-line → split into steps
    input.addEventListener("paste", (e) => {
      const text = e.clipboardData.getData("text/plain");
      if (text.includes("\n")) {
        e.preventDefault();
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
        if (lines.length === 0) return;

        // Set first line in current input
        input.value = lines[0];

        // Add remaining lines as new steps
        for (let i = 1; i < lines.length; i++) {
          const newRow = addStep(false);
          newRow.querySelector(".step-input").value = lines[i];
        }
      }
    });

    // Step drag-and-drop
    row.addEventListener("dragstart", onStepDragStart);
    row.addEventListener("dragover", onStepDragOver);
    row.addEventListener("drop", onStepDrop);
    row.addEventListener("dragend", onStepDragEnd);
  }

  // ── Step Drag & Drop ───────────────────────────────────────────────────
  let stepDragSrc = null;

  function onStepDragStart(e) {
    stepDragSrc = e.currentTarget;
    e.currentTarget.classList.add("step-dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", "step");
  }

  function onStepDragOver(e) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    e.currentTarget.classList.add("step-drag-over");
  }

  function onStepDrop(e) {
    e.preventDefault();
    e.currentTarget.classList.remove("step-drag-over");
    const target = e.currentTarget;
    if (!stepDragSrc || stepDragSrc === target) return;

    // Reorder in DOM
    const rows = Array.from(dom.stepsContainer.querySelectorAll(".step-row"));
    const srcIdx = rows.indexOf(stepDragSrc);
    const tgtIdx = rows.indexOf(target);

    if (srcIdx < tgtIdx) {
      dom.stepsContainer.insertBefore(stepDragSrc, target.nextSibling);
    } else {
      dom.stepsContainer.insertBefore(stepDragSrc, target);
    }

    renumberSteps();
    saveDraft();
  }

  function onStepDragEnd(e) {
    e.currentTarget.classList.remove("step-dragging");
    dom.stepsContainer
      .querySelectorAll(".step-drag-over")
      .forEach((el) => el.classList.remove("step-drag-over"));
    stepDragSrc = null;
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
      .map((inp, i) => ({ order: i + 1, step: inp.value.trim() }))
      .filter((s) => s.step.length > 0);
  }

  // ══════════════════════════════════════════════════════════════════════
  //  LOGS
  // ══════════════════════════════════════════════════════════════════════

  async function fetchLogs() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab && tab.id) {
        try {
          const consoleResp = await chrome.tabs.sendMessage(tab.id, { type: "GET_CONSOLE_LOGS" });
          if (consoleResp && consoleResp.logs) {
            state.consoleLogs = consoleResp.logs.map((l, i) => ({ ...l, _id: `c${i}` }));
          }
        } catch {
          // Content script may not be injected
        }
      }

      const networkResp = await chrome.runtime.sendMessage({ type: "GET_NETWORK_LOGS" });
      if (networkResp && networkResp.logs) {
        state.networkLogs = networkResp.logs.map((l, i) => ({ ...l, _id: `n${i}` }));
      }
    } catch (err) {
      console.warn("Failed to fetch logs:", err);
    }

    updateLogsVisibility();
    renderLogsSummary();
    renderConsoleLogs();
    renderNetworkLogs();
  }

  function updateLogsVisibility() {
    const hasLogs = state.consoleLogs.length > 0 || state.networkLogs.length > 0;
    if (!hasLogs) {
      dom.logsSection.classList.add("hidden");
    } else {
      dom.logsSection.classList.remove("hidden");
    }
  }

  function renderLogsSummary() {
    const errorCount = state.consoleLogs.filter((l) => l.level === "error").length;
    const totalConsole = state.consoleLogs.length;
    const totalNetwork = state.networkLogs.length;

    const parts = [];
    if (errorCount > 0) {
      parts.push(`⚠ ${errorCount} error${errorCount !== 1 ? "s" : ""}`);
    } else if (totalConsole > 0) {
      parts.push(`${totalConsole} console log${totalConsole !== 1 ? "s" : ""}`);
    }

    if (totalNetwork > 0) {
      parts.push(`🌐 ${totalNetwork} request${totalNetwork !== 1 ? "s" : ""}`);
    }

    dom.logsSummaryText.textContent = parts.length > 0 ? parts.join(" · ") : "No logs";
  }

  function renderConsoleLogs() {
    if (state.consoleLogs.length === 0) {
      dom.consoleLogs.innerHTML = `<div class="log-empty">No console logs captured</div>`;
      return;
    }

    dom.consoleLogs.innerHTML = state.consoleLogs
      .map((log) => {
        const truncated = log.message.length > 300;
        const displayMsg = truncated ? log.message.substring(0, 300) : log.message;
        const checked = !state.excludedLogIds.has(log._id) ? "checked" : "";

        return `
        <div class="log-entry" data-log-id="${log._id}">
          <input type="checkbox" class="log-checkbox" data-id="${log._id}" ${checked} title="Include in report">
          <span class="log-level ${log.level}">${log.level}</span>
          <span class="log-message">${escapeHtml(displayMsg)}${truncated ? `<button class="log-expand-btn" data-full="${encodeURIComponent(log.message)}">…more</button>` : ""}</span>
        </div>
      `;
      })
      .join("");

    // Bind checkbox events
    dom.consoleLogs.querySelectorAll(".log-checkbox").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        if (e.target.checked) {
          state.excludedLogIds.delete(e.target.dataset.id);
        } else {
          state.excludedLogIds.add(e.target.dataset.id);
        }
      });
    });

    // Bind expand buttons
    dom.consoleLogs.querySelectorAll(".log-expand-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const msgEl = btn.parentElement;
        msgEl.innerHTML = escapeHtml(decodeURIComponent(btn.dataset.full));
      });
    });
  }

  function renderNetworkLogs() {
    if (state.networkLogs.length === 0) {
      dom.networkLogs.innerHTML = `<div class="log-empty">No network logs captured</div>`;
      return;
    }

    dom.networkLogs.innerHTML = state.networkLogs
      .map((log) => {
        const isError = log.status >= 400;
        const checked = !state.excludedLogIds.has(log._id) ? "checked" : "";
        const dur = log.duration != null ? `${log.duration}ms` : "";

        return `
        <div class="log-entry" data-log-id="${log._id}">
          <input type="checkbox" class="log-checkbox" data-id="${log._id}" ${checked} title="Include in report">
          <span class="net-status ${isError ? "err" : "ok"}">${log.status}</span>
          <span class="net-method">${log.method}</span>
          <span class="net-url" title="${escapeHtml(log.url)}">${escapeHtml(truncateUrl(log.url))}</span>
          ${dur ? `<span class="net-duration">${dur}</span>` : ""}
        </div>
      `;
      })
      .join("");

    dom.networkLogs.querySelectorAll(".log-checkbox").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        if (e.target.checked) {
          state.excludedLogIds.delete(e.target.dataset.id);
        } else {
          state.excludedLogIds.add(e.target.dataset.id);
        }
      });
    });
  }

  function toggleLogs() {
    dom.logsContent.classList.toggle("hidden");
    dom.toggleLogsBtn.classList.toggle("open");
  }

  function switchLogTab(tab) {
    $$(".log-tab:not(.log-tab-action)").forEach((t) => t.classList.remove("active"));
    document.querySelector(`.log-tab[data-tab="${tab}"]`).classList.add("active");

    if (tab === "console") {
      dom.consoleLogs.classList.remove("hidden");
      dom.networkLogs.classList.add("hidden");
    } else {
      dom.consoleLogs.classList.add("hidden");
      dom.networkLogs.classList.remove("hidden");
    }
  }

  async function clearAllLogs() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab && tab.id) {
        try {
          await chrome.tabs.sendMessage(tab.id, { type: "CLEAR_CONSOLE_LOGS" });
        } catch { /* ignore */ }
      }
      await chrome.runtime.sendMessage({ type: "CLEAR_NETWORK_LOGS" });
    } catch { /* ignore */ }

    state.consoleLogs = [];
    state.networkLogs = [];
    state.excludedLogIds.clear();

    updateLogsVisibility();
    renderLogsSummary();
    renderConsoleLogs();
    renderNetworkLogs();
  }

  // ══════════════════════════════════════════════════════════════════════
  //  ENVIRONMENT
  // ══════════════════════════════════════════════════════════════════════

  async function fetchEnvironment() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "GET_ENVIRONMENT" });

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

  // ══════════════════════════════════════════════════════════════════════
  //  FORM VALIDATION & SUBMIT
  // ══════════════════════════════════════════════════════════════════════

  function validateForm() {
    const title = dom.titleInput.value.trim();
    dom.submitBtn.disabled = title.length === 0;
  }

  async function submitReport() {
    // Show single-step warning (soft, non-blocking)
    const steps = getSteps();
    if (steps.length <= 1) {
      dom.stepWarning.classList.remove("hidden");
    } else {
      dom.stepWarning.classList.add("hidden");
    }

    dom.submitBtn.disabled = true;
    dom.submitBtn.innerHTML = `
      <svg class="spinning" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      Saving…`;

    try {
      const screenshotIds = state.screenshots.map((s) => s.id);

      // Filter out excluded logs
      const includedConsoleLogs = state.consoleLogs.filter((l) => !state.excludedLogIds.has(l._id));
      const includedNetworkLogs = state.networkLogs.filter((l) => !state.excludedLogIds.has(l._id));

      const bugData = {
        title: dom.titleInput.value.trim(),
        description: dom.descInput.value.trim(),
        stepsToReproduce: steps,
        screenshotIds,
        environment: state.environment,
        consoleLogs: includedConsoleLogs,
        networkLogs: includedNetworkLogs,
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

      // Store for export buttons
      state.lastSavedBug = bug;

      // Clear draft — report is saved
      await clearDraft();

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

  // ══════════════════════════════════════════════════════════════════════
  //  EXPORT
  // ══════════════════════════════════════════════════════════════════════

  async function handleDownloadPdf() {
    if (!state.lastSavedBug) return;

    dom.downloadPdfBtn.disabled = true;
    const origText = dom.downloadPdfBtn.innerHTML;
    dom.downloadPdfBtn.innerHTML = `
      <svg class="spinning" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      Generating…`;

    try {
      // Load screenshots
      const screenshots = [];
      for (const ssId of state.lastSavedBug.screenshotIds) {
        const ss = await ScreenshotStore.getById(ssId);
        if (ss) screenshots.push(ss);
      }

      await PdfExport.downloadPdf(state.lastSavedBug, screenshots);
    } catch (err) {
      console.error("PDF export failed:", err);
    } finally {
      dom.downloadPdfBtn.disabled = false;
      dom.downloadPdfBtn.innerHTML = origText;
    }
  }

  async function handleCopyMarkdown() {
    if (!state.lastSavedBug) return;

    try {
      await MarkdownExport.copyMarkdown(state.lastSavedBug);

      // Show feedback
      const origText = dom.copyMarkdownBtn.innerHTML;
      dom.copyMarkdownBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
        Copied!`;
      setTimeout(() => {
        dom.copyMarkdownBtn.innerHTML = origText;
      }, 2000);
    } catch (err) {
      console.error("Markdown copy failed:", err);
    }
  }

  async function handleCopyJira() {
    if (!state.lastSavedBug) return;

    dom.copyJiraBtn.disabled = true;
    const origText = dom.copyJiraBtn.innerHTML;
    dom.copyJiraBtn.innerHTML = `
      <svg class="spinning" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      Copying…`;

    try {
      // Load screenshots from IndexedDB
      const screenshots = [];
      if (state.lastSavedBug.screenshotIds) {
        for (const ssId of state.lastSavedBug.screenshotIds) {
          const ss = await ScreenshotStore.getById(ssId);
          if (ss) screenshots.push(ss);
        }
      }

      await MarkdownExport.copyJiraMarkup(state.lastSavedBug, screenshots);

      // Show feedback
      dom.copyJiraBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
        Copied!`;
      setTimeout(() => {
        dom.copyJiraBtn.disabled = false;
        dom.copyJiraBtn.innerHTML = origText;
      }, 2000);
    } catch (err) {
      console.error("Jira markup copy failed:", err);
      dom.copyJiraBtn.disabled = false;
      dom.copyJiraBtn.innerHTML = origText;
    }
  }


  // ══════════════════════════════════════════════════════════════════════
  //  RESET & CLEAR ALL
  // ══════════════════════════════════════════════════════════════════════

  async function handleClearAll() {
    if (!confirm("Clear everything? This will remove all form data, screenshots, and the current draft.")) return;

    // Delete all captured screenshots from IndexedDB
    for (const ss of state.screenshots) {
      await ScreenshotStore.remove(ss.id);
    }

    resetForm();
  }

  function resetForm() {
    dom.successOverlay.classList.add("hidden");

    // Clear persisted draft
    clearDraft();

    dom.titleInput.value = "";
    dom.descInput.value = "";

    // Reset steps
    dom.stepsContainer.innerHTML = "";
    const row = document.createElement("div");
    row.className = "step-row";
    row.dataset.step = "1";
    row.draggable = true;
    row.innerHTML = `
      <span class="step-drag-handle" title="Drag to reorder">⠿</span>
      <span class="step-num">1.</span>
      <input type="text" class="step-input" placeholder="First step...">
      <button class="step-remove-btn hidden" title="Remove step">&times;</button>
    `;
    bindStepEvents(row);
    dom.stepsContainer.appendChild(row);
    dom.stepWarning.classList.add("hidden");

    // Reset screenshots
    state.screenshots = [];
    state.lastSavedBug = null;
    renderScreenshotTray();
    updateScreenshotCounter();

    // Reset submit button
    dom.submitBtn.disabled = true;
    dom.submitBtn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
        <polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
      Submit Bug Report`;

    fetchLogs();
    fetchEnvironment();
  }

  // ══════════════════════════════════════════════════════════════════════
  //  SETTINGS & AUTO-PURGE
  // ══════════════════════════════════════════════════════════════════════

  async function loadSettings() {
    try {
      const result = await chrome.storage.sync.get("settings");
      const settings = result.settings || { autoPurgeDays: 30 };
      
      
      // we don't need to check autoPurgeToggle here anymore since we moved settings to a new page,
      // but let's keep it if dom.autoPurgeToggle still exists in popup DOM.
      if (dom.autoPurgeToggle) {
        dom.autoPurgeToggle.checked = settings.autoPurgeDays !== "never";
      }
    } catch {
      dom.severitySelect.value = "medium";
      dom.prioritySelect.value = "p3";
    }
  }

  async function saveSettings() {
    // This is handled in settings.js now, but keep stub for older code.
  }

  async function runAutoPurge() {
    try {
      const result = await chrome.storage.sync.get("settings");
      const settings = result.settings || { autoPurgeDays: 30 };
      if (settings.autoPurgeDays === "never" || !settings.autoPurgeDays) return;

      const days = parseInt(settings.autoPurgeDays, 10);
      if (isNaN(days)) return;

      const { count, purgedBugIds } = await BugStore.purgeOlderThan(days);

      for (const bugId of purgedBugIds) {
        await ScreenshotStore.removeByBugId(bugId);
      }

      if (count > 0) {
        dom.purgeText.textContent = `${count} old report${count !== 1 ? "s were" : " was"} cleared`;
        dom.purgeNotice.classList.remove("hidden");
      }
    } catch (err) {
      console.warn("Auto-purge failed:", err);
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  //  HELPERS
  // ══════════════════════════════════════════════════════════════════════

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

  // ══════════════════════════════════════════════════════════════════════
  //  DRAFT AUTO-SAVE / RESTORE
  // ══════════════════════════════════════════════════════════════════════

  let _draftTimer = null;

  /** Debounce draft saves to avoid excessive writes */
  function debouncedSaveDraft() {
    clearTimeout(_draftTimer);
    _draftTimer = setTimeout(saveDraft, 400);
  }

  /** Collect current form state into a serializable object */
  function getDraftData() {
    const steps = Array.from(dom.stepsContainer.querySelectorAll(".step-input"))
      .map((inp) => inp.value);

    return {
      title: dom.titleInput.value,
      description: dom.descInput.value,
      steps,
      screenshotIds: state.screenshots.map((s) => s.id),
      savedAt: Date.now(),
    };
  }

  /** Persist draft to chrome.storage.session */
  async function saveDraft() {
    try {
      const draft = getDraftData();
      await chrome.storage.session.set({ [DRAFT_KEY]: draft });
    } catch { /* ignore */ }
  }

  /** Clear persisted draft */
  async function clearDraft() {
    try {
      await chrome.storage.session.remove(DRAFT_KEY);
    } catch { /* ignore */ }
  }

  /** Restore draft from chrome.storage.session if one exists */
  async function restoreDraft() {
    try {
      const result = await chrome.storage.session.get(DRAFT_KEY);
      const draft = result[DRAFT_KEY];
      if (!draft) return;

      // Only restore drafts less than 24 hours old
      if (draft.savedAt && Date.now() - draft.savedAt > 24 * 60 * 60 * 1000) {
        await clearDraft();
        return;
      }

      // Restore form fields
      if (draft.title) dom.titleInput.value = draft.title;
      if (draft.description) dom.descInput.value = draft.description;

      // Restore steps
      if (draft.steps && draft.steps.length > 0) {
        dom.stepsContainer.innerHTML = "";
        draft.steps.forEach((stepText, i) => {
          const row = document.createElement("div");
          row.className = "step-row";
          row.dataset.step = i + 1;
          row.draggable = true;
          row.innerHTML = `
            <span class="step-drag-handle" title="Drag to reorder">⠿</span>
            <span class="step-num">${i + 1}.</span>
            <input type="text" class="step-input" placeholder="Step ${i + 1}...">
            <button class="step-remove-btn${draft.steps.length <= 1 ? ' hidden' : ''}" title="Remove step">&times;</button>
          `;
          row.querySelector(".step-input").value = stepText;
          bindStepEvents(row);
          dom.stepsContainer.appendChild(row);
        });
      }

      // Restore screenshots (load from IndexedDB using saved IDs)
      if (draft.screenshotIds && draft.screenshotIds.length > 0) {
        state.screenshots = [];
        for (const ssId of draft.screenshotIds) {
          const ss = await ScreenshotStore.getById(ssId);
          if (ss) {
            state.screenshots.push({
              id: ssId,
              dataUrl: ss.imagePng,
              order: state.screenshots.length,
            });
          }
        }
        renderScreenshotTray();
        updateScreenshotCounter();
      }

      // Show a subtle "Draft restored" indicator
      if (draft.title || draft.description || (draft.screenshotIds && draft.screenshotIds.length > 0)) {
        showDraftNotice();
      }
    } catch (err) {
      console.warn("Failed to restore draft:", err);
    }
  }

  /** Show a brief toast that draft was restored */
  function showDraftNotice() {
    const notice = document.createElement("div");
    notice.className = "draft-notice";
    notice.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
        <polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
      Draft restored
      <button class="draft-dismiss">&times;</button>
    `;
    document.querySelector(".popup-container").prepend(notice);
    notice.querySelector(".draft-dismiss").addEventListener("click", () => notice.remove());
    setTimeout(() => notice.remove(), 4000);
  }

  // Also save draft when popup is about to close
  window.addEventListener("beforeunload", () => {
    // Synchronous best-effort save
    const draft = getDraftData();
    chrome.storage.session.set({ [DRAFT_KEY]: draft });
  });

  // ── Inject utility CSS ─────────────────────────────────────────────────
  const style = document.createElement("style");
  style.textContent = `
    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    .spinning { animation: spin 0.8s linear infinite; }
    .capturing svg { animation: spin 1s linear infinite; }
    .draft-notice {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px;
      background: linear-gradient(135deg, #d1fae5 0%, #a7f3d0 100%);
      color: #065f46;
      font-size: 12px;
      font-weight: 600;
      border-radius: 8px;
      margin: 8px 16px 0;
      animation: slideDown 0.3s ease-out;
    }
    .draft-notice svg { color: #059669; flex-shrink: 0; }
    .draft-dismiss {
      margin-left: auto;
      background: none;
      border: none;
      color: #065f46;
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      padding: 0 2px;
      opacity: 0.6;
    }
    .draft-dismiss:hover { opacity: 1; }
    @keyframes slideDown {
      from { opacity: 0; transform: translateY(-8px); }
      to { opacity: 1; transform: translateY(0); }
    }
  `;
  document.head.appendChild(style);

  // ── Boot ───────────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", init);

