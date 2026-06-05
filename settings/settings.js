import { BugStore } from '../storage/bug-store.js';
import { ScreenshotStore } from '../storage/screenshot-store.js';

(() => {
  const dom = {
    autoPurgeDays: document.getElementById('auto-purge-days'),
    defaultSeverity: document.getElementById('default-severity'),
    defaultPriority: document.getElementById('default-priority'),
    clearAllBtn: document.getElementById('btn-clear-all'),
    confirmOverlay: document.getElementById('confirm-overlay'),
    confirmCancel: document.getElementById('btn-cancel-clear'),
    confirmClear: document.getElementById('btn-confirm-clear'),
  };

  async function loadSettings() {
    try {
      const result = await chrome.storage.sync.get("settings");
      const settings = result.settings || { autoPurgeDays: "30", defaultSeverity: "medium", defaultPriority: "p3" };
      
      dom.autoPurgeDays.value = settings.autoPurgeDays || "30";
      dom.defaultSeverity.value = settings.defaultSeverity || "medium";
      dom.defaultPriority.value = settings.defaultPriority || "p3";
    } catch (err) {
      console.error("Failed to load settings:", err);
    }
  }

  async function saveSettings() {
    const settings = {
      autoPurgeDays: dom.autoPurgeDays.value,
      defaultSeverity: dom.defaultSeverity.value,
      defaultPriority: dom.defaultPriority.value,
    };
    await chrome.storage.sync.set({ settings });
  }

  function bindEvents() {
    dom.autoPurgeDays.addEventListener('change', saveSettings);
    dom.defaultSeverity.addEventListener('change', saveSettings);
    dom.defaultPriority.addEventListener('change', saveSettings);

    dom.clearAllBtn.addEventListener('click', () => {
      dom.confirmOverlay.classList.remove('hidden');
    });

    dom.confirmCancel.addEventListener('click', () => {
      dom.confirmOverlay.classList.add('hidden');
    });

    dom.confirmClear.addEventListener('click', async () => {
      // Clear chrome.storage.local
      await chrome.storage.local.clear();
      // Clear IndexedDB
      await ScreenshotStore.clearAll();
      
      dom.confirmOverlay.classList.add('hidden');
      alert("All local data has been permanently deleted.");
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await loadSettings();
    bindEvents();
  });
})();
