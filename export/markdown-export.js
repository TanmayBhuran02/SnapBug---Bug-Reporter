/**
 * markdown-export.js — Generates Markdown and rich HTML representations of a bug report.
 * Markdown: copies plain text via navigator.clipboard.writeText().
 * Jira/Rich: copies HTML via navigator.clipboard.write() with text/html MIME type,
 *            which Jira's modern WYSIWYG editor interprets correctly on paste.
 * No external dependencies.
 */

const MarkdownExport = (() => {
  // ── Markdown ──────────────────────────────────────────────────────────

  async function copyMarkdown(bug) {
    const md = generateMarkdown(bug);
    await navigator.clipboard.writeText(md);
  }

  function generateMarkdown(bug) {
    const lines = [];
    const dateStr = new Date(bug.createdAt).toLocaleString();

    lines.push(`# 🐛 Bug Report: ${bug.title}`);
    lines.push("");

    lines.push(`| Field | Value |`);
    lines.push(`| --- | --- |`);
    lines.push(`| **ID** | \`${bug.id.substring(0, 8)}\` |`);
    lines.push(`| **Severity** | ${capitalize(bug.severity)} |`);
    lines.push(`| **Priority** | ${(bug.priority || "P3").toUpperCase()} |`);
    lines.push(`| **Reported** | ${dateStr} |`);
    lines.push("");

    if (bug.description) {
      lines.push(`## Description`);
      lines.push("");
      lines.push(bug.description);
      lines.push("");
    }

    if (bug.stepsToReproduce && bug.stepsToReproduce.length > 0) {
      lines.push(`## Steps to Reproduce`);
      lines.push("");
      bug.stepsToReproduce.forEach((s, i) => {
        const text = typeof s === "object" ? s.step : s;
        if (text && text.trim()) {
          lines.push(`${i + 1}. ${text}`);
        }
      });
      lines.push("");
    }

    if (bug.environment) {
      const env = bug.environment;
      lines.push(`## Environment`);
      lines.push("");
      lines.push(`| Property | Value |`);
      lines.push(`| --- | --- |`);
      if (env.url) lines.push(`| **URL** | ${env.url} |`);
      if (env.pageTitle) lines.push(`| **Page** | ${env.pageTitle} |`);
      if (env.browser) lines.push(`| **Browser** | ${env.browser} |`);
      if (env.os) lines.push(`| **OS** | ${env.os} |`);
      if (env.screenResolution) lines.push(`| **Screen** | ${env.screenResolution} |`);
      if (env.viewport) lines.push(`| **Viewport** | ${env.viewport} |`);
      lines.push("");
    }

    if (bug.screenshotIds && bug.screenshotIds.length > 0) {
      lines.push(`## Screenshots`);
      lines.push("");
      lines.push(`*${bug.screenshotIds.length} screenshot(s) attached (available in extension storage)*`);
      lines.push("");
    }

    if (bug.consoleLogs && bug.consoleLogs.length > 0) {
      lines.push(`## Console Logs (${bug.consoleLogs.length})`);
      lines.push("");
      lines.push("```");
      bug.consoleLogs.forEach((log) => {
        const msg = (log.message || "").substring(0, 200);
        lines.push(`[${(log.level || "").toUpperCase()}] ${msg} (${log.source || "unknown"})`);
      });
      lines.push("```");
      lines.push("");
    }

    if (bug.networkLogs && bug.networkLogs.length > 0) {
      lines.push(`## Network Requests (${bug.networkLogs.length})`);
      lines.push("");
      lines.push(`| Status | Method | URL | Duration |`);
      lines.push(`| --- | --- | --- | --- |`);
      bug.networkLogs.forEach((log) => {
        const url = (log.url || "").substring(0, 60);
        const dur = log.duration != null ? `${log.duration}ms` : "—";
        lines.push(`| ${log.status} | ${log.method} | \`${url}\` | ${dur} |`);
      });
      lines.push("");
    }

    return lines.join("\n");
  }

  // ── Rich HTML (for Jira / Confluence / Google Docs paste) ─────────────

  /**
   * Generate rich HTML from a bug report.
   * @param {Object} bug - The bug report object
   * @param {Array} screenshots - Array of screenshot objects with .imagePng (base64 dataURL)
   * @returns {string} HTML string
   */
  function generateRichHtml(bug, screenshots) {
    const dateStr = new Date(bug.createdAt).toLocaleString();
    const esc = escapeHtml;
    const parts = [];

    // Title
    parts.push(`<h1>🐛 Bug Report: ${esc(bug.title)}</h1>`);

    // Meta table
    parts.push(`<table><tbody>`);
    parts.push(`<tr><td><strong>ID</strong></td><td><code>${esc(bug.id.substring(0, 8))}</code></td></tr>`);
    parts.push(`<tr><td><strong>Severity</strong></td><td>${esc(capitalize(bug.severity))}</td></tr>`);
    parts.push(`<tr><td><strong>Priority</strong></td><td>${esc((bug.priority || "P3").toUpperCase())}</td></tr>`);
    parts.push(`<tr><td><strong>Reported</strong></td><td>${esc(dateStr)}</td></tr>`);
    if (bug.tags && bug.tags.length > 0) {
      parts.push(`<tr><td><strong>Tags</strong></td><td>${esc(bug.tags.join(", "))}</td></tr>`);
    }
    parts.push(`</tbody></table>`);

    // Description
    if (bug.description) {
      parts.push(`<h2>Description</h2>`);
      parts.push(`<p>${esc(bug.description).replace(/\n/g, "<br>")}</p>`);
    }

    // Steps to Reproduce
    if (bug.stepsToReproduce && bug.stepsToReproduce.length > 0) {
      parts.push(`<h2>Steps to Reproduce</h2>`);
      parts.push(`<ol>`);
      bug.stepsToReproduce.forEach((s) => {
        const text = typeof s === "object" ? s.step : s;
        if (text && text.trim()) {
          parts.push(`<li>${esc(text)}</li>`);
        }
      });
      parts.push(`</ol>`);
    }

    // Environment
    if (bug.environment) {
      const env = bug.environment;
      parts.push(`<h2>Environment</h2>`);
      parts.push(`<table><tbody>`);
      if (env.url) parts.push(`<tr><td><strong>URL</strong></td><td>${esc(env.url)}</td></tr>`);
      if (env.pageTitle) parts.push(`<tr><td><strong>Page</strong></td><td>${esc(env.pageTitle)}</td></tr>`);
      if (env.browser) parts.push(`<tr><td><strong>Browser</strong></td><td>${esc(env.browser)}</td></tr>`);
      if (env.os) parts.push(`<tr><td><strong>OS</strong></td><td>${esc(env.os)}</td></tr>`);
      if (env.screenResolution) parts.push(`<tr><td><strong>Screen</strong></td><td>${esc(env.screenResolution)}</td></tr>`);
      if (env.viewport) parts.push(`<tr><td><strong>Viewport</strong></td><td>${esc(env.viewport)}</td></tr>`);
      parts.push(`</tbody></table>`);
    }

    // Screenshots
    if (screenshots && screenshots.length > 0) {
      parts.push(`<h2>Screenshots</h2>`);
      screenshots.forEach((ss, i) => {
        if (ss && ss.imagePng) {
          parts.push(`<p><strong>Screenshot ${i + 1}:</strong></p>`);
          parts.push(`<p><img src="${ss.imagePng}" alt="Screenshot ${i + 1}" style="max-width:600px;border:1px solid #ccc;border-radius:4px;" /></p>`);
        }
      });
    }

    // Console Logs
    if (bug.consoleLogs && bug.consoleLogs.length > 0) {
      parts.push(`<h2>Console Logs (${bug.consoleLogs.length})</h2>`);
      parts.push(`<table><thead><tr><th>Level</th><th>Message</th><th>Source</th></tr></thead><tbody>`);
      bug.consoleLogs.forEach((log) => {
        const msg = esc((log.message || "").substring(0, 200));
        const level = esc((log.level || "").toUpperCase());
        const src = esc(log.source || "unknown");
        parts.push(`<tr><td>${level}</td><td><code>${msg}</code></td><td>${src}</td></tr>`);
      });
      parts.push(`</tbody></table>`);
    }

    // Network Logs
    if (bug.networkLogs && bug.networkLogs.length > 0) {
      parts.push(`<h2>Network Requests (${bug.networkLogs.length})</h2>`);
      parts.push(`<table><thead><tr><th>Status</th><th>Method</th><th>URL</th><th>Duration</th></tr></thead><tbody>`);
      bug.networkLogs.forEach((log) => {
        const url = esc((log.url || "").substring(0, 80));
        const dur = log.duration != null ? `${log.duration}ms` : "—";
        const statusColor = log.status >= 400 ? "color:red;" : "";
        parts.push(`<tr><td style="${statusColor}">${log.status}</td><td>${esc(log.method)}</td><td><code>${url}</code></td><td>${dur}</td></tr>`);
      });
      parts.push(`</tbody></table>`);
    }

    return parts.join("\n");
  }

  /**
   * Copy rich HTML + plain text fallback to clipboard.
   * @param {Object} bug - The bug report object
   * @param {Array} screenshots - Array of screenshot objects with .imagePng
   */
  async function copyJiraMarkup(bug, screenshots) {
    const html = generateRichHtml(bug, screenshots || []);
    const plainText = generatePlainTextSummary(bug);

    try {
      const htmlBlob = new Blob([html], { type: "text/html" });
      const textBlob = new Blob([plainText], { type: "text/plain" });
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": htmlBlob,
          "text/plain": textBlob,
        }),
      ]);
    } catch {
      // Fallback: copy plain text if ClipboardItem is not supported
      await navigator.clipboard.writeText(plainText);
    }
  }

  /**
   * Generate a plain-text summary as fallback for the clipboard.
   */
  function generatePlainTextSummary(bug) {
    const lines = [];
    const dateStr = new Date(bug.createdAt).toLocaleString();

    lines.push(`🐛 Bug Report: ${bug.title}`);
    lines.push(`ID: ${bug.id.substring(0, 8)}`);
    lines.push(`Severity: ${capitalize(bug.severity)}`);
    lines.push(`Priority: ${(bug.priority || "P3").toUpperCase()}`);
    lines.push(`Reported: ${dateStr}`);
    lines.push("");

    if (bug.description) {
      lines.push(`Description:`);
      lines.push(bug.description);
      lines.push("");
    }

    if (bug.stepsToReproduce && bug.stepsToReproduce.length > 0) {
      lines.push(`Steps to Reproduce:`);
      bug.stepsToReproduce.forEach((s, i) => {
        const text = typeof s === "object" ? s.step : s;
        if (text && text.trim()) lines.push(`${i + 1}. ${text}`);
      });
      lines.push("");
    }

    if (bug.environment) {
      const env = bug.environment;
      lines.push(`Environment:`);
      if (env.url) lines.push(`  URL: ${env.url}`);
      if (env.browser) lines.push(`  Browser: ${env.browser}`);
      if (env.os) lines.push(`  OS: ${env.os}`);
      lines.push("");
    }

    return lines.join("\n");
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  function capitalize(str) {
    if (!str) return "";
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function escapeHtml(str) {
    if (!str) return "";
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  return { copyMarkdown, generateMarkdown, copyJiraMarkup, generateRichHtml };
})();

export { MarkdownExport };

