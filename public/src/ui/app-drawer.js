import { getAppIconSvg } from "./icons.js";

/**
 * AppDrawer: macOS Launchpad-inspired frosted glass App Drawer.
 * Lists all built-in apps, installed Web Apps, Linux apps, and App Store apps.
 * Non-built-in apps can be uninstalled directly from the drawer.
 */
export class AppDrawer {
  constructor(rootEl, appRegistry, onLaunch) {
    this.rootEl = rootEl;
    this.appRegistry = appRegistry;
    this.onLaunch = onLaunch;
    this.isOpen = false;
    this.query = "";
    this.render();
    this.appRegistry.onChange(() => {
      if (this.isOpen) this.renderGrid();
    });
  }

  render() {
    this.rootEl.innerHTML = `
      <div class="drawer-backdrop hidden" id="drawer-backdrop">
        <div class="drawer-container">
          <div class="drawer-header">
            <input type="text" class="drawer-search" id="drawer-search" placeholder="Search apps…" autocomplete="off" />
            <button class="rf-btn" id="drawer-close-btn">Done</button>
          </div>
          <div class="drawer-grid" id="drawer-grid"></div>
        </div>
      </div>
    `;

    this.backdrop = this.rootEl.querySelector("#drawer-backdrop");
    this.searchInput = this.rootEl.querySelector("#drawer-search");
    this.gridEl = this.rootEl.querySelector("#drawer-grid");

    this.backdrop.addEventListener("pointerdown", (e) => {
      if (e.target === this.backdrop) this.close();
    });
    this.rootEl.querySelector("#drawer-close-btn").addEventListener("click", () => this.close());
    this.searchInput.addEventListener("input", () => {
      this.query = this.searchInput.value.trim().toLowerCase();
      this.renderGrid();
    });
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    this.isOpen = true;
    this.query = "";
    this.searchInput.value = "";
    this.renderGrid();
    this.backdrop.classList.remove("hidden");
    requestAnimationFrame(() => this.searchInput.focus());
  }

  close() {
    this.isOpen = false;
    this.backdrop.classList.add("hidden");
  }

  renderGrid() {
    const apps = this.appRegistry.getAllApps().filter((a) => {
      if (a.id === "drawer") return false;
      if (!this.query) return true;
      return a.name.toLowerCase().includes(this.query) || (a.category || "").toLowerCase().includes(this.query);
    });

    this.gridEl.innerHTML = "";
    for (const app of apps) {
      const card = document.createElement("div");
      card.className = "drawer-app-card";
      card.innerHTML = `
        ${
          !app.builtin
            ? `<button class="drawer-uninstall-btn" title="Uninstall ${app.name}" aria-label="Uninstall">×</button>`
            : ""
        }
        <button class="drawer-app-launch">
          <div class="drawer-app-icon" style="--icon-bg:${app.color || "#3b82f6"}">
            ${getAppIconSvg(app.icon || "webapp", 34)}
          </div>
          <div class="drawer-app-name">${app.name}</div>
          <div class="drawer-app-cat">${app.category || "App"}</div>
        </button>
      `;

      card.querySelector(".drawer-app-launch").addEventListener("click", () => {
        this.close();
        this.onLaunch(app.id);
      });

      const unBtn = card.querySelector(".drawer-uninstall-btn");
      if (unBtn) {
        unBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.appRegistry.uninstallApp(app.id);
        });
      }

      this.gridEl.appendChild(card);
    }
  }
}
