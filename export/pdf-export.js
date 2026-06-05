/**
 * pdf-export.js — Client-side PDF export using jsPDF + html2canvas.
 * Builds a styled HTML template, renders to canvas, assembles multi-page PDF.
 * Called from popup.js after a bug report is saved.
 */

const PdfExport = (() => {
  /**
   * Generate and download a PDF for a bug report.
   * @param {Object} bug - The bug report object
   * @param {Array} screenshots - Array of { id, imagePng } objects
   */
  async function downloadPdf(bug, screenshots) {
    // Create the hidden report container
    const container = document.createElement("div");
    container.id = "pdf-render-container";
    container.style.cssText = `
      position: fixed; left: -9999px; top: 0;
      width: 794px; /* A4 width at 96 DPI */
      font-family: 'Segoe UI', Arial, sans-serif;
      background: #fff; color: #1a1a2e;
      padding: 0; margin: 0;
    `;
    document.body.appendChild(container);

    try {
      const pdf = new jspdf.jsPDF("p", "mm", "a4");
      const pageWidth = 210;
      const pageHeight = 297;
      const margin = 15;
      const contentWidth = pageWidth - margin * 2;
      let currentPage = 0;

      // ── Page 1: Summary ──────────────────────────────────────────
      container.innerHTML = buildSummaryPage(bug);
      await renderPageToPdf(pdf, container, currentPage, pageWidth, pageHeight);

      // ── Page 2..N: Screenshots (one per page) ────────────────────
      for (let i = 0; i < screenshots.length; i++) {
        currentPage++;
        pdf.addPage();
        container.innerHTML = buildScreenshotPage(screenshots[i], i + 1, screenshots.length);
        await renderPageToPdf(pdf, container, currentPage, pageWidth, pageHeight);
      }

      // ── Last Page: Logs (only if logs exist) ─────────────────────
      const hasConsoleLogs = bug.consoleLogs && bug.consoleLogs.length > 0;
      const hasNetworkLogs = bug.networkLogs && bug.networkLogs.length > 0;

      if (hasConsoleLogs || hasNetworkLogs) {
        currentPage++;
        pdf.addPage();
        container.innerHTML = buildLogsPage(bug);
        await renderPageToPdf(pdf, container, currentPage, pageWidth, pageHeight);
      }

      // Download
      const filename = `bug-report-${bug.id.substring(0, 8)}.pdf`;
      pdf.save(filename);
    } finally {
      document.body.removeChild(container);
    }
  }

  /** Render the container to canvas and add to PDF page */
  async function renderPageToPdf(pdf, container, pageIndex, pageWidth, pageHeight) {
    const canvas = await html2canvas(container, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      width: 794,
      windowWidth: 794,
    });

    const imgData = canvas.toDataURL("image/png");
    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    if (pageIndex > 0) {
      // Already added page
    }

    pdf.addImage(imgData, "PNG", 0, 0, imgWidth, Math.min(imgHeight, pageHeight));
  }

  // ── Page Builders ──────────────────────────────────────────────────────

  function buildSummaryPage(bug) {
    const severityColors = {
      critical: "#dc2626",
      high: "#ea580c",
      medium: "#ca8a04",
      low: "#16a34a",
    };
    const sevColor = severityColors[bug.severity] || "#ca8a04";
    const dateStr = new Date(bug.createdAt).toLocaleString();

    let stepsHtml = "";
    if (bug.stepsToReproduce && bug.stepsToReproduce.length > 0) {
      const steps = bug.stepsToReproduce.map((s, i) => {
        const text = typeof s === "object" ? s.step : s;
        return `<li style="margin-bottom:4px;color:#374151;">${escapeHtml(text)}</li>`;
      }).join("");
      stepsHtml = `
        <div style="margin-top:20px;">
          <h3 style="font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">Steps to Reproduce</h3>
          <ol style="margin:0;padding-left:20px;font-size:13px;line-height:1.6;">${steps}</ol>
        </div>
      `;
    }

    const envRows = bug.environment ? `
      <tr><td style="color:#6b7280;padding:4px 12px 4px 0;font-size:12px;">URL</td><td style="font-size:12px;color:#374151;word-break:break-all;">${escapeHtml(bug.environment.url || "—")}</td></tr>
      <tr><td style="color:#6b7280;padding:4px 12px 4px 0;font-size:12px;">Browser</td><td style="font-size:12px;color:#374151;">${escapeHtml(bug.environment.browser || "—")}</td></tr>
      <tr><td style="color:#6b7280;padding:4px 12px 4px 0;font-size:12px;">OS</td><td style="font-size:12px;color:#374151;">${escapeHtml(bug.environment.os || "—")}</td></tr>
      <tr><td style="color:#6b7280;padding:4px 12px 4px 0;font-size:12px;">Screen</td><td style="font-size:12px;color:#374151;">${escapeHtml(bug.environment.screenResolution || "—")}</td></tr>
      <tr><td style="color:#6b7280;padding:4px 12px 4px 0;font-size:12px;">Viewport</td><td style="font-size:12px;color:#374151;">${escapeHtml(bug.environment.viewport || "—")}</td></tr>
    ` : "";

    return `
      <div style="padding:40px 40px 30px 40px;">
        <!-- Header -->
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:24px;">
          <div style="font-size:28px;">🐛</div>
          <div>
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.5px;color:#6b7280;margin-bottom:2px;">Bug Report</div>
            <h1 style="font-size:20px;font-weight:700;color:#111827;margin:0;line-height:1.3;">${escapeHtml(bug.title)}</h1>
          </div>
        </div>

        <!-- Meta badges -->
        <div style="display:flex;gap:12px;margin-bottom:20px;flex-wrap:wrap;">
          <span style="display:inline-block;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:700;background:${sevColor}20;color:${sevColor};text-transform:uppercase;">${bug.severity}</span>
          <span style="display:inline-block;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:700;background:#7c5cfc20;color:#7c5cfc;text-transform:uppercase;">${(bug.priority || "p3").toUpperCase()}</span>
          <span style="display:inline-block;padding:4px 10px;border-radius:6px;font-size:11px;color:#6b7280;background:#f3f4f6;">${dateStr}</span>
          <span style="display:inline-block;padding:4px 10px;border-radius:6px;font-size:11px;color:#6b7280;background:#f3f4f6;">ID: ${bug.id.substring(0, 8)}</span>
        </div>

        <!-- Description -->
        ${bug.description ? `
          <div style="margin-top:16px;">
            <h3 style="font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">Description</h3>
            <p style="font-size:13px;line-height:1.6;color:#374151;white-space:pre-wrap;">${escapeHtml(bug.description)}</p>
          </div>
        ` : ""}

        ${stepsHtml}

        <!-- Environment -->
        ${envRows ? `
          <div style="margin-top:20px;">
            <h3 style="font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">Environment</h3>
            <table style="border-collapse:collapse;">${envRows}</table>
          </div>
        ` : ""}
      </div>
    `;
  }

  function buildScreenshotPage(screenshot, index, total) {
    return `
      <div style="padding:30px 40px;text-align:center;">
        <h3 style="font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-bottom:16px;">Screenshot ${index} of ${total}</h3>
        <img src="${screenshot.imagePng}" style="max-width:100%;max-height:850px;border:1px solid #e5e7eb;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,0.08);" />
      </div>
    `;
  }

  function buildLogsPage(bug) {
    let consoleHtml = "";
    if (bug.consoleLogs && bug.consoleLogs.length > 0) {
      const levelColors = { error: "#dc2626", warn: "#ca8a04", info: "#7c5cfc" };
      const rows = bug.consoleLogs
        .map((log) => {
          const c = levelColors[log.level] || "#6b7280";
          return `
            <tr>
              <td style="padding:4px 8px;font-size:10px;font-weight:700;color:${c};text-transform:uppercase;white-space:nowrap;">${log.level}</td>
              <td style="padding:4px 8px;font-size:11px;color:#374151;word-break:break-all;font-family:'Consolas',monospace;">${escapeHtml((log.message || "").substring(0, 300))}</td>
              <td style="padding:4px 8px;font-size:10px;color:#9ca3af;white-space:nowrap;">${escapeHtml(log.source || "")}</td>
            </tr>`;
        })
        .join("");

      consoleHtml = `
        <div style="margin-bottom:20px;">
          <h3 style="font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">Console Logs (${bug.consoleLogs.length})</h3>
          <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-radius:6px;overflow:hidden;">${rows}</table>
        </div>
      `;
    }

    let networkHtml = "";
    if (bug.networkLogs && bug.networkLogs.length > 0) {
      const rows = bug.networkLogs
        .map((log) => {
          const isErr = log.status >= 400;
          const statusColor = isErr ? "#dc2626" : "#16a34a";
          return `
            <tr>
              <td style="padding:4px 8px;font-size:10px;font-weight:700;color:${statusColor};">${log.status}</td>
              <td style="padding:4px 8px;font-size:10px;font-weight:700;color:#7c5cfc;">${log.method}</td>
              <td style="padding:4px 8px;font-size:11px;color:#374151;word-break:break-all;font-family:'Consolas',monospace;">${escapeHtml((log.url || "").substring(0, 80))}</td>
              <td style="padding:4px 8px;font-size:10px;color:#9ca3af;white-space:nowrap;">${log.duration != null ? log.duration + "ms" : "—"}</td>
            </tr>`;
        })
        .join("");

      networkHtml = `
        <div>
          <h3 style="font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;border-bottom:1px solid #e5e7eb;padding-bottom:6px;">Network Requests (${bug.networkLogs.length})</h3>
          <table style="width:100%;border-collapse:collapse;border:1px solid #e5e7eb;border-radius:6px;overflow:hidden;">${rows}</table>
        </div>
      `;
    }

    return `
      <div style="padding:30px 40px;">
        ${consoleHtml}
        ${networkHtml}
      </div>
    `;
  }

  function escapeHtml(str) {
    if (!str) return "";
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  return { downloadPdf };
})();

export { PdfExport };
