import { getBrowserSettings } from "./settings.js";
import { osPrompt, osAlert } from "../ui/modal.js";

const HISTORY_KEY = "webos_browser_history_v1";
const BOOKMARKS_KEY = "webos_browser_bookmarks_v1";

const DEFAULT_BOOKMARKS = [
  { title: "DuckDuckGo", url: "https://duckduckgo.com", icon: "🦆" },
  { title: "Wikipedia", url: "https://en.wikipedia.org", icon: "📚" },
  { title: "Hacker News", url: "https://news.ycombinator.com", icon: "🟧" },
  { title: "GitHub", url: "https://github.com", icon: "🐙" },
  { title: "MDN Web Docs", url: "https://developer.mozilla.org", icon: "📘" },
];

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

function pushHistory(url, title = "") {
  if (!url || url.startsWith("about:") || url.startsWith("webos://")) return;
  const list = loadHistory().filter((h) => h.url !== url);
  list.unshift({ url, title: title || url, visitedAt: Date.now() });
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 100)));
}

function loadBookmarks() {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    return raw ? JSON.parse(raw) : [...DEFAULT_BOOKMARKS];
  } catch {
    return [...DEFAULT_BOOKMARKS];
  }
}

function saveBookmarks(list) {
  localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(list));
}

/**
 * Multi-Tab Scramjet Web Browser
 * - Native `webos://home` start page with search engine bar & bookmarks
 * - Full URL sync via postMessage (`scramjet:navigate`)
 * - History panel, Download Manager bar, Browser Settings link
 * - "Add Website as App" (pins fullscreen Web App to Dock & App Drawer)
 */
