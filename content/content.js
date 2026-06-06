/**
 * content.js — Injected into every page at document_start (Stage 2).
 * Wraps console.error, console.warn, console.info to capture logs.
 * Buffers last 50 entries. Responds to GET_CONSOLE_LOGS / CLEAR_CONSOLE_LOGS.
 * Detects SPA navigation via popstate + pushState/replaceState monkey-patching.
 */

(async () => {
  const constantsUrl = chrome.runtime.getURL('lib/constants.js');
  const { MAX_LOG_BUFFER } = await import(constantsUrl);

  const logBuffer = [];

  /**
   * Wrap a console method to intercept calls.
   * @param {string} level - "error" | "warn" | "info"
   */
  function wrapConsole(level) {
    const original = console[level].bind(console);
    console[level] = function (...args) {
      // Capture the log entry
      const sourceInfo = getSource();
      const entry = {
        level,
        message: args
          .map((a) => {
            try {
              return typeof a === "object" ? JSON.stringify(a) : String(a);
            } catch {
              return String(a);
            }
          })
          .join(" "),
        source: sourceInfo.source,
        lineNumber: sourceInfo.lineNumber,
        timestamp: new Date().toISOString(),
      };
      logBuffer.push(entry);
      // Keep only last MAX_LOG_BUFFER entries
      if (logBuffer.length > MAX_LOG_BUFFER) {
        logBuffer.shift();
      }
      // Call the original console method
      original.apply(console, args);
    };
  }

  /** Try to extract source file:line from stack trace */
  function getSource() {
    try {
      const stack = new Error().stack;
      // Skip the first two lines (Error + wrapConsole wrapper)
      const lines = stack.split("\n");
      const callerLine = lines[3] || lines[2] || "";
      const match = callerLine.match(/(?:at\s+)?(.+):(\d+):\d+/);
      if (match) {
        return {
          source: match[1].trim(),
          lineNumber: parseInt(match[2], 10),
        };
      }
      return { source: "unknown", lineNumber: null };
    } catch {
      return { source: "unknown", lineNumber: null };
    }
  }

  // Wrap the three console methods
  wrapConsole("error");
  wrapConsole("warn");
  wrapConsole("info");

  // ── Clear buffer on navigation ─────────────────────────────────────────
  window.addEventListener("beforeunload", () => {
    logBuffer.length = 0;
  });

  // ── SPA navigation detection ───────────────────────────────────────────
  // Detect pushState / replaceState for SPA navigation
  function wrapHistoryMethod(method) {
    const original = history[method].bind(history);
    history[method] = function (...args) {
      logBuffer.length = 0;
      return original.apply(history, args);
    };
  }

  wrapHistoryMethod("pushState");
  wrapHistoryMethod("replaceState");

  // Also detect back/forward via popstate
  window.addEventListener("popstate", () => {
    logBuffer.length = 0;
  });

  // ── Message handling ───────────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "GET_CONSOLE_LOGS") {
      sendResponse({ logs: logBuffer.slice() });
      return true;
    }
    if (message.type === "CLEAR_CONSOLE_LOGS") {
      logBuffer.length = 0;
      sendResponse({ ok: true });
      return true;
    }

    if (message.action === "START_SNIPPING") {
      startSnipping();
      sendResponse({ ok: true });
      return true;
    }
  });

  // ── Snipping Tool Logic ────────────────────────────────────────────────
  function startSnipping() {
    if (document.getElementById("bug-reporter-snip-overlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "bug-reporter-snip-overlay";

    const canvas = document.createElement("canvas");
    canvas.id = "bug-reporter-snip-canvas";
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    overlay.appendChild(canvas);

    const selectionBox = document.createElement("div");
    selectionBox.id = "bug-reporter-snip-selection";
    selectionBox.style.display = "none";
    overlay.appendChild(selectionBox);

    document.body.appendChild(overlay);

    const ctx = canvas.getContext("2d");
    
    let isDrawing = false;
    let startX = 0;
    let startY = 0;

    function drawMask(x, y, w, h) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (w > 0 && h > 0) {
        ctx.clearRect(x, y, w, h);
      }
    }

    // Initial full dark mask
    drawMask(0, 0, 0, 0);

    function onMouseDown(e) {
      isDrawing = true;
      startX = e.clientX;
      startY = e.clientY;
      selectionBox.style.display = "block";
      selectionBox.style.left = startX + "px";
      selectionBox.style.top = startY + "px";
      selectionBox.style.width = "0px";
      selectionBox.style.height = "0px";
    }

    function onMouseMove(e) {
      if (!isDrawing) return;
      const currentX = e.clientX;
      const currentY = e.clientY;
      
      const x = Math.min(startX, currentX);
      const y = Math.min(startY, currentY);
      const w = Math.abs(currentX - startX);
      const h = Math.abs(currentY - startY);

      selectionBox.style.left = x + "px";
      selectionBox.style.top = y + "px";
      selectionBox.style.width = w + "px";
      selectionBox.style.height = h + "px";

      drawMask(x, y, w, h);
    }

    function onMouseUp(e) {
      if (!isDrawing) return;
      isDrawing = false;
      
      const currentX = e.clientX;
      const currentY = e.clientY;
      
      // Calculate final bounding box in CSS pixels
      const x = Math.min(startX, currentX);
      const y = Math.min(startY, currentY);
      const w = Math.abs(currentX - startX);
      const h = Math.abs(currentY - startY);

      cleanup();

      if (w < 10 || h < 10) {
        // Too small, ignore
        return;
      }

      // Convert CSS pixels to physical device pixels for the background crop
      const dpr = window.devicePixelRatio || 1;
      const rect = {
        x: Math.round(x * dpr),
        y: Math.round(y * dpr),
        width: Math.round(w * dpr),
        height: Math.round(h * dpr),
      };

      // Wait a tiny bit for the overlay to be fully removed from screen render
      setTimeout(() => {
        chrome.runtime.sendMessage({ action: "EXECUTE_SNIP", rect });
      }, 50);
    }

    function cleanup() {
      overlay.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.removeChild(overlay);
    }

    overlay.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }
})();
