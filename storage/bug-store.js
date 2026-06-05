/**
 * bug-store.js — chrome.storage.local abstraction for bug report metadata.
 */
import { STORAGE_KEY_BUGS, STORAGE_KEY_TAGS } from '../lib/constants.js';

export const BugStore = (() => {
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
    const result = await chrome.storage.local.get(STORAGE_KEY_BUGS);
    return result[STORAGE_KEY_BUGS] || [];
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
      tags: bugData.tags || [],
      createdAt: now,
      exported: false,
    };
    bugs.push(bug);
    try {
      await chrome.storage.local.set({ [STORAGE_KEY_BUGS]: bugs });
    } catch (err) {
      if (err.message.includes("QUOTA_BYTES_PER_ITEM") || err.message.includes("quota")) {
        throw new Error("Storage full. Please export and delete old reports.");
      }
      throw err;
    }
    return bug;
  }

  /** Update a bug by ID (partial merge) */
  async function update(id, partial) {
    const bugs = await getAll();
    const idx = bugs.findIndex((b) => b.id === id);
    if (idx === -1) return null;
    bugs[idx] = { ...bugs[idx], ...partial };
    try {
      await chrome.storage.local.set({ [STORAGE_KEY_BUGS]: bugs });
    } catch (err) {
      if (err.message.includes("QUOTA") || err.message.includes("quota")) {
        throw new Error("Storage full. Please export and delete old reports.");
      }
      throw err;
    }
    return bugs[idx];
  }

  /** Delete a bug by ID */
  async function remove(id) {
    let bugs = await getAll();
    bugs = bugs.filter((b) => b.id !== id);
    await chrome.storage.local.set({ [STORAGE_KEY_BUGS]: bugs });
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
      await chrome.storage.local.set({ [STORAGE_KEY_BUGS]: keep });
    }
    return { count: purgedIds.length, purgedBugIds: purgedIds };
  }

  /** Get all tags globally used */
  async function getAllTags() {
    const result = await chrome.storage.local.get(STORAGE_KEY_TAGS);
    return result[STORAGE_KEY_TAGS] || [];
  }

  /** Add new tags to the global list if they don't exist */
  async function addGlobalTags(newTags) {
    if (!newTags || newTags.length === 0) return;
    const existingTags = await getAllTags();
    const tagSet = new Set(existingTags);
    let updated = false;
    for (const tag of newTags) {
      const cleanTag = tag.trim().toLowerCase();
      if (cleanTag && !tagSet.has(cleanTag)) {
        tagSet.add(cleanTag);
        updated = true;
      }
    }
    if (updated) {
      await chrome.storage.local.set({ [STORAGE_KEY_TAGS]: Array.from(tagSet) });
    }
  }

  return { getAll, getById, create, update, remove, purgeOlderThan, uuid, getAllTags, addGlobalTags };
})();