export function openScramjetBrowser({
  windowManager,
  opfs,
  appRegistry,
  onLaunch,
  initialUrl = null,
  standaloneApp = null,
}) {
  const settings = getBrowserSettings();
  const startUrl = standaloneApp?.url || initialUrl || settings.homepage || "webos://home";
  const isStandalone = Boolean(standaloneApp);

  const win = windowManager.createWindow({
    appId: standaloneApp?.id || "browser",
    title: standaloneApp?.name || "Browser",
    width: isStandalone ? Math.min(1180, window.innerWidth - 40) : 980,
    height: isStandalone ? Math.min(760, window.innerHeight - 100) : 640,
    menus: {
      appName: standaloneApp?.name || "Browser",
      File: [
        { label: "New Tab", shortcut: "Alt+T", action: () => createTab(getBrowserSettings().homepage) },
        { label: "Close Tab", action: () => closeTab(activeTabId) },
        { separator: true },
        { label: "Close Window", action: () => win.close() },
      ],
      View: [
        { label: "Home Page", action: () => navigateActive("webos://home") },
        { label: "Reload", action: () => reloadActive() },
        { label: "Toggle Fullscreen", action: () => win.zoom() },
        { label: "History", action: () => togglePanel("history") },
        { label: "Downloads", action: () => togglePanel("downloads") },
      ],
      Window: [
        { label: "Minimize", action: () => win.minimize() },
        { label: "Zoom", action: () => win.zoom() },
      ],
    },
  });

  if (isStandalone) {
    win.setFullscreen(true);
  }

  win.bodyEl.innerHTML = `
    <div class="br-shell">
      ${
        isStandalone
          ? ""
          : `
        <div class="br-tabs-bar" id="br-tabs-bar">
          <div class="br-tabs-list" id="br-tabs-list"></div>
          <button class="br-tab-add" id="br-tab-add" title="New Tab">+</button>
        </div>
        <div class="br-toolbar">
          <button class="rf-btn" id="br-back" title="Back">◀</button>
          <button class="rf-btn" id="br-fwd" title="Forward">▶</button>
          <button class="rf-btn" id="br-reload" title="Reload">↻</button>
          <button class="rf-btn" id="br-home" title="Home">🏠</button>
          <input class="br-url-input" id="br-url" type="text" spellcheck="false" placeholder="Search or enter website URL…" />
          <button class="rf-btn" id="br-add-app" title="Add Website as Fullscreen Dock App">+ App</button>
          <button class="rf-btn" id="br-history-btn" title="History">History</button>
          <button class="rf-btn" id="br-dl-btn" title="Downloads">Downloads</button>
          <button class="rf-btn" id="br-set-btn" title="Browser Settings">⚙️</button>
        </div>
      `
      }
      <div class="br-main-area">
        <div class="br-frames-wrap" id="br-frames-wrap"></div>
        <aside class="br-side-panel hidden" id="br-side-panel"></aside>
      </div>
      <div class="br-dl-bar hidden" id="br-dl-bar"></div>
    </div>
  `;

  const tabsListEl = win.bodyEl.querySelector("#br-tabs-list");
  const framesWrap = win.bodyEl.querySelector("#br-frames-wrap");
  const urlInput = win.bodyEl.querySelector("#br-url");
  const sidePanel = win.bodyEl.querySelector("#br-side-panel");
  const dlBar = win.bodyEl.querySelector("#br-dl-bar");

  let tabs = [];
  let activeTabId = null;
  let nextTabId = 1;
  let activePanel = null;
  const recentDownloads = [];

  async function ensureSwController() {
    if (!("serviceWorker" in navigator)) return false;
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return true;
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve(Boolean(navigator.serviceWorker.controller)), 1200);
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        () => {
          clearTimeout(t);
          resolve(true);
        },
        { once: true }
      );
    });
  }

  function resolveInputToUrl(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed || trimmed === "webos://home") return "webos://home";
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(trimmed)) return `https://${trimmed}`;
    return `${getBrowserSettings().searchEngine}${encodeURIComponent(trimmed)}`;
  }

  function renderHomePage(tab) {
    const curSettings = getBrowserSettings();
    const engineName = curSettings.searchEngine.includes("duckduckgo")
      ? "DuckDuckGo"
      : curSettings.searchEngine.includes("google")
      ? "Google"
      : curSettings.searchEngine.includes("bing")
      ? "Bing"
      : "Wikipedia";
    const bookmarks = loadBookmarks();
    const history = loadHistory().slice(0, 6);

    tab.homeEl.innerHTML = `
      <div class="br-home-inner">
        <div class="br-home-hero">
          <div class="br-home-logo">🧭 WebOS Browser</div>
          <div class="br-home-sub">Searching with <strong>${engineName}</strong> · Scramjet Sandboxed</div>
          <div class="br-home-search-row">
            <input type="text" class="br-home-search" id="br-home-search" placeholder="Search ${engineName} or type a URL…" />
            <button class="rf-btn br-home-go" id="br-home-go">Search</button>
          </div>
        </div>
        <div class="br-home-section">
          <div class="br-home-sec-hdr">
            <span>Bookmarks</span>
            <button class="rf-btn" id="br-bm-add">+ Add Bookmark</button>
          </div>
          <div class="br-bm-grid">
            ${bookmarks
              .map(
                (bm, i) => `
              <div class="br-bm-card" data-idx="${i}">
                <button class="br-bm-del" data-del="${i}" title="Remove">×</button>
                <button class="br-bm-open" data-url="${bm.url}">
                  <span class="br-bm-icon">${bm.icon || "🌐"}</span>
                  <span class="br-bm-title">${bm.title}</span>
                </button>
              </div>
            `
              )
              .join("")}
          </div>
        </div>
        ${
          history.length > 0
            ? `
          <div class="br-home-section">
            <div class="br-home-sec-hdr"><span>Recently Visited</span></div>
            <div class="br-recent-row">
              ${history
                .map(
                  (h) => `<button class="br-recent-pill" data-url="${h.url}">${h.title || h.url}</button>`
                )
                .join("")}
            </div>
          </div>
        `
            : ""
        }
      </div>
    `;

    const sInput = tab.homeEl.querySelector("#br-home-search");
    const doSearch = () => {
      const q = sInput.value.trim();
      if (q) navigateTab(tab, q);
    };
    tab.homeEl.querySelector("#br-home-go").addEventListener("click", doSearch);
    sInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") doSearch();
    });
    tab.homeEl.querySelector("#br-bm-add").addEventListener("click", async () => {
      const title = await osPrompt({ title: "New Bookmark", message: "Bookmark Title:", placeholder: "Example Site" });
      if (!title) return;
      const url = await osPrompt({ title: "Bookmark URL", message: "Enter URL:", defaultValue: "https://" });
      if (!url) return;
      const list = loadBookmarks();
      list.push({ title: title.trim(), url: resolveInputToUrl(url), icon: "🌐" });
      saveBookmarks(list);
      renderHomePage(tab);
    });
    tab.homeEl.querySelectorAll(".br-bm-open").forEach((b) => {
      b.addEventListener("click", () => navigateTab(tab, b.dataset.url));
    });
    tab.homeEl.querySelectorAll(".br-bm-del").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const list = loadBookmarks();
        list.splice(Number(b.dataset.del), 1);
        saveBookmarks(list);
        renderHomePage(tab);
      });
    });
    tab.homeEl.querySelectorAll(".br-recent-pill").forEach((b) => {
      b.addEventListener("click", () => navigateTab(tab, b.dataset.url));
    });
  }

  function createTab(url = startUrl) {
    const id = `tab-${nextTabId++}`;
    const frame = document.createElement("iframe");
    frame.className = "br-frame";
    frame.sandbox = "allow-scripts allow-same-origin allow-forms allow-popups allow-modals";

    const homeEl = document.createElement("div");
    homeEl.className = "br-home-page";

    framesWrap.appendChild(frame);
    framesWrap.appendChild(homeEl);

    const tab = { id, url: resolveInputToUrl(url), title: "New Tab", frame, homeEl };
    tabs.push(tab);
    switchTab(id);
    navigateTab(tab, tab.url);
    return tab;
  }

  async function navigateTab(tab, rawInput) {
    const targetUrl = resolveInputToUrl(rawInput);
    tab.url = targetUrl;

    if (targetUrl === "webos://home") {
      tab.title = "Home";
      tab.frame.src = "about:blank";
      tab.frame.classList.add("hidden");
      tab.homeEl.classList.remove("hidden");
      renderHomePage(tab);
      if (tab.id === activeTabId && urlInput) urlInput.value = "";
      if (!isStandalone && tab.id === activeTabId) win.setTitle("Browser — Home");
      renderTabs();
      return;
    }

    tab.homeEl.classList.add("hidden");
    tab.frame.classList.remove("hidden");
    tab.title = new URL(targetUrl).hostname;
    if (tab.id === activeTabId && urlInput) {
      urlInput.value = targetUrl;
    }
    renderTabs();
    await ensureSwController();
    tab.frame.src = `/scramjet/${encodeURIComponent(targetUrl)}`;
    pushHistory(targetUrl, tab.title);
  }

  function navigateActive(url) {
    const cur = tabs.find((t) => t.id === activeTabId);
    if (cur) navigateTab(cur, url);
  }

  function switchTab(id) {
    activeTabId = id;
    for (const t of tabs) {
      const isAct = t.id === id;
      t.frame.classList.toggle("active", isAct);
      t.homeEl.classList.toggle("active", isAct);
    }
    const cur = tabs.find((t) => t.id === id);
    if (cur && urlInput && document.activeElement !== urlInput) {
      urlInput.value = cur.url === "webos://home" ? "" : cur.url;
    }
    if (cur && !isStandalone) {
      win.setTitle(`Browser — ${cur.title || cur.url}`);
    }
    renderTabs();
  }

  function closeTab(id) {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const [removed] = tabs.splice(idx, 1);
    removed.frame.src = "about:blank";
    removed.frame.remove();
    removed.homeEl.remove();
    if (tabs.length === 0) {
      createTab("webos://home");
      return;
    }
    if (activeTabId === id) {
      switchTab(tabs[Math.max(0, idx - 1)].id);
    } else {
      renderTabs();
    }
  }

  function renderTabs() {
    if (!tabsListEl) return;
    tabsListEl.innerHTML = "";
    for (const t of tabs) {
      const btn = document.createElement("div");
      btn.className = `br-tab${t.id === activeTabId ? " active" : ""}`;
      btn.innerHTML = `
        <span class="br-tab-title">${t.title || t.url}</span>
        <button class="br-tab-close" title="Close Tab">×</button>
      `;
      btn.addEventListener("click", () => switchTab(t.id));
      btn.querySelector(".br-tab-close").addEventListener("click", (e) => {
        e.stopPropagation();
        closeTab(t.id);
      });
      tabsListEl.appendChild(btn);
    }
  }

  function reloadActive() {
    const cur = tabs.find((t) => t.id === activeTabId);
    if (cur) navigateTab(cur, cur.url);
  }

  function togglePanel(kind) {
    if (!sidePanel) return;
    if (activePanel === kind) {
      activePanel = null;
      sidePanel.classList.add("hidden");
      return;
    }
    activePanel = kind;
    sidePanel.classList.remove("hidden");
    renderPanel();
  }

  function renderPanel() {
    if (!sidePanel || !activePanel) return;
    if (activePanel === "history") {
      const hist = loadHistory();
      sidePanel.innerHTML = `
        <div class="br-panel-hdr"><strong>History</strong><button class="rf-btn" id="br-panel-x">×</button></div>
        <div class="br-panel-list">
          ${hist.length === 0 ? `<div class="set-muted">No history yet.</div>` : ""}
          ${hist
            .map(
              (h) => `
            <button class="br-hist-item" data-url="${h.url}">
              <div class="br-hist-title">${h.title}</div>
              <div class="br-hist-url">${h.url}</div>
            </button>
          `
            )
            .join("")}
        </div>
      `;
      sidePanel.querySelectorAll(".br-hist-item").forEach((b) => {
        b.addEventListener("click", () => navigateActive(b.dataset.url));
      });
    } else if (activePanel === "downloads") {
      sidePanel.innerHTML = `
        <div class="br-panel-hdr"><strong>Downloads</strong><button class="rf-btn" id="br-panel-x">×</button></div>
        <div class="br-panel-list">
          ${recentDownloads.length === 0 ? `<div class="set-muted">No downloads this session.</div>` : ""}
          ${recentDownloads
            .map(
              (d) => `
            <div class="br-dl-item">
              <div><strong>${d.name}</strong><div class="set-muted">${d.path}</div></div>
              <button class="rf-btn br-open-dl">Files</button>
            </div>
          `
            )
            .join("")}
        </div>
      `;
      sidePanel.querySelectorAll(".br-open-dl").forEach((b) => {
        b.addEventListener("click", () => onLaunch?.("files", { path: "/Downloads" }));
      });
    }
    sidePanel.querySelector("#br-panel-x")?.addEventListener("click", () => {
      activePanel = null;
      sidePanel.classList.add("hidden");
    });
  }

  const onMsg = (e) => {
    if (!e.data || e.data.type !== "scramjet:navigate") return;
    const tab = tabs.find((t) => t.frame.contentWindow === e.source);
    if (!tab) return;
    if (e.data.url && /^https?:\/\//i.test(e.data.url)) {
      tab.url = e.data.url;
      tab.title = e.data.title || new URL(e.data.url).hostname;
      if (tab.id === activeTabId && urlInput && document.activeElement !== urlInput) {
        urlInput.value = tab.url;
      }
      if (!isStandalone && tab.id === activeTabId) {
        win.setTitle(`Browser — ${tab.title}`);
      }
      pushHistory(tab.url, tab.title);
      renderTabs();
      if (activePanel === "history") renderPanel();
    }
  };
  window.addEventListener("message", onMsg);

  if (!isStandalone) {
    win.bodyEl.querySelector("#br-tab-add").addEventListener("click", () => createTab(getBrowserSettings().homepage));
    win.bodyEl.querySelector("#br-reload").addEventListener("click", reloadActive);
    win.bodyEl.querySelector("#br-home").addEventListener("click", () => navigateActive("webos://home"));
    win.bodyEl.querySelector("#br-back").addEventListener("click", () => {
      const cur = tabs.find((t) => t.id === activeTabId);
      try { cur?.frame.contentWindow?.history.back(); } catch {}
    });
    win.bodyEl.querySelector("#br-fwd").addEventListener("click", () => {
      const cur = tabs.find((t) => t.id === activeTabId);
      try { cur?.frame.contentWindow?.history.forward(); } catch {}
    });
    urlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") navigateActive(urlInput.value);
    });
    win.bodyEl.querySelector("#br-history-btn").addEventListener("click", () => togglePanel("history"));
    win.bodyEl.querySelector("#br-dl-btn").addEventListener("click", () => togglePanel("downloads"));
    win.bodyEl.querySelector("#br-set-btn").addEventListener("click", () => onLaunch?.("settings", { tab: "browser" }));
    win.bodyEl.querySelector("#br-add-app").addEventListener("click", async () => {
      const cur = tabs.find((t) => t.id === activeTabId);
      if (!cur || cur.url === "webos://home") {
        await osAlert({ title: "Add Website as App", message: "Navigate to a website first before adding it as an app." });
        return;
      }
      const name = await osPrompt({
        title: "Add Website as App",
        message: "Enter the name for this Dock & App Drawer Web App:",
        defaultValue: cur.title || new URL(cur.url).hostname,
      });
      if (!name || !name.trim()) return;
      const id = `webapp-${Date.now()}`;
      appRegistry.installApp(
        {
          id,
          name: name.trim(),
          category: "Web Apps",
          kind: "webapp",
          url: cur.url,
          icon: "webapp",
          color: "#0284c7",
        },
        { pin: true }
      );
      await osAlert({ title: "App Installed", message: `"${name.trim()}" was pinned to the Dock and added to the App Drawer.` });
    });
  }

  const unsubOpfs = opfs.onEvent((ev) => {
    if (ev.type === "download-complete") {
      recentDownloads.unshift(ev);
      if (dlBar) {
        dlBar.innerHTML = `<span>Downloaded <strong>${ev.name}</strong> → /Downloads</span><button class="rf-btn" id="br-dl-show">Show in Files</button>`;
        dlBar.classList.remove("hidden");
        dlBar.querySelector("#br-dl-show").addEventListener("click", () => onLaunch?.("files", { path: "/Downloads" }));
        setTimeout(() => dlBar.classList.add("hidden"), 5000);
      }
      if (activePanel === "downloads") renderPanel();
    }
  });

  win.onClose = () => {
    window.removeEventListener("message", onMsg);
    unsubOpfs();
    for (const t of tabs) {
      t.frame.src = "about:blank";
    }
  };

  createTab(startUrl);
  return win;
}
