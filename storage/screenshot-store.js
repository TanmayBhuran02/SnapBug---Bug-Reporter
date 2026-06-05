/**
 * screenshot-store.js — IndexedDB abstraction for screenshot blobs.
 * Uses the idb library for a promise-based IndexedDB API.
 */
import { DB_NAME, DB_STORE_SCREENSHOTS } from '../lib/constants.js';

export const ScreenshotStore = (() => {
  const DB_VERSION = 1;

  let _dbPromise = null;

  /** Open / create the database (singleton) */
  function getDb() {
    if (!_dbPromise) {
      _dbPromise = idb.openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(DB_STORE_SCREENSHOTS)) {
            const store = db.createObjectStore(DB_STORE_SCREENSHOTS, { keyPath: "id" });
            store.createIndex("bugId", "bugId", { unique: false });
          }
        },
      });
    }
    return _dbPromise;
  }

  /** Save a screenshot entry */
  async function save(entry) {
    try {
      const db = await getDb();
      await db.put(DB_STORE_SCREENSHOTS, entry);
      return entry;
    } catch (err) {
      throw new Error("Failed to save screenshot to database. " + err.message);
    }
  }

  /** Get a screenshot by ID */
  async function getById(id) {
    const db = await getDb();
    return (await db.get(DB_STORE_SCREENSHOTS, id)) || null;
  }

  /** Get all screenshots for a given bug ID */
  async function getByBugId(bugId) {
    const db = await getDb();
    return db.getAllFromIndex(DB_STORE_SCREENSHOTS, "bugId", bugId);
  }

  /** Get all screenshots */
  async function getAll() {
    const db = await getDb();
    return db.getAll(DB_STORE_SCREENSHOTS);
  }

  /** Delete a screenshot by ID */
  async function remove(id) {
    const db = await getDb();
    await db.delete(DB_STORE_SCREENSHOTS, id);
  }

  /** Delete all screenshots that belong to a given bug ID */
  async function removeByBugId(bugId) {
    const db = await getDb();
    const tx = db.transaction(DB_STORE_SCREENSHOTS, "readwrite");
    const store = tx.objectStore(DB_STORE_SCREENSHOTS);
    const index = store.index("bugId");
    let cursor = await index.openCursor(bugId);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
  }

  /** Delete screenshots by a list of IDs */
  async function removeByIds(ids) {
    const db = await getDb();
    const tx = db.transaction(DB_STORE_SCREENSHOTS, "readwrite");
    const store = tx.objectStore(DB_STORE_SCREENSHOTS);
    for (const id of ids) {
      await store.delete(id);
    }
    await tx.done;
  }

  /** Clear entire store */
  async function clearAll() {
    const db = await getDb();
    await db.clear(DB_STORE_SCREENSHOTS);
  }

  return { save, getById, getByBugId, getAll, remove, removeByBugId, removeByIds, clearAll };
})();
