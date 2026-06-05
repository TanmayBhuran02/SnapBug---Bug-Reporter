import { BugStore } from '../storage/bug-store.js';
import { ScreenshotStore } from '../storage/screenshot-store.js';
import { PdfExport } from '../export/pdf-export.js';
import { MarkdownExport } from '../export/markdown-export.js';

(() => {
  // ── DOM References ─────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const dom = {
    viewList: $("#view-list"),
    viewDetail: $("#view-detail"),
    btnBack: $("#btn-back"),
    tableBody: $("#reports-table-body"),
    emptyState: $("#empty-state"),
    filterSearch: $("#filter-search"),
    filterSeverity: $("#filter-severity"),
    filterExported: $("#filter-exported"),
    sortBy: $("#sort-by"),
    btnBulkDelete: $("#btn-bulk-delete"),

    // Detail View
    detailTitle: $("#detail-title"),
    detailSeverity: $("#detail-severity"),
    detailPriority: $("#detail-priority"),
    detailDate: $("#detail-date"),
    btnEditToggle: $("#btn-edit-toggle"),
    btnExportPdf: $("#btn-export-pdf"),
    btnExportMd: $("#btn-export-md"),
    btnExportJira: $("#btn-export-jira"),
    detailDesc: $("#detail-description"),
    detailSteps: $("#detail-steps"),
    detailEnv: $("#detail-env"),
    detailTags: $("#detail-tags"),
    detailConsole: $("#detail-console"),
    detailNetwork: $("#detail-network"),
    ssCount: $("#ss-count"),
    ssThumbs: $("#detail-screenshots-thumb"),
    ssPreview: $("#detail-screenshot-preview"),
    previewImg: $("#preview-img"),
  };

  let allBugs = [];
  let currentBug = null;

  async function init() {
    bindEvents();
    await loadBugs();
  }

  function bindEvents() {
    dom.filterSearch.addEventListener("input", renderTable);
    dom.filterSeverity.addEventListener("change", renderTable);
    dom.filterExported.addEventListener("change", renderTable);
    dom.sortBy.addEventListener("change", renderTable);

    dom.btnBulkDelete.addEventListener("click", handleBulkDelete);
    dom.btnBack.addEventListener("click", showListView);

    dom.btnExportPdf.addEventListener("click", handlePdfExport);
    dom.btnExportMd.addEventListener("click", handleMdExport);
    dom.btnExportJira.addEventListener("click", handleJiraExport);
  }

  async function loadBugs() {
    allBugs = await BugStore.getAll();
    renderTable();
  }

  function renderTable() {
    const search = dom.filterSearch.value.toLowerCase();
    const severity = dom.filterSeverity.value;
    const exported = dom.filterExported.value;
    const sort = dom.sortBy.value;

    // Filter
    let filtered = allBugs.filter(b => {
      if (search && !b.title.toLowerCase().includes(search)) return false;
      if (severity !== "all" && b.severity !== severity) return false;
      if (exported !== "all") {
        if (exported === "exported" && !b.exported) return false;
        if (exported === "pending" && b.exported) return false;
      }
      return true;
    });

    // Sort
    filtered.sort((a, b) => {
      if (sort === "date-desc") return new Date(b.createdAt) - new Date(a.createdAt);
      if (sort === "date-asc") return new Date(a.createdAt) - new Date(b.createdAt);
      if (sort === "title") return a.title.localeCompare(b.title);
      if (sort === "severity") {
        const order = { critical: 4, high: 3, medium: 2, low: 1 };
        return (order[b.severity] || 0) - (order[a.severity] || 0);
      }
      return 0;
    });

    dom.tableBody.innerHTML = "";

    if (filtered.length === 0) {
      dom.emptyState.classList.remove("hidden");
    } else {
      dom.emptyState.classList.add("hidden");
      filtered.forEach(bug => {
        const tr = document.createElement("tr");
        const dateStr = new Date(bug.createdAt).toLocaleDateString();
        
        let urlShort = bug.environment?.url || "—";
        if (urlShort.length > 30) urlShort = urlShort.substring(0, 27) + "...";

        tr.innerHTML = `
          <td style="font-weight:500;">${escapeHtml(bug.title)}</td>
          <td><span class="badge badge-${bug.severity}">${bug.severity}</span></td>
          <td><span class="badge badge-priority">${(bug.priority || "p3").toUpperCase()}</span></td>
          <td title="${escapeHtml(bug.environment?.url || "")}">${escapeHtml(urlShort)}</td>
          <td>${dateStr}</td>
          <td>${bug.exported ? "✓ Yes" : "– No"}</td>
          <td>
            <button class="action-btn view-btn" title="View">👁️ View</button>
            <button class="action-btn delete delete-btn" title="Delete">✕</button>
          </td>
        `;

        tr.querySelector(".view-btn").addEventListener("click", () => showDetailView(bug));
        tr.querySelector(".delete-btn").addEventListener("click", async () => {
          if (confirm("Are you sure you want to delete this report?")) {
            await BugStore.remove(bug.id);
            await ScreenshotStore.removeByBugId(bug.id);
            await loadBugs();
          }
        });

        dom.tableBody.appendChild(tr);
      });
    }
  }

  async function handleBulkDelete() {
    const exportedBugs = allBugs.filter(b => b.exported);
    if (exportedBugs.length === 0) {
      alert("No exported reports to delete.");
      return;
    }
    if (confirm(`Are you sure you want to delete all ${exportedBugs.length} exported reports?`)) {
      for (const bug of exportedBugs) {
        await BugStore.remove(bug.id);
        await ScreenshotStore.removeByBugId(bug.id);
      }
      await loadBugs();
    }
  }

  // ── Detail View ────────────────────────────────────────────────────────

  function showListView() {
    dom.viewDetail.classList.remove("active");
    dom.viewDetail.classList.add("hidden");
    dom.viewList.classList.add("active");
    dom.viewList.classList.remove("hidden");
    dom.btnBack.classList.add("hidden");
    currentBug = null;
    loadBugs(); // Reload in case it was exported
  }

  async function showDetailView(bug) {
    currentBug = bug;
    dom.viewList.classList.remove("active");
    dom.viewList.classList.add("hidden");
    dom.viewDetail.classList.add("active");
    dom.viewDetail.classList.remove("hidden");
    dom.btnBack.classList.remove("hidden");

    dom.detailTitle.textContent = bug.title;
    dom.detailSeverity.className = `badge badge-${bug.severity}`;
    dom.detailSeverity.textContent = bug.severity;
    dom.detailPriority.className = `badge badge-priority`;
    dom.detailPriority.textContent = (bug.priority || "p3").toUpperCase();
    dom.detailDate.textContent = new Date(bug.createdAt).toLocaleString();

    dom.detailDesc.textContent = bug.description || "No description provided.";
    
    dom.detailSteps.innerHTML = "";
    if (bug.stepsToReproduce && bug.stepsToReproduce.length > 0) {
      bug.stepsToReproduce.forEach(s => {
        const text = typeof s === "object" ? s.step : s;
        if (text) {
          const li = document.createElement("li");
          li.textContent = text;
          dom.detailSteps.appendChild(li);
        }
      });
    } else {
      dom.detailSteps.innerHTML = "<li>No steps provided.</li>";
    }

    const env = bug.environment || {};
    dom.detailEnv.innerHTML = `
      <tr><td>URL</td><td>${escapeHtml(env.url || "—")}</td></tr>
      <tr><td>Browser</td><td>${escapeHtml(env.browser || "—")}</td></tr>
      <tr><td>OS</td><td>${escapeHtml(env.os || "—")}</td></tr>
      <tr><td>Screen</td><td>${escapeHtml(env.screenResolution || "—")}</td></tr>
      <tr><td>Viewport</td><td>${escapeHtml(env.viewport || "—")}</td></tr>
    `;

    dom.detailTags.innerHTML = "";
    if (bug.tags && bug.tags.length > 0) {
      bug.tags.forEach(t => {
        const span = document.createElement("span");
        span.className = "tag-pill";
        span.textContent = t;
        dom.detailTags.appendChild(span);
      });
    } else {
      dom.detailTags.innerHTML = '<span style="color:#9ca3af;font-size:13px;">No tags</span>';
    }

    // Screenshots
    dom.ssThumbs.innerHTML = "";
    dom.ssPreview.classList.add("hidden");
    dom.ssCount.textContent = bug.screenshotIds.length;
    
    if (bug.screenshotIds.length > 0) {
      for (let i = 0; i < bug.screenshotIds.length; i++) {
        const ss = await ScreenshotStore.getById(bug.screenshotIds[i]);
        if (ss) {
          const img = document.createElement("img");
          img.src = ss.imagePng;
          img.className = "ss-thumb";
          if (i === 0) {
            img.classList.add("active");
            dom.previewImg.src = ss.imagePng;
            dom.ssPreview.classList.remove("hidden");
          }
          img.addEventListener("click", () => {
            dom.ssThumbs.querySelectorAll(".ss-thumb").forEach(e => e.classList.remove("active"));
            img.classList.add("active");
            dom.previewImg.src = ss.imagePng;
          });
          dom.ssThumbs.appendChild(img);
        }
      }
    }

    // Console logs
    dom.detailConsole.innerHTML = "";
    if (bug.consoleLogs && bug.consoleLogs.length > 0) {
      bug.consoleLogs.forEach(log => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td style="color:${log.level==='error'?'#dc2626':(log.level==='warn'?'#ca8a04':'#7c5cfc')};text-transform:uppercase;font-weight:700;">${log.level}</td>
          <td style="font-family:monospace;word-break:break-all;">${escapeHtml(log.message.substring(0, 300))}</td>
          <td style="color:#9ca3af;">${escapeHtml(log.source)}</td>
        `;
        dom.detailConsole.appendChild(tr);
      });
    } else {
      dom.detailConsole.innerHTML = '<tr><td colspan="3" style="text-align:center;color:#9ca3af;">No console logs captured</td></tr>';
    }

    // Network logs
    dom.detailNetwork.innerHTML = "";
    if (bug.networkLogs && bug.networkLogs.length > 0) {
      bug.networkLogs.forEach(log => {
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td style="color:${log.status>=400?'#dc2626':'#16a34a'};font-weight:700;">${log.status}</td>
          <td style="font-weight:700;">${log.method}</td>
          <td style="font-family:monospace;word-break:break-all;">${escapeHtml(log.url.substring(0,100))}</td>
          <td>${log.duration != null ? log.duration + "ms" : "—"}</td>
        `;
        dom.detailNetwork.appendChild(tr);
      });
    } else {
      dom.detailNetwork.innerHTML = '<tr><td colspan="4" style="text-align:center;color:#9ca3af;">No network logs captured</td></tr>';
    }
  }

  // ── Exports ────────────────────────────────────────────────────────────

  async function handlePdfExport() {
    if (!currentBug) return;
    const origHtml = dom.btnExportPdf.innerHTML;
    dom.btnExportPdf.innerHTML = "Generating...";
    dom.btnExportPdf.disabled = true;
    try {
      const screenshots = [];
      for (const id of currentBug.screenshotIds) {
        const ss = await ScreenshotStore.getById(id);
        if (ss) screenshots.push(ss);
      }
      await PdfExport.downloadPdf(currentBug, screenshots);
      await markExported();
    } catch (e) {
      console.error(e);
      alert("Failed to export PDF.");
    } finally {
      dom.btnExportPdf.innerHTML = origHtml;
      dom.btnExportPdf.disabled = false;
    }
  }

  async function handleMdExport() {
    if (!currentBug) return;
    try {
      await MarkdownExport.copyMarkdown(currentBug);
      const origHtml = dom.btnExportMd.innerHTML;
      dom.btnExportMd.innerHTML = "Copied!";
      setTimeout(() => { dom.btnExportMd.innerHTML = origHtml; }, 2000);
      await markExported();
    } catch (e) {
      console.error(e);
      alert("Failed to copy Markdown.");
    }
  }

  async function handleJiraExport() {
    if (!currentBug) return;
    const origHtml = dom.btnExportJira.innerHTML;
    dom.btnExportJira.innerHTML = "Copying...";
    dom.btnExportJira.disabled = true;
    try {
      const screenshots = [];
      for (const id of currentBug.screenshotIds) {
        const ss = await ScreenshotStore.getById(id);
        if (ss) screenshots.push(ss);
      }
      await MarkdownExport.copyJiraMarkup(currentBug, screenshots);
      dom.btnExportJira.innerHTML = "Copied!";
      setTimeout(() => { dom.btnExportJira.innerHTML = origHtml; dom.btnExportJira.disabled = false; }, 2000);
      await markExported();
    } catch (e) {
      console.error(e);
      dom.btnExportJira.innerHTML = origHtml;
      dom.btnExportJira.disabled = false;
      alert("Failed to copy Jira format.");
    }
  }


  async function markExported() {
    if (!currentBug.exported) {
      currentBug = await BugStore.update(currentBug.id, { exported: true });
    }
  }

  function escapeHtml(str) {
    if (!str) return "";
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  document.addEventListener("DOMContentLoaded", init);
})();
