/**
 * markdown-export.js — Generates a Markdown representation of a bug report.
 * Copies to clipboard using navigator.clipboard.writeText().
 * No external dependencies.
 */

const MarkdownExport = (() => {
  /**
   * Generate Markdown string from a bug report and copy to clipboard.
   * @param {Object} bug - The bug report object
   * @returns {Promise<void>}
   */
  async function copyMarkdown(bug) {
    const md = generateMarkdown(bug);
    await navigator.clipboard.writeText(md);
  }

  /**
   * Generate Markdown string from a bug report.
   * @param {Object} bug - The bug report object
   * @returns {string} Markdown text
   */
  function generateMarkdown(bug) {
    const lines = [];
    const dateStr = new Date(bug.createdAt).toLocaleString();

    // Title
    lines.push(`# 🐛 Bug Report: ${bug.title}`);
    lines.push("");

    // Meta
    lines.push(`| Field | Value |`);
    lines.push(`| --- | --- |`);
    lines.push(`| **ID** | \`${bug.id.substring(0, 8)}\` |`);
    lines.push(`| **Severity** | ${capitalize(bug.severity)} |`);
    lines.push(`| **Priority** | ${(bug.priority || "P3").toUpperCase()} |`);
    lines.push(`| **Reported** | ${dateStr} |`);
    lines.push("");

    // Description
    if (bug.description) {
      lines.push(`## Description`);
      lines.push("");
      lines.push(bug.description);
      lines.push("");
    }

    // Steps to Reproduce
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

    // Environment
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

    // Screenshots note
    if (bug.screenshotIds && bug.screenshotIds.length > 0) {
      lines.push(`## Screenshots`);
      lines.push("");
      lines.push(`*${bug.screenshotIds.length} screenshot(s) attached (available in extension storage)*`);
      lines.push("");
    }

    // Console Logs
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

    // Network Logs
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

  function capitalize(str) {
    if (!str) return "";
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function generateJiraMarkup(bug) {
    const lines = [];
    const dateStr = new Date(bug.createdAt).toLocaleString();

    lines.push(`h1. 🐛 Bug Report: ${bug.title}`);
    lines.push("");

    lines.push(`|| Field || Value ||`);
    lines.push(`| *ID* | ${bug.id.substring(0, 8)} |`);
    lines.push(`| *Severity* | ${capitalize(bug.severity)} |`);
    lines.push(`| *Priority* | ${(bug.priority || "P3").toUpperCase()} |`);
    lines.push(`| *Reported* | ${dateStr} |`);
    lines.push("");

    if (bug.description) {
      lines.push(`h2. Description`);
      lines.push(bug.description);
      lines.push("");
    }

    if (bug.stepsToReproduce && bug.stepsToReproduce.length > 0) {
      lines.push(`h2. Steps to Reproduce`);
      bug.stepsToReproduce.forEach((s, i) => {
        const text = typeof s === "object" ? s.step : s;
        if (text && text.trim()) lines.push(`# ${text}`);
      });
      lines.push("");
    }

    if (bug.environment) {
      const env = bug.environment;
      lines.push(`h2. Environment`);
      lines.push(`|| Property || Value ||`);
      if (env.url) lines.push(`| *URL* | ${env.url} |`);
      if (env.pageTitle) lines.push(`| *Page* | ${env.pageTitle} |`);
      if (env.browser) lines.push(`| *Browser* | ${env.browser} |`);
      if (env.os) lines.push(`| *OS* | ${env.os} |`);
      if (env.screenResolution) lines.push(`| *Screen* | ${env.screenResolution} |`);
      if (env.viewport) lines.push(`| *Viewport* | ${env.viewport} |`);
      lines.push("");
    }

    return lines.join("\n");
  }

  async function copyJiraMarkup(bug) {
    const jira = generateJiraMarkup(bug);
    await navigator.clipboard.writeText(jira);
  }

  return { copyMarkdown, generateMarkdown, copyJiraMarkup, generateJiraMarkup };
})();

export { MarkdownExport };
