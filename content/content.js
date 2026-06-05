/**
 * content.js — Injected into every page at document_start.
 * Wraps console.error, console.warn, console.info to capture logs.
 * Buffers last 50 entries. Responds to GET_CONSOLE_LOGS messages.
 */

(() => {
  const MAX_BUFFER = 50;
  const logBuffer = [];

  /**
   * Wrap a console method to intercept calls.
   * @param {string} level - "error" | "warn" | "info"
   */
  function wrapConsole(level) {
    const original = console[level].bind(console);
    console[level] = function (...args) {
      // Capture the log entry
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
        source: getSource(),
        timestamp: new Date().toISOString(),
      };
      logBuffer.push(entry);
      // Keep only last MAX_BUFFER entries
      if (logBuffer.length > MAX_BUFFER) {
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
      const match = callerLine.match(/(?:at\s+)?(.+:\d+:\d+)/);
      return match ? match[1].trim() : "unknown";
    } catch {
      return "unknown";
    }
  }

  // Wrap the three console methods
  wrapConsole("error");
  wrapConsole("warn");
  wrapConsole("info");

  // Clear buffer on navigation
  window.addEventListener("beforeunload", () => {
    logBuffer.length = 0;
  });

  // Respond to messages from popup / background
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "GET_CONSOLE_LOGS") {
      sendResponse({ logs: logBuffer.slice() });
      return true; // keep the message channel open for async
    }
  });
})();
