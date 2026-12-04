/**
 * MenuBar: Global top macOS Menu Bar.
 * - System menu, reactive File/Edit/View/Window menus, Control Center, Spotlight, Clock.
 * - Note: Performance/Fidelity toggle is relegated to Settings (removed from Menu Bar).
 */
export class MenuBar {
  constructor(rootEl, windowManager, profiler, onSpotlight, onLaunch, onToggleMedia) {
    this.rootEl = rootEl;
    this.windowManager = windowManager;
    this.profiler = profiler;
    this.onSpotlight = onSpotlight;
    this.onLaunch = onLaunch;
    this.onToggleMedia = onToggleMedia;
    this.openMenu = null;
    this.render();

    this.windowManager.onFocusChange(() => this.updateMenus());
    document.addEventListener("pointerdown", (e) => {
      if (!this.rootEl.contains(e.target)) {
        this.closeDropdown();
        this.ccEl.classList.add("hidden");
      }
    });
  }

  render() {
    this.rootEl.innerHTML = `
      <div class="menubar-left">
        <button class="menubar-logo" id="menubar-sys-btn" title="WebOS System Menu" aria-label="System Menu">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
            <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" stroke="currentColor" stroke-width="2" fill="currentColor" fill-opacity="0.22"/>
            <circle cx="12" cy="12" r="3" fill="currentColor"/>
          </svg>
        </button>
        <span class="menubar-appname">WebOS</span>
        <div class="menubar-items" id="menubar-items"></div>
      </div>
      <div class="menubar-right">
        <button class="menubar-icon-btn" id="menubar-media-btn" title="Media Controls" aria-label="Media Controls">🎵</button>
        <button class="menubar-icon-btn" id="menubar-cc-btn" title="Control Center" aria-label="Control Center">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="4" width="18" height="6" rx="3"/><circle cx="8" cy="7" r="1.5" fill="currentColor"/>
            <rect x="3" y="14" width="18" height="6" rx="3"/><circle cx="16" cy="17" r="1.5" fill="currentColor"/>
          </svg>
        </button>
        <button class="menubar-icon-btn" id="menubar-spotlight-btn" title="Spotlight (Alt+Space)" aria-label="Spotlight">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <circle cx="11" cy="11" r="7"></circle>
            <line x1="20" y1="20" x2="16.2" y2="16.2"></line>
          </svg>
        </button>
        <span class="menubar-clock" id="menubar-clock"></span>
      </div>
      <div class="menubar-dropdown hidden" id="menubar-dropdown"></div>
      <div class="cc-popover hidden" id="cc-popover">
        <div class="cc-title">Control Center</div>
        <div class="cc-grid">
          <button class="cc-tile" id="cc-settings-btn">⚙️ Settings</button>
          <button class="cc-tile" id="cc-drawer-btn">🚀 App Drawer</button>
          <button class="cc-tile" id="cc-wallpaper-btn">🖼️ Wallpaper</button>
          <button class="cc-tile" id="cc-activity-btn">📊 Activity</button>
        </div>
      </div>
    `;

    this.itemsEl = this.rootEl.querySelector("#menubar-items");
    this.appNameEl = this.rootEl.querySelector(".menubar-appname");
    this.dropdownEl = this.rootEl.querySelector("#menubar-dropdown");
    this.clockEl = this.rootEl.querySelector("#menubar-clock");
    this.ccEl = this.rootEl.querySelector("#cc-popover");

    this.rootEl.querySelector("#menubar-sys-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      this.showDropdown("sys", btn, [
        { label: "About WebOS", action: () => this.onLaunch?.("settings", { tab: "credits" }) },
        { separator: true },
        { label: "System Settings…", action: () => this.onLaunch?.("settings") },
        { label: "App Store…", action: () => this.onLaunch?.("appstore") },
        { label: "App Drawer", action: () => this.onLaunch?.("drawer") },
        { separator: true },
        { label: "Force Quit / Activity Monitor…", action: () => this.onLaunch?.("activity") },
      ]);
    });

    this.rootEl.querySelector("#menubar-cc-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeDropdown();
      this.ccEl.classList.toggle("hidden");
    });

    this.rootEl.querySelector("#cc-settings-btn").addEventListener("click", () => {
      this.ccEl.classList.add("hidden");
      this.onLaunch?.("settings");
    });
    this.rootEl.querySelector("#cc-drawer-btn").addEventListener("click", () => {
      this.ccEl.classList.add("hidden");
      this.onLaunch?.("drawer");
    });
    this.rootEl.querySelector("#cc-wallpaper-btn").addEventListener("click", () => {
      this.ccEl.classList.add("hidden");
      this.onLaunch?.("settings", { tab: "appearance" });
    });
    this.rootEl.querySelector("#cc-activity-btn").addEventListener("click", () => {
      this.ccEl.classList.add("hidden");
      this.onLaunch?.("activity");
    });

    this.rootEl.querySelector("#menubar-media-btn").addEventListener("click", () => {
      this.onToggleMedia?.();
    });
    this.rootEl.querySelector("#menubar-spotlight-btn").addEventListener("click", () => {
      this.onSpotlight?.();
    });

    this.updateMenus();
    this.updateClock();
    setInterval(() => this.updateClock(), 15000);
  }

  updateMenus() {
    const active = this.windowManager.getActiveWindow();
    const menus = active?.menus || {
      File: [{ label: "New Files Window", action: () => this.onLaunch?.("files") }],
      Edit: [{ label: "Select All", action: () => {} }],
      View: [{ label: "Open App Drawer", action: () => this.onLaunch?.("drawer") }],
      Window: [{ label: "Minimize", action: () => this.windowManager.getActiveWindow()?.minimize() }],
      appName: "WebOS",
    };

    this.appNameEl.textContent = menus.appName || active?.title || "WebOS";
    this.itemsEl.innerHTML = "";

    for (const key of ["File", "Edit", "View", "Window"]) {
      const btn = document.createElement("button");
      btn.className = "menubar-item";
      btn.textContent = key;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.ccEl.classList.add("hidden");
        if (this.openMenu === key) {
          this.closeDropdown();
        } else {
          this.showDropdown(key, btn, menus[key] || []);
        }
      });
      this.itemsEl.appendChild(btn);
    }
  }

  showDropdown(key, anchorBtn, items) {
    this.openMenu = key;
    const rect = anchorBtn.getBoundingClientRect();
    this.dropdownEl.style.left = `${rect.left}px`;
    this.dropdownEl.innerHTML = "";
    for (const item of items) {
      if (item.separator) {
        const hr = document.createElement("div");
        hr.className = "menubar-sep";
        this.dropdownEl.appendChild(hr);
        continue;
      }
      const row = document.createElement("button");
      row.className = "menubar-dropdown-item";
      row.innerHTML = `<span>${item.label}</span>${item.shortcut ? `<kbd>${item.shortcut}</kbd>` : ""}`;
      row.addEventListener("click", () => {
        this.closeDropdown();
        item.action?.();
      });
      this.dropdownEl.appendChild(row);
    }
    this.dropdownEl.classList.remove("hidden");
  }

  closeDropdown() {
    this.openMenu = null;
    this.dropdownEl.classList.add("hidden");
  }

  updateClock() {
    const now = new Date();
    this.clockEl.textContent = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
}
