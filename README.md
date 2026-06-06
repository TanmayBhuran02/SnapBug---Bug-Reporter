# SnapBug - Bug Reporter

A fully local, firewall-safe browser extension to capture, annotate, and organize bug reports without relying on any external backend or network requests. Built with enterprise security in mind.

## Features
- **Local Storage & Auto-Save:** All data lives on the user's device (`chrome.storage.local` and IndexedDB). The popup auto-saves your draft in the background so you never lose your progress.
- **In-Page Snipping Tool:** Activate a crosshair overlay to capture specific UI regions, bypassing the need for OS-level snipping tools.
- **Screenshot Editor:** Built-in full-page annotation tools (rectangles, arrows, text, stroke adjustment, undo/redo).
- **Network & Console Logs:** Automatically buffers console errors/warnings and network requests with duration tracking.
- **Export Formats:** Generate styled, multi-page PDFs, or one-click copy Markdown/Jira-compatible Rich HTML directly to your clipboard.
- **Auto-purge:** Automatically deletes old reports to save storage space.

## Folder Structure
- `/assets`: Icons and static images.
- `/background`: Service worker for buffering network logs and managing API requests.
- `/content`: Content script injected into every page to intercept `console` methods and detect SPA navigation.
- `/editor`: The full-page Canvas editor for annotating screenshots (`Fabric.js`).
- `/export`: Modules for generating PDFs (`jsPDF` + `html2canvas`) and Markdown/Jira formatting.
- `/lib`: Third-party dependencies bundled locally (no CDNs used).
- `/popup`: The extension popup UI where bugs are recorded.
- `/reports`: A dedicated tab to view, filter, sort, and bulk-delete bug reports.
- `/settings`: Extension settings (auto-purge limits, defaults, clear data).
- `/storage`: Abstractions for `chrome.storage.local` (metadata) and IndexedDB (large screenshot blobs).

## Storage Model
To adhere to Chrome's extension limits, data is split into two layers:
1. **`chrome.storage.local`**: Stores lightweight JSON metadata (Bug title, logs, environment context). Limited to 10MB.
2. **IndexedDB (`idb`)**: Stores heavy base64 image blobs (Screenshots) and cropped snippets. Can handle hundreds of megabytes.

## Loading Unpacked in Chrome
If you want to run this locally for development:
1. Open Chrome and navigate to `chrome://extensions`.
2. Toggle **Developer mode** in the top right corner.
3. Click **Load unpacked** in the top left.
4. Select the directory containing this `README.md` file.

## Enterprise Distribution (.crx)
This extension uses zero external network calls (`host_permissions: []`), making it ideal for strict firewall environments.

To package and distribute internally:
1. Go to `chrome://extensions` with Developer mode enabled.
2. Click **Pack extension**.
3. Select this folder. Chrome will generate a `.crx` file and a `.pem` private key file.
4. **Important:** Save the `.pem` file securely. You will need it to publish updates.
5. You can now distribute the `.crx` file to your team via internal IT policies (e.g., Google Workspace Admin Console or Windows Group Policy).
