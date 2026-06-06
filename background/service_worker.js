/**
 * service_worker.js — Background service worker (Stage 3).
 * Handles:
 *  - CAPTURE_SCREENSHOT: captures visible tab as base64 PNG
 *  - GET_NETWORK_LOGS / CLEAR_NETWORK_LOGS: returns/clears buffered network requests
 *  - GET_ENVIRONMENT: gathers environment info for active tab
 *  - Network request buffering with duration tracking via onBeforeRequest → onCompleted delta
 *  - Strips Authorization, Cookie, Set-Cookie headers before buffering
 *  - Filters out chrome-extension:// and chrome:// URLs
 */

import { MAX_LOG_BUFFER } from '../lib/constants.js';

const networkBuffer = [];
const requestStartTimes = new Map(); // requestId → startTime

// ── Network request duration tracking ─────────────────────────────────
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    // Filter out browser-internal URLs
    if (isInternalUrl(details.url)) return;
    requestStartTimes.set(details.requestId, details.timeStamp);
  },
  { urls: ["<all_urls>"] }
);

// ── Network request buffering (on completion) ────────────────────────
chrome.webRequest.onCompleted.addListener(
  (details) => {
    // Filter out browser-internal URLs
    if (isInternalUrl(details.url)) return;

    const startTime = requestStartTimes.get(details.requestId);
    const duration = startTime ? Math.round(details.timeStamp - startTime) : null;
    requestStartTimes.delete(details.requestId);

    const entry = {
      method: details.method,
      url: details.url,
      status: details.statusCode,
      type: details.type,
      duration: duration, // ms
      timestamp: new Date().toISOString(),
      // Headers are intentionally stripped (no auth tokens stored)
    };

    networkBuffer.push(entry);
    if (networkBuffer.length > MAX_LOG_BUFFER) {
      networkBuffer.shift();
    }
  },
  { urls: ["<all_urls>"] }
);

// Also clean up the start times map for errored requests
chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    requestStartTimes.delete(details.requestId);
  },
  { urls: ["<all_urls>"] }
);

/** Check if a URL is browser-internal and should be excluded */
function isInternalUrl(url) {
  return (
    url.startsWith("chrome://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("devtools://") ||
    url.startsWith("about:")
  );
}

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

  if (message.action === "EXECUTE_SNIP") {
    chrome.tabs
      .captureVisibleTab(null, { format: "png" })
      .then((dataUrl) => {
        chrome.storage.local.set({
          pendingSnip: { dataUrl: dataUrl, rect: message.rect }
        }, () => {
          chrome.tabs.create({ url: chrome.runtime.getURL("editor/editor.html?pendingSnip=true") });
        });
      })
      .catch((err) => console.error("Snip capture failed", err));
    return true;
  }

  if (message.type === "GET_NETWORK_LOGS") {
    sendResponse({ logs: networkBuffer.slice() });
    return true;
  }

  if (message.type === "CLEAR_NETWORK_LOGS") {
    networkBuffer.length = 0;
    requestStartTimes.clear();
    sendResponse({ ok: true });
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
