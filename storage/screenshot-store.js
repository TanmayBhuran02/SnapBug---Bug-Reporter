/**
 * screenshot-store.js — IndexedDB abstraction for screenshot blobs.
 * Uses the idb library for a promise-based IndexedDB API.
 * DB: "BugReporterDB", Store: "screenshots"
 */

const ScreenshotStore = (() => {
  const DB_NAME = "BugReporterDB";
  const STORE_NAME = "screenshots";
  const DB_VERSION = 1;

  let _dbPromise = null;

  /** Open / create the database (singleton) */
  function getDb() {
    if (!_dbPromise) {
      _dbPromise = idb.openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
            store.createIndex("bugId", "bugId", { unique: false });
          }
        },
      });
    }
    return _dbPromise;
  }

  /** Save a screenshot entry */
  async function save(entry) {
    const db = await getDb();
    await db.put(STORE_NAME, entry);
    return entry;
  }

  /** Get a screenshot by ID */
  async function getById(id) {
    const db = await getDb();
    return (await db.get(STORE_NAME, id)) || null;
  }

  /** Get all screenshots for a given bug ID */
  async function getByBugId(bugId) {
    const db = await getDb();
    return db.getAllFromIndex(STORE_NAME, "bugId", bugId);
  }

  /** Get all screenshots */
  async function getAll() {
    const db = await getDb();
    return db.getAll(STORE_NAME);
  }

  /** Delete a screenshot by ID */
  async function remove(id) {
    const db = await getDb();
    await db.delete(STORE_NAME, id);
  }

  /** Delete all screenshots that belong to a given bug ID */
  async function removeByBugId(bugId) {
    const db = await getDb();
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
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
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    for (const id of ids) {
      await store.delete(id);
    }
    await tx.done;
  }

  return { save, getById, getByBugId, getAll, remove, removeByBugId, removeByIds };
})();
