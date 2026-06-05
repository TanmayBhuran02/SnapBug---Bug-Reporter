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
  });
})();
