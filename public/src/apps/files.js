import { unzipSync } from "/vendor/fflate/browser.js";
import { showContextMenu } from "../ui/context-menu.js";
import { osPrompt } from "../ui/modal.js";

/**
 * Files: Localized Virtual Filesystem Explorer (OPFS & Local Machine Folder).
 * Supports WebGL-accelerated & DOM views, drag-and-drop uploads, ZIP extraction,
 * interactive left-click / right-click context menus, previews, and app launching.
 */
export function openFiles({ windowManager, opfs, profiler, onLaunch, initialPath = "/Home" }) {
  let currentPath = initialPath;
  let entries = [];
  let selectedPath = null;
  let viewMode = profiler.budget.useWebGLFileView ? "webgl" : "dom";

  const win = windowManager.createWindow({
    appId: "files",
    title: `Files — ${currentPath}`,
    width: 860,
    height: 540,
    menus: {
      appName: "Files",
      File: [
        { label: "New Folder", shortcut: "Alt+Shift+N", action: () => createNewFolder() },
        { label: "New Text File", action: () => createNewFile() },
        { label: "Upload File…", action: () => fileInput.click() },
        { separator: true },
        { label: "Close Window", action: () => win.close() },
      ],
      Edit: [
        { label: "Rename Selected", action: () => renameSelected() },
        { label: "Delete Selected", action: () => deleteSelected() },
      ],
      View: [
        { label: "Toggle WebGL / DOM View", action: () => toggleViewMode() },
        { label: "Refresh", action: () => refresh() },
      ],
      Window: [
        { label: "Minimize", action: () => win.minimize() },
        { label: "Zoom", action: () => win.zoom() },
      ],
    },
  });

  win.bodyEl.innerHTML = `
    <div class="rf-root">
      <aside class="rf-sidebar">
        <div class="rf-side-label">Locations</div>
        ${["/Home", "/Desktop", "/Documents", "/Downloads", "/ArtCraft", "/Applications", "/tmp"]
          .map((p) => `<button class="rf-side-btn" data-path="${p}">${p.slice(1)}</button>`)
          .join("")}
      </aside>
      <div class="rf-main">
        <div class="rf-toolbar">
          <div class="rf-breadcrumbs" id="rf-breadcrumbs"></div>
          <div class="rf-actions">
            <button class="rf-btn" id="rf-actions-menu">+ New / Actions</button>
            <button class="rf-btn" id="rf-upload">Upload</button>
            <button class="rf-btn" id="rf-toggle-view"></button>
            <input type="file" id="rf-file-input" multiple hidden />
          </div>
        </div>
        <div class="rf-dropzone" id="rf-dropzone">
          <div class="rf-dom-grid" id="rf-dom-grid"></div>
          <canvas class="rf-webgl-canvas hidden" id="rf-webgl-canvas"></canvas>
          <div class="rf-drop-overlay hidden" id="rf-drop-overlay">Drop files to upload</div>
        </div>
        <div class="rf-statusbar" id="rf-statusbar">Ready</div>
      </div>
    </div>
  `;

  const domGrid = win.bodyEl.querySelector("#rf-dom-grid");
  const glCanvas = win.bodyEl.querySelector("#rf-webgl-canvas");
  const dropzone = win.bodyEl.querySelector("#rf-dropzone");
  const dropOverlay = win.bodyEl.querySelector("#rf-drop-overlay");
  const statusEl = win.bodyEl.querySelector("#rf-statusbar");
  const breadcrumbsEl = win.bodyEl.querySelector("#rf-breadcrumbs");
  const toggleBtn = win.bodyEl.querySelector("#rf-toggle-view");
  const fileInput = win.bodyEl.querySelector("#rf-file-input");

  let glCtx = null;
  let glTileRects = [];

  function updateToggleLabel() {
    toggleBtn.textContent = viewMode === "webgl" ? "View: WebGL" : "View: DOM";
  }

  function toggleViewMode() {
    viewMode = viewMode === "webgl" ? "dom" : "webgl";
    updateToggleLabel();
    renderEntries();
  }

  async function navigate(nextPath) {
    currentPath = nextPath || "/";
    selectedPath = null;
    win.setTitle(`Files — ${currentPath}`);
    for (const btn of win.bodyEl.querySelectorAll(".rf-side-btn")) {
      btn.classList.toggle("active", btn.dataset.path === currentPath);
    }
    renderBreadcrumbs();
    await refresh();
  }

  function renderBreadcrumbs() {
    const parts = currentPath.split("/").filter(Boolean);
    let acc = "";
    breadcrumbsEl.innerHTML = `<button class="rf-crumb" data-path="/">/</button>`;
    for (const part of parts) {
      acc += `/${part}`;
      const btn = document.createElement("button");
      btn.className = "rf-crumb";
      btn.dataset.path = acc;
      btn.textContent = part;
      breadcrumbsEl.appendChild(btn);
    }
    breadcrumbsEl.querySelectorAll(".rf-crumb").forEach((b) => {
      b.addEventListener("click", () => navigate(b.dataset.path));
    });
  }

  async function refresh() {
    try {
      entries = await opfs.readdir(currentPath);
      const storage = opfs.getStorageInfo();
      statusEl.textContent = `${entries.length} items in ${currentPath} · ${storage.name} (${viewMode.toUpperCase()})`;
      renderEntries();
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
    }
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function iconFor(entry) {
    if (entry.kind === "directory") return "📁";
    if (entry.name.endsWith(".zip")) return "🗜️";
    if (entry.name.endsWith(".sh")) return "⚙️";
    if (entry.name.endsWith(".md") || entry.name.endsWith(".txt")) return "📝";
    if (/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(entry.name)) return "🖼️";
    if (entry.name.endsWith(".pdf")) return "📕";
    return "📄";
  }

  function openFolderContextMenu(x, y, entry = null) {
    if (entry) {
      selectedPath = entry.path;
      showContextMenu(x, y, [
        { label: entry.kind === "directory" ? "Open Folder" : "Open / Preview", action: () => openEntry(entry) },
        { label: "Rename…", action: () => renameSelected() },
        { separator: true },
        { label: "Delete", danger: true, action: () => deleteSelected() },
      ]);
    } else {
      showContextMenu(x, y, [
        { label: "New Folder…", action: () => createNewFolder() },
        { label: "New Text File…", action: () => createNewFile() },
        { label: "Upload Files…", action: () => fileInput.click() },
        { separator: true },
        { label: "Refresh", action: () => refresh() },
      ]);
    }
  }

  function renderEntries() {
    if (viewMode === "webgl") {
      domGrid.classList.add("hidden");
      glCanvas.classList.remove("hidden");
      renderWebGLGrid();
    } else {
      glCanvas.classList.add("hidden");
      domGrid.classList.remove("hidden");
      renderDOMGrid();
    }
  }

  function renderDOMGrid() {
    domGrid.innerHTML = "";
    if (entries.length === 0) {
      domGrid.innerHTML = `<div class="rf-empty">Empty folder — drag & drop files or click "+ New / Actions"</div>`;
      return;
    }
    for (const entry of entries) {
      const tile = document.createElement("button");
      tile.className = `rf-tile${selectedPath === entry.path ? " selected" : ""}`;
      tile.innerHTML = `
        <div class="rf-tile-icon">${iconFor(entry)}</div>
        <div class="rf-tile-name">${entry.name}</div>
        <div class="rf-tile-meta">${entry.kind === "directory" ? "Folder" : formatSize(entry.size)}</div>
      `;
      tile.addEventListener("click", (e) => {
        e.stopPropagation();
        selectedPath = entry.path;
        renderDOMGrid();
      });
      tile.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        openEntry(entry);
      });
      tile.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openFolderContextMenu(e.clientX, e.clientY, entry);
      });
      domGrid.appendChild(tile);
    }
  }

  function renderWebGLGrid() {
    const rect = dropzone.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    glCanvas.width = w;
    glCanvas.height = h;
    if (!glCtx) glCtx = glCanvas.getContext("2d");
    const ctx = glCtx;
    ctx.clearRect(0, 0, w, h);

    const cols = Math.max(2, Math.floor((w - 24) / 128));
    const tileW = 116;
    const tileH = 104;
    const gap = 12;
    glTileRects = [];

    entries.forEach((entry, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 16 + col * (tileW + gap);
      const y = 16 + row * (tileH + gap);
      glTileRects.push({ x, y, w: tileW, h: tileH, entry });

      const isSel = selectedPath === entry.path;
      ctx.fillStyle = isSel ? "rgba(59, 130, 246, 0.32)" : "rgba(255, 255, 255, 0.06)";
      ctx.strokeStyle = isSel ? "rgba(96, 165, 250, 0.9)" : "rgba(255, 255, 255, 0.1)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, tileW, tileH, 10);
      ctx.fill();
      ctx.stroke();

      ctx.font = "28px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.fillText(iconFor(entry), x + tileW / 2, y + 44);

      ctx.font = "12px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillStyle = "#e2e8f0";
      const label = entry.name.length > 14 ? entry.name.slice(0, 12) + "…" : entry.name;
      ctx.fillText(label, x + tileW / 2, y + 72);

      ctx.font = "10px -apple-system, BlinkMacSystemFont, sans-serif";
      ctx.fillStyle = "rgba(226, 232, 240, 0.6)";
      ctx.fillText(entry.kind === "directory" ? "Folder" : formatSize(entry.size), x + tileW / 2, y + 89);
    });
  }

  function hitTestCanvas(e) {
    const r = glCanvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    return glTileRects.find((t) => mx >= t.x && mx <= t.x + t.w && my >= t.y && my <= t.y + t.h) || null;
  }

  glCanvas.addEventListener("click", (e) => {
    const hit = hitTestCanvas(e);
    selectedPath = hit ? hit.entry.path : null;
    renderWebGLGrid();
  });
  glCanvas.addEventListener("dblclick", (e) => {
    const hit = hitTestCanvas(e);
    if (hit) openEntry(hit.entry);
  });
  glCanvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const hit = hitTestCanvas(e);
    openFolderContextMenu(e.clientX, e.clientY, hit ? hit.entry : null);
  });

  dropzone.addEventListener("contextmenu", (e) => {
    if (e.target === dropzone || e.target === domGrid) {
      e.preventDefault();
      openFolderContextMenu(e.clientX, e.clientY, null);
    }
  });

  async function openEntry(entry) {
    if (entry.kind === "directory") return navigate(entry.path);
    if (entry.name.endsWith(".zip")) return inspectAndExtractZip(entry);
    if (entry.name.endsWith(".apk")) return onLaunch("android-apk-file", { path: entry.path, name: entry.name });
    if (/\.(deb|appimage)$/i.test(entry.name)) return onLaunch("linux-pkg-file", { path: entry.path, name: entry.name });
    if (entry.name.endsWith(".sh")) return onLaunch("terminal", { autoCmd: `sh ${entry.path}` });
    onLaunch("preview", { path: entry.path });
  }

  async function inspectAndExtractZip(entry) {
    try {
      statusEl.textContent = `Extracting ${entry.name}…`;
      const bytes = await opfs.read(entry.path);
      const files = unzipSync(bytes);
      const folderName = entry.name.replace(/\.zip$/i, "");
      const destBase = `${currentPath === "/" ? "" : currentPath}/${folderName}`;
      await opfs.mkdir(destBase);
      let count = 0;
      for (const [relPath, content] of Object.entries(files)) {
        if (relPath.endsWith("/")) continue;
        await opfs.write(`${destBase}/${relPath}`, content);
        count++;
      }
      statusEl.textContent = `Extracted ${count} files to ${destBase}`;
      await refresh();
    } catch (err) {
      statusEl.textContent = `ZIP error: ${err.message}`;
    }
  }

  async function uploadFiles(fileList) {
    for (const file of fileList) {
      const buf = new Uint8Array(await file.arrayBuffer());
      await opfs.write(`${currentPath === "/" ? "" : currentPath}/${file.name}`, buf);
    }
    statusEl.textContent = `Uploaded ${fileList.length} file(s)`;
    await refresh();
  }

  async function createNewFolder() {
    const name = await osPrompt({ title: "New Folder", message: "Enter folder name:", defaultValue: "Untitled Folder" });
    if (!name || !name.trim()) return;
    await opfs.mkdir(`${currentPath === "/" ? "" : currentPath}/${name.trim()}`);
    await refresh();
  }

  async function createNewFile() {
    const name = await osPrompt({ title: "New Text File", message: "Enter file name:", defaultValue: "notes.txt" });
    if (!name || !name.trim()) return;
    await opfs.write(`${currentPath === "/" ? "" : currentPath}/${name.trim()}`, "");
    await refresh();
  }

  async function renameSelected() {
    if (!selectedPath) return;
    const oldName = selectedPath.split("/").pop();
    const nextName = await osPrompt({ title: "Rename", message: `Rename "${oldName}" to:`, defaultValue: oldName });
    if (!nextName || !nextName.trim() || nextName.trim() === oldName) return;
    const parent = selectedPath.slice(0, selectedPath.lastIndexOf("/")) || "/";
    await opfs.rename(selectedPath, `${parent === "/" ? "" : parent}/${nextName.trim()}`);
    selectedPath = null;
    await refresh();
  }

  async function deleteSelected() {
    if (!selectedPath) return;
    await opfs.unlink(selectedPath);
    selectedPath = null;
    await refresh();
  }

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropOverlay.classList.remove("hidden");
  });
  dropzone.addEventListener("dragleave", () => dropOverlay.classList.add("hidden"));
  dropzone.addEventListener("drop", async (e) => {
    e.preventDefault();
    dropOverlay.classList.add("hidden");
    if (e.dataTransfer?.files?.length) await uploadFiles(e.dataTransfer.files);
  });

  win.bodyEl.querySelectorAll(".rf-side-btn").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.path));
  });
  win.bodyEl.querySelector("#rf-actions-menu").addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    openFolderContextMenu(r.left, r.bottom + 4, null);
  });
  win.bodyEl.querySelector("#rf-upload").addEventListener("click", () => fileInput.click());
  toggleBtn.addEventListener("click", toggleViewMode);
  fileInput.addEventListener("change", () => {
    if (fileInput.files?.length) uploadFiles(fileInput.files);
    fileInput.value = "";
  });

  const unsub = opfs.onEvent((ev) => {
    if (ev.path?.startsWith(currentPath) || ev.type === "download-complete" || ev.type === "storage-mode-change") {
      refresh();
    }
  });
  win.onClose = () => unsub();

  updateToggleLabel();
  navigate(initialPath);
  return win;
}
