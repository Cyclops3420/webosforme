/**
 * WindowManager: Server-Side Decorations (SSD) compositor.
 * Renders uniform macOS-style traffic-light titlebars (close, minimize, zoom),
 * 11px border radii, and hairline borders around all windows (including embedded
 * Scramjet iframes and Linux X11 canvases).
 */
export class WindowManager {
  constructor(container, profiler) {
    this.container = container;
    this.profiler = profiler;
    this.windows = new Map();
    this.zCounter = 100;
    this.activeWindowId = null;
    this.focusListeners = new Set();
    this.windowListeners = new Set();
    this.nextId = 1;
  }

  createWindow({
    appId,
    title,
    width = 820,
    height = 540,
    x = null,
    y = null,
    minWidth = 360,
    minHeight = 240,
    menus = null,
    onClose = null,
    onFocus = null,
    onBlur = null,
    onMinimize = null,
  }) {
    const id = `win-${this.nextId++}`;
    const offset = (this.windows.size % 6) * 28;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const initW = Math.min(width, vw - 32);
    const initH = Math.min(height, vh - 110);
    const initX = x ?? Math.max(16, Math.round((vw - initW) / 2) + offset - 40);
    const initY = y ?? Math.max(40, Math.round((vh - initH) / 2) + offset - 40);

    const el = document.createElement("section");
    el.className = "os-window os-window-enter";
    el.dataset.windowId = id;
    el.dataset.appId = appId;
    el.style.width = `${initW}px`;
    el.style.height = `${initH}px`;
    el.style.left = `${initX}px`;
    el.style.top = `${initY}px`;
    el.style.zIndex = String(++this.zCounter);

    el.innerHTML = `
      <header class="os-titlebar">
        <div class="traffic-lights">
          <button class="tl-btn tl-close" title="Close" aria-label="Close">
            <svg viewBox="0 0 12 12"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
          <button class="tl-btn tl-min" title="Minimize" aria-label="Minimize">
            <svg viewBox="0 0 12 12"><path d="M3 6h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
          <button class="tl-btn tl-zoom" title="Zoom / Fullscreen" aria-label="Zoom">
            <svg viewBox="0 0 12 12"><path d="M6 3v6M3 6h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
        </div>
        <div class="os-titlebar-title"></div>
        <div class="os-titlebar-spacer"></div>
      </header>
      <div class="os-window-body"></div>
      <div class="os-resize-handle" title="Resize"></div>
    `;

    el.querySelector(".os-titlebar-title").textContent = title;
    const bodyEl = el.querySelector(".os-window-body");
    const titlebarEl = el.querySelector(".os-titlebar");

    const winObj = {
      id,
      appId,
      title,
      el,
      bodyEl,
      titlebarEl,
      menus: menus || this.defaultMenus(appId),
      minimized: false,
      maximized: false,
      prevRect: null,
      onClose,
      onFocus,
      onBlur,
      onMinimize,
      setTitle: (nextTitle) => {
        winObj.title = nextTitle;
        el.querySelector(".os-titlebar-title").textContent = nextTitle;
        this.emitWindowChange();
      },
      close: () => this.closeWindow(id),
      minimize: () => this.minimizeWindow(id),
      zoom: () => this.toggleZoom(id),
      setFullscreen: (fs = true) => {
        if (fs && !winObj.maximized) this.toggleZoom(id);
        else if (!fs && winObj.maximized) this.toggleZoom(id);
      },
      focus: () => this.focusWindow(id),
    };

    // Traffic light handlers
    el.querySelector(".tl-close").addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeWindow(id);
    });
    el.querySelector(".tl-min").addEventListener("click", (e) => {
      e.stopPropagation();
      this.minimizeWindow(id);
    });
    el.querySelector(".tl-zoom").addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleZoom(id);
    });

    // Focus on mousedown
    el.addEventListener("pointerdown", () => this.focusWindow(id));

    // Dragging via titlebar
    this.setupDrag(el, titlebarEl, winObj);
    // Resizing via corner handle
    this.setupResize(el, el.querySelector(".os-resize-handle"), minWidth, minHeight);

    this.container.appendChild(el);
    this.windows.set(id, winObj);
    this.focusWindow(id);
    this.emitWindowChange();
    return winObj;
  }

  defaultMenus(appId) {
    return {
      File: [
        { label: "New Window", shortcut: "Alt+N", action: () => {} },
        { label: "Close Window", shortcut: "Alt+W", action: () => this.getActiveWindow()?.close() },
      ],
      Edit: [
        { label: "Copy", shortcut: "Ctrl+C", action: () => document.execCommand?.("copy") },
        { label: "Select All", shortcut: "Ctrl+A", action: () => document.execCommand?.("selectAll") },
      ],
      View: [
        {
          label: `Toggle ${this.profiler.mode === "performance" ? "Full Fidelity" : "Performance"} Mode`,
          action: () => this.profiler.toggleMode(),
        },
      ],
      Window: [
        { label: "Minimize", action: () => this.getActiveWindow()?.minimize() },
        { label: "Zoom", action: () => this.getActiveWindow()?.zoom() },
      ],
      appName: appId,
    };
  }

  setupDrag(el, handle, winObj) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;

    handle.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".traffic-lights")) return;
      if (winObj.maximized) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origX = parseFloat(el.style.left) || 0;
      origY = parseFloat(el.style.top) || 0;
      el.classList.add("dragging");
      handle.setPointerCapture(e.pointerId);
    });

    handle.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const nextY = Math.max(28, Math.min(window.innerHeight - 60, origY + dy));
      const nextX = Math.max(-el.offsetWidth + 80, Math.min(window.innerWidth - 80, origX + dx));
      el.style.left = `${nextX}px`;
      el.style.top = `${nextY}px`;
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove("dragging");
    };
    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", endDrag);
  }

  setupResize(el, handle, minW, minH) {
    let resizing = false;
    let startX = 0;
    let startY = 0;
    let origW = 0;
    let origH = 0;

    handle.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      resizing = true;
      startX = e.clientX;
      startY = e.clientY;
      origW = el.offsetWidth;
      origH = el.offsetHeight;
      el.classList.add("resizing");
      handle.setPointerCapture(e.pointerId);
    });

    handle.addEventListener("pointermove", (e) => {
      if (!resizing) return;
      const w = Math.max(minW, Math.min(window.innerWidth - 20, origW + (e.clientX - startX)));
      const h = Math.max(minH, Math.min(window.innerHeight - 40, origH + (e.clientY - startY)));
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    });

    const endResize = () => {
      if (!resizing) return;
      resizing = false;
      el.classList.remove("resizing");
    };
    handle.addEventListener("pointerup", endResize);
    handle.addEventListener("pointercancel", endResize);
  }

  focusWindow(id) {
    const target = this.windows.get(id);
    if (!target) return;
    if (target.minimized) {
      target.minimized = false;
      target.el.classList.remove("minimized");
    }

    if (this.activeWindowId && this.activeWindowId !== id) {
      const prev = this.windows.get(this.activeWindowId);
      if (prev) {
        prev.el.classList.remove("focused");
        prev.onBlur?.();
      }
    }

    target.el.style.zIndex = String(++this.zCounter);
    target.el.classList.add("focused");
    this.activeWindowId = id;
    target.onFocus?.();
    this.emitFocusChange(target);
  }

  minimizeWindow(id) {
    const win = this.windows.get(id);
    if (!win) return;
    win.minimized = true;
    win.el.classList.add("minimized");
    win.el.classList.remove("focused");
    win.onMinimize?.();
    if (this.activeWindowId === id) {
      this.activeWindowId = null;
      this.focusTopVisibleWindow();
    }
    this.emitWindowChange();
  }

  toggleZoom(id) {
    const win = this.windows.get(id);
    if (!win) return;
    if (!win.maximized) {
      win.prevRect = {
        left: win.el.style.left,
        top: win.el.style.top,
        width: win.el.style.width,
        height: win.el.style.height,
      };
      win.el.style.left = "8px";
      win.el.style.top = "36px";
      win.el.style.width = `${window.innerWidth - 16}px`;
      win.el.style.height = `${window.innerHeight - 114}px`;
      win.maximized = true;
    } else if (win.prevRect) {
      win.el.style.left = win.prevRect.left;
      win.el.style.top = win.prevRect.top;
      win.el.style.width = win.prevRect.width;
      win.el.style.height = win.prevRect.height;
      win.maximized = false;
    }
  }

  closeWindow(id) {
    const win = this.windows.get(id);
    if (!win) return;
    try {
      win.onClose?.();
    } finally {
      win.el.remove();
      this.windows.delete(id);
      if (this.activeWindowId === id) {
        this.activeWindowId = null;
        this.focusTopVisibleWindow();
      }
      this.emitWindowChange();
    }
  }

  focusTopVisibleWindow() {
    let topWin = null;
    let maxZ = -1;
    for (const w of this.windows.values()) {
      if (!w.minimized) {
        const z = Number(w.el.style.zIndex || 0);
        if (z > maxZ) {
          maxZ = z;
          topWin = w;
        }
      }
    }
    if (topWin) {
      this.focusWindow(topWin.id);
    } else {
      this.emitFocusChange(null);
    }
  }

  getActiveWindow() {
    return this.activeWindowId ? this.windows.get(this.activeWindowId) || null : null;
  }

  getWindowsByApp(appId) {
    return Array.from(this.windows.values()).filter((w) => w.appId === appId);
  }

  onFocusChange(cb) {
    this.focusListeners.add(cb);
    return () => this.focusListeners.delete(cb);
  }

  onWindowsChange(cb) {
    this.windowListeners.add(cb);
    return () => this.windowListeners.delete(cb);
  }

  emitFocusChange(win) {
    for (const cb of this.focusListeners) cb(win);
  }

  emitWindowChange() {
    for (const cb of this.windowListeners) cb(Array.from(this.windows.values()));
  }
}
