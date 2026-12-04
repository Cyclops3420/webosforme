import { getAppIconSvg } from "./icons.js";
import { showContextMenu } from "./context-menu.js";

/**
 * Dock: Bottom macOS Dock with spring-physics magnification, squircle icons,
 * active app dots, running Linux/Web app taskbar integration, Pin/Unpin context
 * menus, and Downloads stack bounce animation.
 */
export class Dock {
  constructor(rootEl, windowManager, appRegistry, onLaunch) {
    this.rootEl = rootEl;
    this.windowManager = windowManager;
    this.appRegistry = appRegistry;
    this.onLaunch = onLaunch;
    this.dlCount = 0;

    this.rootEl.innerHTML = `<div class="dock-tray" id="dock-tray"></div>`;
    this.trayEl = this.rootEl.querySelector("#dock-tray");

    this.renderItems();
    this.setupMagnification();

    this.windowManager.onWindowsChange(() => this.renderItems());
    this.appRegistry.onChange(() => this.renderItems());
  }

  getDockAppIds() {
    const pinned = [...this.appRegistry.pinnedIds];
    const openAppIds = Array.from(this.windowManager.windows.values()).map((w) => w.appId);
    const linuxIds = Array.from(this.appRegistry.runningLinuxApps.keys());
    const combined = [...pinned];
    for (const id of [...openAppIds, ...linuxIds]) {
      if (id && !combined.includes(id) && this.appRegistry.getApp(id)) {
        combined.push(id);
      }
    }
    return combined;
  }

  renderItems() {
    this.trayEl.innerHTML = "";
    const appIds = this.getDockAppIds();

    for (const id of appIds) {
      const app = this.appRegistry.getApp(id);
      if (!app) continue;

      const isOpen =
        this.windowManager.getWindowsByApp(id).length > 0 ||
        this.appRegistry.runningLinuxApps.has(id);

      const btn = document.createElement("button");
      btn.className = `dock-item${isOpen ? " active" : ""}`;
      btn.dataset.appId = id;
      btn.title = app.name;
      btn.innerHTML = `
        <div class="dock-icon" style="--icon-bg:${app.color || "#3b82f6"}">
          ${getAppIconSvg(app.icon || "webapp", 26)}
        </div>
        <span class="dock-tooltip">${app.name}</span>
        <span class="dock-dot"></span>
      `;

      btn.addEventListener("click", (e) => {
        if (e.shiftKey) {
          this.openDockContextMenu(e, app, isOpen);
          return;
        }
        const existing = this.windowManager.getWindowsByApp(id);
        if (existing.length > 0 && id !== "drawer") {
          existing[existing.length - 1].focus();
        } else {
          this.onLaunch(id);
        }
      });

      btn.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.openDockContextMenu(e, app, isOpen);
      });

      this.trayEl.appendChild(btn);
    }

    // Separator + Downloads stack
    const sep = document.createElement("div");
    sep.className = "dock-sep";
    this.trayEl.appendChild(sep);

    const dlBtn = document.createElement("button");
    dlBtn.className = "dock-item";
    dlBtn.id = "dock-downloads-stack";
    dlBtn.title = "Downloads (/Downloads)";
    dlBtn.innerHTML = `
      <div class="dock-icon" style="--icon-bg:#6366f1">${getAppIconSvg("downloads", 26)}</div>
      <span class="dock-tooltip">Downloads</span>
      <span class="dock-badge ${this.dlCount > 0 ? "" : "hidden"}" id="dock-dl-badge">${this.dlCount}</span>
    `;
    dlBtn.addEventListener("click", () => this.onLaunch("files", { path: "/Downloads" }));
    this.trayEl.appendChild(dlBtn);
    this.downloadsBtn = dlBtn;
    this.dlBadge = dlBtn.querySelector("#dock-dl-badge");
  }

  openDockContextMenu(e, app, isOpen) {
    const pinned = this.appRegistry.isPinned(app.id);
    const items = [
      { label: `Open ${app.name}`, action: () => this.onLaunch(app.id) },
      {
        label: pinned ? "Unpin from Dock" : "Pin to Dock",
        action: () => (pinned ? this.appRegistry.unpinApp(app.id) : this.appRegistry.pinApp(app.id)),
      },
    ];
    if (isOpen) {
      items.push({
        label: "Quit",
        action: () => {
          for (const w of this.windowManager.getWindowsByApp(app.id)) {
            w.close();
          }
        },
      });
    }
    if (!app.builtin) {
      items.push({ separator: true });
      items.push({
        label: `Uninstall ${app.name}`,
        danger: true,
        action: () => {
          for (const w of this.windowManager.getWindowsByApp(app.id)) w.close();
          this.appRegistry.uninstallApp(app.id);
        },
      });
    }
    showContextMenu(e.clientX, e.clientY - 110, items);
  }

  setupMagnification() {
    const items = () => Array.from(this.trayEl.querySelectorAll(".dock-item"));
    this.trayEl.addEventListener("pointermove", (e) => {
      for (const el of items()) {
        const rect = el.getBoundingClientRect();
        const center = rect.left + rect.width / 2;
        const dist = Math.abs(e.clientX - center);
        const scale = Math.max(1, 1.38 - Math.min(dist, 120) / 315);
        el.style.transform = `translateY(${-((scale - 1) * 18)}px) scale(${scale.toFixed(3)})`;
      }
    });
    this.trayEl.addEventListener("pointerleave", () => {
      for (const el of items()) {
        el.style.transform = "";
      }
    });
  }

  bounceDownloads() {
    this.dlCount += 1;
    if (this.dlBadge) {
      this.dlBadge.textContent = String(this.dlCount);
      this.dlBadge.classList.remove("hidden");
    }
    if (this.downloadsBtn) {
      this.downloadsBtn.classList.remove("bouncing");
      void this.downloadsBtn.offsetWidth;
      this.downloadsBtn.classList.add("bouncing");
    }
  }
}
