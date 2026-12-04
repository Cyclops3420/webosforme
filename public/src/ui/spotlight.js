/**
 * Spotlight: Quick launcher (Alt+Space / Cmd+Space) for searching OPFS files,
 * launching Linux CLI/GUI tools, or opening embedded Scramjet web apps.
 */
export class Spotlight {
  constructor(rootEl, opfs, onLaunch) {
    this.rootEl = rootEl;
    this.opfs = opfs;
    this.onLaunch = onLaunch;
    this.isOpen = false;
    this.results = [];
    this.selectedIndex = 0;

    this.staticEntries = [
      { kind: "app", title: "Files", subtitle: "Virtual Filesystem Explorer", appId: "files" },
      { kind: "app", title: "Terminal", subtitle: "RAM-capped xterm.js + Wasm POSIX/X11 TTY", appId: "terminal" },
      { kind: "app", title: "Browser", subtitle: "Multi-tab Scramjet Web Browser", appId: "browser" },
      { kind: "app", title: "App Store", subtitle: "Aurora Store Android & Native Wasm Apps", appId: "appstore" },
      { kind: "app", title: "Settings", subtitle: "Appearance, Wallpapers, Storage & Performance", appId: "settings" },
      { kind: "app", title: "Activity Monitor", subtitle: "Wasm microkernel & per-worker memory budgets", appId: "activity" },
      { kind: "app", title: "Preview", subtitle: "Quick Look for Markdown, code, images & PDFs", appId: "preview" },
      { kind: "linux", title: "xeyes / xclock (X11 GUI)", subtitle: "Launch X11 offscreen canvas app in Linux Worker", appId: "terminal", args: { autoCmd: "xclock" } },
      { kind: "web", title: "Wikipedia", subtitle: "Open https://en.wikipedia.org", appId: "browser", args: { url: "https://en.wikipedia.org" } },
      { kind: "web", title: "DuckDuckGo", subtitle: "Open https://duckduckgo.com", appId: "browser", args: { url: "https://duckduckgo.com" } },
    ];

    this.render();
    this.bindShortcuts();
  }

  render() {
    this.rootEl.innerHTML = `
      <div class="spotlight-backdrop hidden" id="spotlight-backdrop">
        <div class="spotlight-modal" role="dialog" aria-label="Spotlight Search">
          <div class="spotlight-input-row">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <circle cx="11" cy="11" r="7"></circle>
              <line x1="20" y1="20" x2="16.2" y2="16.2"></line>
            </svg>
            <input id="spotlight-input" type="text" placeholder="Search OPFS files, Linux tools, or web URLs..." autocomplete="off" />
            <kbd>ESC</kbd>
          </div>
          <div class="spotlight-results" id="spotlight-results"></div>
        </div>
      </div>
    `;

    this.backdrop = this.rootEl.querySelector("#spotlight-backdrop");
    this.input = this.rootEl.querySelector("#spotlight-input");
    this.resultsEl = this.rootEl.querySelector("#spotlight-results");

    this.backdrop.addEventListener("pointerdown", (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.input.addEventListener("input", () => this.updateResults());
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        this.close();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.selectedIndex = Math.min(this.results.length - 1, this.selectedIndex + 1);
        this.renderResults();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.selectedIndex = Math.max(0, this.selectedIndex - 1);
        this.renderResults();
      } else if (e.key === "Enter") {
        e.preventDefault();
        this.activate(this.results[this.selectedIndex]);
      }
    });
  }

  bindShortcuts() {
    window.addEventListener("keydown", (e) => {
      if ((e.altKey || e.metaKey) && e.code === "Space") {
        e.preventDefault();
        this.toggle();
      }
    });
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    this.isOpen = true;
    this.backdrop.classList.remove("hidden");
    this.input.value = "";
    this.selectedIndex = 0;
    this.updateResults();
    requestAnimationFrame(() => this.input.focus());
  }

  close() {
    this.isOpen = false;
    this.backdrop.classList.add("hidden");
  }

  async updateResults() {
    const q = this.input.value.trim();
    const ql = q.toLowerCase();

    const matchedStatic = this.staticEntries.filter(
      (e) => !ql || e.title.toLowerCase().includes(ql) || e.subtitle.toLowerCase().includes(ql)
    );

    const dynamic = [];
    if (q.startsWith("http://") || q.startsWith("https://") || /^[a-z0-9-]+\.[a-z]{2,}/i.test(q)) {
      const url = q.startsWith("http") ? q : `https://${q}`;
      dynamic.push({
        kind: "web",
        title: `Open ${url}`,
        subtitle: "Launch in Scramjet Embedded Browser",
        appId: "browser",
        args: { url },
      });
    }

    let fileMatches = [];
    if (ql.length >= 1) {
      try {
        const files = await this.opfs.search(ql, "/");
        fileMatches = files.map((f) => ({
          kind: "file",
          title: f.name,
          subtitle: `OPFS ${f.kind} • ${f.path}`,
          appId: f.kind === "directory" ? "files" : "preview",
          args: { path: f.path },
        }));
      } catch {
        // Ignore OPFS search errors before init
      }
    }

    this.results = [...dynamic, ...matchedStatic, ...fileMatches].slice(0, 10);
    this.selectedIndex = 0;
    this.renderResults();
  }

  renderResults() {
    this.resultsEl.innerHTML = "";
    if (this.results.length === 0) {
      this.resultsEl.innerHTML = `<div class="spotlight-empty">No matching files, tools, or apps</div>`;
      return;
    }
    this.results.forEach((item, idx) => {
      const row = document.createElement("button");
      row.className = `spotlight-row${idx === this.selectedIndex ? " selected" : ""}`;
      row.innerHTML = `
        <span class="spotlight-badge">${item.kind.toUpperCase()}</span>
        <div class="spotlight-meta">
          <div class="spotlight-title">${item.title}</div>
          <div class="spotlight-sub">${item.subtitle}</div>
        </div>
      `;
      row.addEventListener("click", () => this.activate(item));
      this.resultsEl.appendChild(row);
    });
  }

  activate(item) {
    if (!item) return;
    this.close();
    this.onLaunch(item.appId, item.args || {});
  }
}
