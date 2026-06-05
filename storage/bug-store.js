/**
 * bug-store.js — chrome.storage.local abstraction for bug report metadata.
 * Key: "bugs" → Array of bug objects.
 */

const BugStore = (() => {
  const STORAGE_KEY = "bugs";

  /** Generate a UUID v4 */
  function uuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  /** Get all bugs */
  async function getAll() {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    return result[STORAGE_KEY] || [];
  }

  /** Get a single bug by ID */
  async function getById(id) {
    const bugs = await getAll();
    return bugs.find((b) => b.id === id) || null;
  }

  /** Create and persist a new bug report, returns the created bug */
  async function create(bugData) {
    const bugs = await getAll();
    const now = new Date().toISOString();
    const bug = {
      id: uuid(),
      title: bugData.title || "",
      description: bugData.description || "",
      stepsToReproduce: bugData.stepsToReproduce || [],
      severity: bugData.severity || "medium",
      priority: bugData.priority || "p3",
      screenshotIds: bugData.screenshotIds || [],
      environment: bugData.environment || {},
      consoleLogs: bugData.consoleLogs || [],
      networkLogs: bugData.networkLogs || [],
      createdAt: now,
      exported: false,
    };
    bugs.push(bug);
    await chrome.storage.local.set({ [STORAGE_KEY]: bugs });
    return bug;
  }

  /** Update a bug by ID (partial merge) */
  async function update(id, partial) {
    const bugs = await getAll();
    const idx = bugs.findIndex((b) => b.id === id);
    if (idx === -1) return null;
    bugs[idx] = { ...bugs[idx], ...partial };
    await chrome.storage.local.set({ [STORAGE_KEY]: bugs });
    return bugs[idx];
  }

  /** Delete a bug by ID */
  async function remove(id) {
    let bugs = await getAll();
    bugs = bugs.filter((b) => b.id !== id);
    await chrome.storage.local.set({ [STORAGE_KEY]: bugs });
  }

  /** Purge bugs older than `days` days. Returns count of purged bugs. */
  async function purgeOlderThan(days) {
    const bugs = await getAll();
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const keep = [];
    const purgedIds = [];
    for (const bug of bugs) {
      if (new Date(bug.createdAt).getTime() < cutoff) {
        purgedIds.push(bug.id);
      } else {
        keep.push(bug);
      }
    }
    if (purgedIds.length > 0) {
      await chrome.storage.local.set({ [STORAGE_KEY]: keep });
    }
    return { count: purgedIds.length, purgedBugIds: purgedIds };
  }

  return { getAll, getById, create, update, remove, purgeOlderThan, uuid };
})();
