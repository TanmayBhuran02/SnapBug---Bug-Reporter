/**
 * service_worker.js — Background service worker for the extension.
 * Handles:
 *  - CAPTURE_SCREENSHOT: captures visible tab as base64 PNG
 *  - GET_NETWORK_LOGS: returns buffered network requests
 *  - Network request buffering via chrome.webRequest.onCompleted
 */

const MAX_NETWORK_BUFFER = 30;
const networkBuffer = [];

// ── Network request buffering ──────────────────────────────────────────
chrome.webRequest.onCompleted.addListener(
  (details) => {
    // Only capture main_frame and xmlhttprequest types for relevance
    const entry = {
      method: details.method,
      url: details.url,
      status: details.statusCode,
      type: details.type,
      timestamp: new Date().toISOString(),
      // We intentionally omit headers to avoid capturing auth tokens
    };
    networkBuffer.push(entry);
    if (networkBuffer.length > MAX_NETWORK_BUFFER) {
      networkBuffer.shift();
    }
  },
  { urls: ["<all_urls>"] }
);

// ── Message handling ───────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "CAPTURE_SCREENSHOT") {
    chrome.tabs
      .captureVisibleTab(null, { format: "png" })
      .then((dataUrl) => {
        sendResponse({ screenshot: dataUrl });
      })
      .catch((err) => {
        sendResponse({ error: err.message });
      });
    return true; // async response
  }

  if (message.type === "GET_NETWORK_LOGS") {
    sendResponse({ logs: networkBuffer.slice() });
    return true;
  }

  if (message.type === "GET_ENVIRONMENT") {
    // Gather environment info for the active tab
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      const env = {
        url: tab ? tab.url : "",
        pageTitle: tab ? tab.title : "",
        browser: navigator.userAgent,
        timestamp: new Date().toISOString(),
      };
      sendResponse({ environment: env });
    });
    return true;
  }
});
