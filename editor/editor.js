/**
 * editor.js — Screenshot annotation editor using Fabric.js.
 * Opens as a full tab. Receives screenshotId via URL param.
 * Tools: Select, Text, Rectangle, Arrow, Color Picker, Undo, Delete.
 * Save exports canvas as PNG + saves fabric JSON back to IndexedDB.
 */

(() => {
  // ── State ──────────────────────────────────────────────────────────────
  let canvas = null;
  let screenshotId = null;
  let currentTool = "select";
  let currentColor = "#f43f5e";
  let isDrawing = false;
  let drawStartPoint = null;
  let activeShape = null;
  let undoStack = [];
  let originalImageDataUrl = null;

  // ── DOM References ─────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);

  const dom = {
    canvasEl:       $("#editor-canvas"),
    canvasArea:     $("#canvas-area"),
    canvasWrapper:  $("#canvas-wrapper"),
    loadingOverlay: $("#loading-overlay"),
    saveBtn:        $("#btn-save"),
    cancelBtn:      $("#btn-cancel"),
    undoBtn:        $("#tool-undo"),
    deleteBtn:      $("#tool-delete"),
    colorPicker:    $("#color-picker"),
    colorSwatch:    $("#color-swatch"),
  };

  const toolButtons = document.querySelectorAll(".tool-btn[data-tool]");

  // ── Initialization ─────────────────────────────────────────────────────
  async function init() {
    // Get screenshot ID from URL
    const params = new URLSearchParams(window.location.search);
    screenshotId = params.get("id");
    if (!screenshotId) {
      dom.loadingOverlay.innerHTML = `<p style="color:#f43f5e">Error: No screenshot ID provided</p>`;
      return;
    }

    // Load screenshot from IndexedDB
    const entry = await ScreenshotStore.getById(screenshotId);
    if (!entry) {
      dom.loadingOverlay.innerHTML = `<p style="color:#f43f5e">Error: Screenshot not found</p>`;
      return;
    }

    originalImageDataUrl = entry.imagePng;

    // Create Fabric canvas
    await setupCanvas(entry);

    // Bind events
    bindToolbar();
    bindCanvas();
    bindKeyboard();

    // Hide loading
    dom.loadingOverlay.classList.add("hidden");
  }

  // ── Canvas Setup ───────────────────────────────────────────────────────
  async function setupCanvas(entry) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        // Calculate canvas dimensions to fit the viewport
        const maxW = dom.canvasArea.clientWidth - 80;
        const maxH = dom.canvasArea.clientHeight - 40;
        let w = img.width;
        let h = img.height;

        if (w > maxW || h > maxH) {
          const ratio = Math.min(maxW / w, maxH / h);
          w = Math.floor(w * ratio);
          h = Math.floor(h * ratio);
        }

        dom.canvasEl.width = w;
        dom.canvasEl.height = h;

        canvas = new fabric.Canvas("editor-canvas", {
          width: w,
          height: h,
          selection: true,
          backgroundColor: "#000",
        });

        // Set background image
        const fabricImg = new fabric.Image(img, {
          scaleX: w / img.width,
          scaleY: h / img.height,
          originX: "left",
          originY: "top",
          selectable: false,
          evented: false,
        });

        canvas.setBackgroundImage(fabricImg, canvas.renderAll.bind(canvas));

        // If there's saved fabric JSON from a prior edit, restore objects
        if (entry.fabricJson && entry.fabricJson.objects && entry.fabricJson.objects.length > 0) {
          restoreFabricObjects(entry.fabricJson);
        }

        // Save initial state for undo
        saveUndoState();

        resolve();
      };
      img.src = entry.imagePng;
    });
  }

  function restoreFabricObjects(fabricJson) {
    // Restore only the objects, not the background
    const objects = fabricJson.objects || [];
    fabric.util.enlivenObjects(objects, (enlivenedObjects) => {
      enlivenedObjects.forEach((obj) => {
        canvas.add(obj);
      });
      canvas.renderAll();
    });
  }

  // ── Toolbar Binding ────────────────────────────────────────────────────
  function bindToolbar() {
    // Tool selection
    toolButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        setTool(btn.dataset.tool);
      });
    });

    // Color picker
    dom.colorPicker.addEventListener("input", (e) => {
      currentColor = e.target.value;
      dom.colorSwatch.style.background = currentColor;

      // Update selected object color
      const active = canvas.getActiveObject();
      if (active) {
        if (active.type === "i-text" || active.type === "textbox") {
          active.set("fill", currentColor);
        } else {
          active.set("stroke", currentColor);
        }
        canvas.renderAll();
      }
    });

    // Undo
    dom.undoBtn.addEventListener("click", undo);

    // Delete selected
    dom.deleteBtn.addEventListener("click", deleteSelected);

    // Save
    dom.saveBtn.addEventListener("click", saveAndClose);

    // Cancel
    dom.cancelBtn.addEventListener("click", () => {
      window.close();
    });
  }

  // ── Tool Selection ─────────────────────────────────────────────────────
  function setTool(tool) {
    currentTool = tool;

    // Update toolbar UI
    toolButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tool === tool);
    });

    // Configure canvas mode
    if (tool === "select") {
      canvas.isDrawingMode = false;
      canvas.selection = true;
      canvas.defaultCursor = "default";
      canvas.forEachObject((obj) => {
        obj.selectable = true;
        obj.evented = true;
      });
    } else {
      canvas.isDrawingMode = false;
      canvas.selection = false;
      canvas.defaultCursor = "crosshair";
      canvas.discardActiveObject();
      canvas.forEachObject((obj) => {
        obj.selectable = false;
        obj.evented = false;
      });
      canvas.renderAll();
    }
  }

  // ── Canvas Drawing Events ──────────────────────────────────────────────
  function bindCanvas() {
    canvas.on("mouse:down", onMouseDown);
    canvas.on("mouse:move", onMouseMove);
    canvas.on("mouse:up", onMouseUp);
    canvas.on("object:modified", () => saveUndoState());
  }

  function onMouseDown(opt) {
    if (currentTool === "select") return;

    const pointer = canvas.getPointer(opt.e);
    isDrawing = true;
    drawStartPoint = pointer;

    if (currentTool === "text") {
      addText(pointer);
      isDrawing = false;
      return;
    }

    if (currentTool === "rect") {
      activeShape = new fabric.Rect({
        left: pointer.x,
        top: pointer.y,
        width: 0,
        height: 0,
        fill: "transparent",
        stroke: currentColor,
        strokeWidth: 3,
        strokeUniform: true,
        rx: 4,
        ry: 4,
        selectable: false,
        evented: false,
      });
      canvas.add(activeShape);
    }

    if (currentTool === "arrow") {
      activeShape = createArrow(pointer.x, pointer.y, pointer.x, pointer.y);
      canvas.add(activeShape);
    }
  }

  function onMouseMove(opt) {
    if (!isDrawing || !activeShape) return;

    const pointer = canvas.getPointer(opt.e);

    if (currentTool === "rect") {
      const left = Math.min(drawStartPoint.x, pointer.x);
      const top = Math.min(drawStartPoint.y, pointer.y);
      const width = Math.abs(pointer.x - drawStartPoint.x);
      const height = Math.abs(pointer.y - drawStartPoint.y);

      activeShape.set({ left, top, width, height });
      canvas.renderAll();
    }

    if (currentTool === "arrow") {
      canvas.remove(activeShape);
      activeShape = createArrow(
        drawStartPoint.x,
        drawStartPoint.y,
        pointer.x,
        pointer.y
      );
      canvas.add(activeShape);
      canvas.renderAll();
    }
  }

  function onMouseUp() {
    if (!isDrawing) return;

    isDrawing = false;

    if (activeShape) {
      // Make the shape selectable after creation
      activeShape.set({ selectable: true, evented: true });
      canvas.setActiveObject(activeShape);
      activeShape = null;

      // Save state
      saveUndoState();

      // Switch back to select mode
      setTool("select");
    }

    drawStartPoint = null;
  }

  // ── Shape Creators ─────────────────────────────────────────────────────
  function addText(pointer) {
    const text = new fabric.IText("Bug note", {
      left: pointer.x,
      top: pointer.y,
      fontFamily: "Inter, Arial, sans-serif",
      fontSize: 16,
      fill: currentColor,
      fontWeight: "600",
      shadow: new fabric.Shadow({
        color: "rgba(0,0,0,0.5)",
        blur: 4,
        offsetX: 1,
        offsetY: 1,
      }),
      selectable: true,
      evented: true,
    });

    canvas.add(text);
    canvas.setActiveObject(text);
    text.enterEditing();
    text.selectAll();

    saveUndoState();
    setTool("select");
  }

  function createArrow(x1, y1, x2, y2) {
    const headLen = 14;
    const angle = Math.atan2(y2 - y1, x2 - x1);

    const line = new fabric.Line([x1, y1, x2, y2], {
      stroke: currentColor,
      strokeWidth: 3,
      selectable: false,
      evented: false,
    });

    const head = new fabric.Triangle({
      left: x2,
      top: y2,
      angle: (angle * 180) / Math.PI + 90,
      width: headLen,
      height: headLen,
      fill: currentColor,
      selectable: false,
      evented: false,
      originX: "center",
      originY: "center",
    });

    const group = new fabric.Group([line, head], {
      selectable: false,
      evented: false,
    });

    return group;
  }

  // ── Undo ───────────────────────────────────────────────────────────────
  function saveUndoState() {
    const json = canvas.toJSON();
    undoStack.push(JSON.stringify(json));
    // Limit stack size
    if (undoStack.length > 50) undoStack.shift();
  }

  function undo() {
    if (undoStack.length <= 1) return; // Keep at least the initial state

    undoStack.pop(); // Remove current state
    const prevState = undoStack[undoStack.length - 1];

    canvas.loadFromJSON(prevState, () => {
      canvas.renderAll();
    });
  }

  // ── Delete Selected ────────────────────────────────────────────────────
  function deleteSelected() {
    const active = canvas.getActiveObject();
    if (!active) return;

    if (active.type === "activeSelection") {
      active.forEachObject((obj) => canvas.remove(obj));
      canvas.discardActiveObject();
    } else {
      canvas.remove(active);
    }

    canvas.renderAll();
    saveUndoState();
  }

  // ── Keyboard Shortcuts ─────────────────────────────────────────────────
  function bindKeyboard() {
    document.addEventListener("keydown", (e) => {
      // Ignore if typing in a text object
      if (canvas && canvas.getActiveObject() &&
          canvas.getActiveObject().isEditing) {
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelected();
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        undo();
      }

      // Tool shortcuts
      if (e.key === "v" || e.key === "V") setTool("select");
      if (e.key === "t" || e.key === "T") setTool("text");
      if (e.key === "r" || e.key === "R") setTool("rect");
      if (e.key === "a" || e.key === "A") setTool("arrow");
    });
  }

  // ── Save & Close ──────────────────────────────────────────────────────
  async function saveAndClose() {
    dom.saveBtn.disabled = true;
    dom.saveBtn.innerHTML = `
      <svg class="spin-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      Saving…`;

    try {
      // Export canvas as PNG data URL
      const pngDataUrl = canvas.toDataURL({
        format: "png",
        quality: 1,
        multiplier: 1,
      });

      // Export fabric JSON for re-editing
      const fabricJson = canvas.toJSON();

      // Update IndexedDB entry
      const entry = await ScreenshotStore.getById(screenshotId);
      if (entry) {
        entry.imagePng = pngDataUrl;
        entry.fabricJson = fabricJson;
        await ScreenshotStore.save(entry);
      }

      // Notify popup (if open) that screenshot was updated
      try {
        await chrome.runtime.sendMessage({
          type: "SCREENSHOT_UPDATED",
          screenshotId: screenshotId,
        });
      } catch {
        // Popup might not be open, that's fine
      }

      // Close the tab
      window.close();
    } catch (err) {
      console.error("Failed to save:", err);
      dom.saveBtn.disabled = false;
      dom.saveBtn.innerHTML = `
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
          <polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>
        </svg>
        Save & Close`;
    }
  }

  // ── Add spin animation ─────────────────────────────────────────────────
  const style = document.createElement("style");
  style.textContent = `
    @keyframes editorSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    .spin-icon { animation: editorSpin 0.8s linear infinite; }
  `;
  document.head.appendChild(style);

  // ── Boot ───────────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", init);
})();
