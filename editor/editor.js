/**
 * editor.js — Screenshot annotation editor using Fabric.js (Stage 3).
 * Opens as a full tab. Receives screenshotId via URL param.
 * Tools: Select, Text, Rectangle, Arrow, Color Picker, Stroke Slider, Undo/Redo, Delete, Clear All.
 * Shift-drag: constrain rects→squares, arrows→45° angles.
 * Save exports canvas as PNG + saves fabric JSON back to IndexedDB.
 */

import { ScreenshotStore } from '../storage/screenshot-store.js';

// ── State ──────────────────────────────────────────────────────────────
let canvas = null;
let screenshotId = null;
  let currentTool = "select";
  let currentColor = "#f43f5e";
  let currentStrokeWidth = 3;
  let isDrawing = false;
  let drawStartPoint = null;
  let activeShape = null;
  let undoStack = [];
  let redoStack = [];
  let originalImageDataUrl = null;
  let isShiftDown = false;

  // ── DOM References ─────────────────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);

  const dom = {
    canvasEl:        $("#editor-canvas"),
    canvasArea:      $("#canvas-area"),
    canvasWrapper:   $("#canvas-wrapper"),
    loadingOverlay:  $("#loading-overlay"),
    saveBtn:         $("#btn-save"),
    cancelBtn:       $("#btn-cancel"),
    undoBtn:         $("#tool-undo"),
    redoBtn:         $("#tool-redo"),
    deleteBtn:       $("#tool-delete"),
    clearAllBtn:     $("#tool-clear-all"),
    colorPicker:     $("#color-picker"),
    colorSwatch:     $("#color-swatch"),
    strokeSlider:    $("#stroke-slider"),
    strokeValue:     $("#stroke-value"),
    confirmOverlay:  $("#confirm-overlay"),
    confirmCancel:   $("#confirm-cancel"),
    confirmClear:    $("#confirm-clear"),
  };

  const toolButtons = document.querySelectorAll(".tool-btn[data-tool]");

  // ── Initialization ─────────────────────────────────────────────────────
  async function init() {
    // Handle pending snipping crop
    const params = new URLSearchParams(window.location.search);
    if (params.get("pendingSnip") === "true") {
      dom.loadingOverlay.innerHTML = `<p>Processing snippet...</p>`;
      try {
        const { pendingSnip } = await chrome.storage.local.get("pendingSnip");
        if (!pendingSnip) throw new Error("No pending snip data found.");

        const { dataUrl, rect } = pendingSnip;
        
        // Crop the image using a hidden canvas
        const img = new Image();
        img.src = dataUrl;
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
        });

        const canvas = document.createElement("canvas");
        canvas.width = rect.width;
        canvas.height = rect.height;
        const ctx = canvas.getContext("2d");
        
        // Draw the cropped portion
        ctx.drawImage(
          img,
          rect.x, rect.y, rect.width, rect.height, // Source
          0, 0, rect.width, rect.height // Destination
        );

        const croppedDataUrl = canvas.toDataURL("image/png");

        // Save to IndexedDB
        const newId = "ss_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5);
        await ScreenshotStore.save({
          id: newId,
          imagePng: croppedDataUrl,
          bugId: null,
          order: 999,
          createdAt: new Date().toISOString()
        });

        // Add to draft so popup knows about it
        const draftRes = await chrome.storage.session.get("bugReporterDraft");
        const draft = draftRes.bugReporterDraft || {};
        if (!draft.screenshotIds) draft.screenshotIds = [];
        draft.screenshotIds.push(newId);
        await chrome.storage.session.set({ bugReporterDraft: draft });

        // Cleanup
        await chrome.storage.local.remove("pendingSnip");

        // Reload the editor with the new ID
        window.location.replace(`editor.html?id=${newId}`);
        return;
      } catch (err) {
        console.error("Failed to process snip:", err);
        dom.loadingOverlay.innerHTML = `<p style="color:#f43f5e">Failed to process snip: ${err.message}</p>`;
        return;
      }
    }

    // Get screenshot ID from URL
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
        // Allow scrolling for large screenshots — fit but don't shrink below viewport
        const areaW = dom.canvasArea.clientWidth - 80;
        const areaH = dom.canvasArea.clientHeight - 40;
        let w = img.width;
        let h = img.height;

        // Scale down only if larger than viewport
        if (w > areaW || h > areaH) {
          const ratio = Math.min(areaW / w, areaH / h);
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
          // For groups (arrows), update children
          if (active.type === "group") {
            active.forEachObject((child) => {
              if (child.type === "line") child.set("stroke", currentColor);
              if (child.type === "triangle") child.set("fill", currentColor);
            });
          }
        }
        canvas.renderAll();
      }
    });

    // Stroke thickness slider
    dom.strokeSlider.addEventListener("input", (e) => {
      currentStrokeWidth = parseInt(e.target.value, 10);
      dom.strokeValue.textContent = `${currentStrokeWidth}px`;

      // Update selected object stroke
      const active = canvas.getActiveObject();
      if (active) {
        if (active.type !== "i-text" && active.type !== "textbox") {
          active.set("strokeWidth", currentStrokeWidth);
          if (active.type === "group") {
            active.forEachObject((child) => {
              if (child.type === "line") child.set("strokeWidth", currentStrokeWidth);
            });
          }
          canvas.renderAll();
        }
      }
    });

    // Undo / Redo
    dom.undoBtn.addEventListener("click", undo);
    dom.redoBtn.addEventListener("click", redo);

    // Delete selected
    dom.deleteBtn.addEventListener("click", deleteSelected);

    // Clear all
    dom.clearAllBtn.addEventListener("click", () => {
      dom.confirmOverlay.classList.remove("hidden");
    });
    dom.confirmCancel.addEventListener("click", () => {
      dom.confirmOverlay.classList.add("hidden");
    });
    dom.confirmClear.addEventListener("click", () => {
      clearAllAnnotations();
      dom.confirmOverlay.classList.add("hidden");
    });
    dom.confirmOverlay.addEventListener("click", (e) => {
      if (e.target === dom.confirmOverlay) {
        dom.confirmOverlay.classList.add("hidden");
      }
    });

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
        strokeWidth: currentStrokeWidth,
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
      let dx = pointer.x - drawStartPoint.x;
      let dy = pointer.y - drawStartPoint.y;

      // Shift-drag constrains to square
      if (isShiftDown) {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        dx = dx >= 0 ? side : -side;
        dy = dy >= 0 ? side : -side;
      }

      const left = Math.min(drawStartPoint.x, drawStartPoint.x + dx);
      const top = Math.min(drawStartPoint.y, drawStartPoint.y + dy);
      const width = Math.abs(dx);
      const height = Math.abs(dy);

      activeShape.set({ left, top, width, height });
      canvas.renderAll();
    }

    if (currentTool === "arrow") {
      let endX = pointer.x;
      let endY = pointer.y;

      // Shift-drag constrains to 45° angles
      if (isShiftDown) {
        const snapped = snapTo45(drawStartPoint.x, drawStartPoint.y, endX, endY);
        endX = snapped.x;
        endY = snapped.y;
      }

      canvas.remove(activeShape);
      activeShape = createArrow(drawStartPoint.x, drawStartPoint.y, endX, endY);
      canvas.add(activeShape);
      canvas.renderAll();
    }
  }

  function onMouseUp() {
    if (!isDrawing) return;
    isDrawing = false;

    if (activeShape) {
      activeShape.set({ selectable: true, evented: true });
      canvas.setActiveObject(activeShape);
      activeShape = null;

      saveUndoState();
      setTool("select");
    }

    drawStartPoint = null;
  }

  // ── Snap to 45° Helper ─────────────────────────────────────────────────
  function snapTo45(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const angle = Math.atan2(dy, dx);
    const dist = Math.sqrt(dx * dx + dy * dy);

    // Snap to nearest 45° increment
    const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);

    return {
      x: x1 + dist * Math.cos(snappedAngle),
      y: y1 + dist * Math.sin(snappedAngle),
    };
  }

  // ── Shape Creators ─────────────────────────────────────────────────────
  function addText(pointer) {
    const text = new fabric.IText("Bug note", {
      left: pointer.x,
      top: pointer.y,
      fontFamily: "'Segoe UI', Arial, sans-serif",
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
    const headLen = 10 + currentStrokeWidth * 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);

    // Custom arrow path for proper arrowhead
    const line = new fabric.Line([x1, y1, x2, y2], {
      stroke: currentColor,
      strokeWidth: currentStrokeWidth,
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

  // ── Undo / Redo ────────────────────────────────────────────────────────
  function saveUndoState() {
    const json = canvas.toJSON();
    const state = JSON.stringify(json);

    // Don't push duplicate states
    if (undoStack.length > 0 && undoStack[undoStack.length - 1] === state) {
      return;
    }

    undoStack.push(state);
    // Clear redo stack on new action
    redoStack = [];

    // Limit stack size to 30
    if (undoStack.length > 30) undoStack.shift();
  }

  function undo() {
    if (undoStack.length <= 1) return;

    const currentState = undoStack.pop();
    redoStack.push(currentState);

    const prevState = undoStack[undoStack.length - 1];
    canvas.loadFromJSON(prevState, () => {
      canvas.renderAll();
    });
  }

  function redo() {
    if (redoStack.length === 0) return;

    const nextState = redoStack.pop();
    undoStack.push(nextState);

    canvas.loadFromJSON(nextState, () => {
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

  // ── Clear All Annotations ──────────────────────────────────────────────
  function clearAllAnnotations() {
    // Remove all objects except background
    const objects = canvas.getObjects().slice(); // copy
    objects.forEach((obj) => canvas.remove(obj));
    canvas.discardActiveObject();
    canvas.renderAll();
    saveUndoState();
  }

  // ── Keyboard Shortcuts ─────────────────────────────────────────────────
  function bindKeyboard() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "Shift") isShiftDown = true;

      // Ignore if typing in a text object
      if (canvas && canvas.getActiveObject() &&
          canvas.getActiveObject().isEditing) {
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelected();
      }

      // Ctrl+Z = Undo, Ctrl+Shift+Z = Redo
      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        undo();
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "Z" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
      // Also support Ctrl+Y for redo
      if ((e.ctrlKey || e.metaKey) && e.key === "y") {
        e.preventDefault();
        redo();
      }

      // Tool shortcuts
      if (!e.ctrlKey && !e.metaKey) {
        if (e.key === "Escape") {
          canvas.discardActiveObject();
          canvas.renderAll();
        }
        if (e.key === "v" || e.key === "V") setTool("select");
        if (e.key === "t" || e.key === "T") setTool("text");
        if (e.key === "r" || e.key === "R") setTool("rect");
        if (e.key === "a" || e.key === "A") setTool("arrow");
      }
    });

    document.addEventListener("keyup", (e) => {
      if (e.key === "Shift") isShiftDown = false;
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

  // ── Cleanup ────────────────────────────────────────────────────────────
  window.addEventListener("beforeunload", () => {
    if (canvas) {
      canvas.dispose();
    }
  });

  // ── Boot ───────────────────────────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", init);
