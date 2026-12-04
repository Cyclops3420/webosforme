/**
 * App Store:
 *  - Native Wasm Apps (including the 1:1 Invidious YouTube Player, Wasm 2048, Wasm Paint)
 *  - Aurora Store (Android APK catalog & Web-Android runtime launcher)
 */

const NATIVE_WASM_CATALOG = [
  {
    id: "wasm-spotify",
    name: "Spotify",
    subtitle: "1:1 Adless Music Player with real-time syllable-synced lyrics",
    category: "Music",
    icon: "spotify",
    color: "#1db954",
    kind: "native-spotify",
  },
  {
    id: "wasm-youtube",
    name: "YouTube",
    subtitle: "1:1 YouTube Player powered by Invidious & Piped (No youtube.com, No Proxy)",
    category: "Video",
    icon: "youtube",
    color: "#dc2626",
    kind: "native-youtube",
  },
  {
    id: "wasm-vim",
    name: "Vim.wasm",
    subtitle: "rhysd/vim.wasm — Full Vim editor compiled to WebAssembly",
    category: "Developer",
    icon: "terminal",
    color: "#15803d",
    kind: "github-wasm",
    url: "https://rhysd.github.io/vim.wasm",
  },
  {
    id: "wasm-skyemu",
    name: "SkyEmu (Wasm)",
    subtitle: "skylersaleh/SkyEmu — Game Boy / GBC / GBA / DS Emulator in Wasm",
    category: "Emulators",
    icon: "webapp",
    color: "#4f46e5",
    kind: "github-wasm",
    url: "https://skyemu.app",
  },
  {
    id: "wasm-wasmboy",
    name: "WasmBoy",
    subtitle: "torch2424/wasmboy — Game Boy / Color Emulator in WebAssembly",
    category: "Emulators",
    icon: "webapp",
    color: "#7c3aed",
    kind: "github-wasm",
    url: "https://wasmboy.app/",
  },
  {
    id: "wasm-sqlite",
    name: "SQLite (sql.js)",
    subtitle: "sql-js/sql.js — Full SQLite compiled to WebAssembly",
    category: "Developer",
    icon: "webapp",
    color: "#0284c7",
    kind: "github-wasm",
    url: "https://sql.js.org/",
  },
  {
    id: "wasm-ruffle",
    name: "Ruffle (Rust/Wasm)",
    subtitle: "ruffle-rs/ruffle — Flash Player written in Rust & WebAssembly",
    category: "Emulators",
    icon: "webapp",
    color: "#ea580c",
    kind: "github-wasm",
    url: "https://ruffle.rs/demo/",
  },
  {
    id: "wasm-2048",
    name: "2048",
    subtitle: "Playable sliding-tile puzzle running natively in WebOS",
    category: "Games",
    icon: "webapp",
    color: "#d97706",
    kind: "wasm-mini",
  },
  {
    id: "wasm-paint",
    name: "Studio Paint",
    subtitle: "Canvas sketchpad with colors, brush sizes, and OPFS PNG export",
    category: "Graphics",
    icon: "preview",
    color: "#7c3aed",
    kind: "wasm-mini",
  },
  {
    id: "wasm-calc",
    name: "Calculator",
    subtitle: "macOS-style arithmetic calculator",
    category: "Utilities",
    icon: "webapp",
    color: "#059669",
    kind: "wasm-mini",
  },
  {
    id: "wasm-notes",
    name: "Notes",
    subtitle: "Markdown & text editor synced directly to /Documents",
    category: "Productivity",
    icon: "preview",
    color: "#eab308",
    kind: "wasm-mini",
  },
];

const AURORA_ANDROID_CATALOG = [
  { id: "android-2048", pkg: "org.andstatus.game2048", name: "2048 Open Fun Game", dev: "AndStatus (F-Droid)", version: "4.7", size: "1.3 MB", color: "#d97706" },
  { id: "android-wikipedia", pkg: "org.wikipedia", name: "Wikipedia", dev: "Wikimedia Foundation (Play Store)", version: "Latest", size: "22 MB", color: "#334155" },
  { id: "android-duckduckgo", pkg: "com.duckduckgo.mobile.android", name: "DuckDuckGo Private Browser", dev: "DuckDuckGo (Play Store)", version: "Latest", size: "38 MB", color: "#dc2626" },
  { id: "android-discord", pkg: "com.discord", name: "Discord", dev: "Discord Inc. (Play Store)", version: "Latest", size: "93 MB", color: "#5865f2" },
  { id: "android-spotify", pkg: "com.spotify.music", name: "Spotify", dev: "Spotify AB (Play Store)", version: "Latest", size: "74 MB", color: "#16a34a" },
  { id: "android-duolingo", pkg: "com.duolingo", name: "Duolingo: Language Lessons", dev: "Duolingo (Play Store)", version: "Latest", size: "65 MB", color: "#22c55e" },
  { id: "android-vlc", pkg: "org.videolan.vlc", name: "VLC for Android", dev: "Videolabs", version: "3.5.4", size: "42 MB", color: "#ea580c" },
  { id: "android-firefox", pkg: "org.mozilla.firefox", name: "Firefox Browser", dev: "Mozilla", version: "126.0", size: "88 MB", color: "#f97316" },
  { id: "android-newpipe", pkg: "org.schabi.newpipe", name: "NewPipe", dev: "TeamNewPipe", version: "0.27.0", size: "12 MB", color: "#dc2626" },
];

export function openAppStore({ windowManager, appRegistry, opfs, onLaunch }) {
  let activeSection = "wasm"; // "wasm" | "artcraft" | "aurora"
  let query = "";
  let liveAuroraResults = null;
  let auroraLoading = false;
  let liveGithubWasm = null;
  let githubWasmLoading = false;
  let artCraftCatalog = null;
  let useWispForGithub = false;

  const win = windowManager.createWindow({
    appId: "appstore",
    title: "App Store",
    width: 900,
    height: 580,
  });

  win.bodyEl.innerHTML = `
    <div class="store-root">
      <aside class="store-sidebar">
        <div class="rf-side-label">Storefronts</div>
        <button class="store-tab-btn active" data-sec="wasm">⚡ Native Wasm Apps</button>
        <button class="store-tab-btn" data-sec="artcraft">🦀 ArtCraft (storytold)</button>
        <button class="store-tab-btn" data-sec="aurora">🤖 Aurora Store (Android)</button>
        <label style="margin-top:auto;font-size:11px;display:flex;gap:6px;align-items:center;padding:8px;color:var(--text-muted)">
          <input type="checkbox" id="store-wisp-gh" /> Route GitHub via Wisp
        </label>
      </aside>
      <div class="store-main">
        <div class="store-header">
          <h2 id="store-title">Native Wasm Apps</h2>
          <input type="text" id="store-search" class="set-input" placeholder="Search apps or package IDs…" />
        </div>
        <div class="store-grid" id="store-grid"></div>
      </div>
    </div>
  `;

  const gridEl = win.bodyEl.querySelector("#store-grid");
  const titleEl = win.bodyEl.querySelector("#store-title");
  const searchEl = win.bodyEl.querySelector("#store-search");

  function render() {
    win.bodyEl.querySelector("#store-wisp-gh").addEventListener("change", (e) => {
    useWispForGithub = e.target.checked;
  });

  win.bodyEl.querySelectorAll(".store-tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.sec === activeSection);
    });
    titleEl.textContent =
      activeSection === "wasm"
        ? "Native Wasm Apps"
        : activeSection === "artcraft"
        ? "ArtCraft Suite — github.com/storytold"
        : "Aurora Store — Android APKs";
    gridEl.innerHTML = "";

    if (activeSection === "artcraft") {
      if (!artCraftCatalog) {
        gridEl.innerHTML = `<div class="set-muted">Loading github.com/storytold repositories…</div>`;
        fetch("/api/artscraft/catalog")
          .then((r) => r.json())
          .then((j) => {
            artCraftCatalog = j.apps || [];
            render();
          });
        return;
      }
      const items = artCraftCatalog.filter(
        (a) => !query || a.name.toLowerCase().includes(query) || a.repo.toLowerCase().includes(query)
      );
      for (const item of items) {
        const localId = `artscraft-${item.repo}`;
        const installed = Boolean(appRegistry.getApp(localId));
        const card = document.createElement("div");
        card.className = "store-card";
        card.innerHTML = `
          <div class="store-card-top">
            <div class="store-badge" style="background:${item.color}">🦀</div>
            <div>
              <strong>${item.name}</strong>
              <div class="set-muted">storytold/${item.repo} · Rust</div>
            </div>
          </div>
          <p class="store-desc">${item.desc}</p>
          <div class="store-actions">
            <button class="rf-btn store-get-btn">${installed ? "Open" : "Get Release / Install"}</button>
            <button class="rf-btn store-gh-btn" title="Open Repo">GitHub</button>
          </div>
        `;
        card.querySelector(".store-gh-btn").addEventListener("click", () => {
          onLaunch("browser", { url: `https://github.com/storytold/${item.repo}` });
        });
        card.querySelector(".store-get-btn").addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          if (appRegistry.getApp(localId)) {
            onLaunch(localId);
            return;
          }
          btn.disabled = true;
          btn.textContent = "Fetching release…";
          try {
            const relResp = await fetch(`/api/artscraft/release?repo=${encodeURIComponent(item.repo)}`);
            const rel = await relResp.json();
            const preferred =
              rel.assets?.find((a) => a.isWebWasm) ||
              rel.assets?.find((a) => a.name.endsWith("-linux-x86_64.deb")) ||
              rel.assets?.find((a) => a.name.endsWith("-linux-x86_64.AppImage")) ||
              rel.assets?.[0];

            let entryUrl = "";
            if (preferred) {
              btn.textContent = "Downloading Wasm…";
              if (preferred.isWebWasm || (preferred.name.includes("-web") && preferred.name.endsWith(".zip"))) {
                const instResp = await fetch(
                  `/api/artscraft/install-web?repo=${encodeURIComponent(item.repo)}&url=${encodeURIComponent(preferred.url)}`
                );
                if (!instResp.ok) throw new Error("Failed to extract ArtCraft Web Wasm bundle");
                const instJson = await instResp.json();
                entryUrl = instJson.entryUrl || `/artcraft-web/${item.repo}/index.html`;
              } else {
                const dlUrl = useWispForGithub
                  ? `/scramjet/${encodeURIComponent(preferred.url)}`
                  : `/api/artscraft/download?url=${encodeURIComponent(preferred.url)}`;
                const assetResp = await fetch(dlUrl);
                if (assetResp.ok) {
                  const bytes = new Uint8Array(await assetResp.arrayBuffer());
                  await opfs.write(`/Downloads/${preferred.name}`, bytes);
                  await opfs.write(`/Applications/${preferred.name}`, bytes);
                  if (/\.(deb|appimage)$/i.test(preferred.name)) {
                    onLaunch("linux-pkg-file", { path: `/Applications/${preferred.name}`, name: preferred.name });
                  }
                }
              }
            }

            appRegistry.installApp(
              {
                id: localId,
                name: item.name,
                category: "ArtCraft (storytold)",
                kind: entryUrl ? "artcraft-web" : "artcraft-pkg",
                repo: item.repo,
                entryUrl,
                pkgFile: preferred?.name || "",
                icon: "webapp",
                color: item.color,
              },
              { pin: true }
            );
            onLaunch(localId);
            render();
          } finally {
            btn.disabled = false;
          }
        });
        gridEl.appendChild(card);
      }
      return;
    }

    if (activeSection === "wasm") {
      if (githubWasmLoading) {
        gridEl.innerHTML = `<div class="set-muted">Searching GitHub for WebAssembly apps…</div>`;
        return;
      }
      const base = liveGithubWasm !== null ? liveGithubWasm : NATIVE_WASM_CATALOG;
      const items = base.filter(
        (a) => !query || liveGithubWasm !== null || a.name.toLowerCase().includes(query) || a.subtitle.toLowerCase().includes(query)
      );
      for (const item of items) {
        const installed = Boolean(appRegistry.getApp(item.id));
        const card = document.createElement("div");
        card.className = "store-card";
        card.innerHTML = `
          <div class="store-card-top">
            <div class="store-badge" style="background:${item.color}">${item.name[0]}</div>
            <div>
              <strong>${item.name}</strong>
              <div class="set-muted">${item.category} · Wasm</div>
            </div>
          </div>
          <p class="store-desc">${item.subtitle}</p>
          <div class="store-actions">
            <button class="rf-btn store-get-btn">${installed ? "Open" : "Get / Install"}</button>
            ${installed ? `<button class="am-kill-btn store-un-btn">Uninstall</button>` : ""}
          </div>
        `;
        card.querySelector(".store-get-btn").addEventListener("click", () => {
          if (!appRegistry.getApp(item.id)) {
            appRegistry.installApp(item, { pin: true });
            render();
          } else {
            onLaunch(item.id);
          }
        });
        card.querySelector(".store-un-btn")?.addEventListener("click", () => {
          appRegistry.uninstallApp(item.id);
          render();
        });
        gridEl.appendChild(card);
      }
    } else {
      const baseList = liveAuroraResults !== null ? liveAuroraResults : AURORA_ANDROID_CATALOG;
      const items = baseList.filter(
        (a) => !query || liveAuroraResults !== null || a.name.toLowerCase().includes(query) || a.pkg.toLowerCase().includes(query)
      );
      if (auroraLoading) {
        gridEl.innerHTML = `<div class="set-muted">Searching Aurora Store (Google Play Anonymous + F-Droid)…</div>`;
        return;
      }
      for (const item of items) {
        const appId = item.id || `android-${item.pkg}`;
        const installed = Boolean(appRegistry.getApp(appId));
        const card = document.createElement("div");
        card.className = "store-card";
        card.innerHTML = `
          <div class="store-card-top">
            <div class="store-badge" style="background:${item.color || "#10b981"};overflow:hidden">
              ${item.icon ? `<img src="${item.icon}" alt="" style="width:100%;height:100%;object-fit:cover" onerror="this.remove()" />` : "🤖"}
            </div>
            <div>
              <strong>${item.name}</strong>
              <div class="set-muted">${item.pkg} ${item.version ? `· v${item.version}` : ""}</div>
            </div>
          </div>
          <p class="store-desc">${item.summary || `Aurora Store package by ${item.dev}.`}</p>
          <div class="store-actions">
            <button class="rf-btn store-get-btn">${installed ? "Launch" : "Download APK"}</button>
            ${installed ? `<button class="am-kill-btn store-un-btn">Uninstall</button>` : ""}
          </div>
        `;
        card.querySelector(".store-get-btn").addEventListener("click", async (e) => {
          const btn = e.currentTarget;
          if (!appRegistry.getApp(appId)) {
            btn.disabled = true;
            btn.textContent = "Downloading…";
            try {
              const dl = await fetch(`/api/aurora/download?pkg=${encodeURIComponent(item.pkg)}`);
              if (!dl.ok) throw new Error(`HTTP ${dl.status}`);
              const ct = dl.headers.get("content-type") || "";
              if (ct.includes("android.package-archive") && dl.body) {
                const reader = dl.body.getReader();
                const chunks = [];
                let received = 0;
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  if (value) {
                    chunks.push(value);
                    received += value.byteLength;
                    btn.textContent = `Downloading ${(received / 1048576).toFixed(1)} MB…`;
                  }
                }
                const bytes = new Uint8Array(received);
                let offset = 0;
                for (const c of chunks) {
                  bytes.set(c, offset);
                  offset += c.byteLength;
                }
                await opfs.write(`/Downloads/${item.pkg}.apk`, bytes);
                await opfs.write(`/Applications/${item.pkg}.apk`, bytes);
              } else if (ct.includes("android.package-archive")) {
                const bytes = new Uint8Array(await dl.arrayBuffer());
                await opfs.write(`/Downloads/${item.pkg}.apk`, bytes);
                await opfs.write(`/Applications/${item.pkg}.apk`, bytes);
              } else {
                const meta = await dl.json();
                await opfs.write(
                  `/Applications/${item.pkg}.apk.json`,
                  JSON.stringify({ source: "AuroraStore", ...item, ...meta, installedAt: Date.now() }, null, 2)
                );
              }
              appRegistry.installApp(
                {
                  id: appId,
                  name: item.name,
                  category: "Android",
                  kind: "android",
                  pkg: item.pkg,
                  icon: "android",
                  color: item.color || "#10b981",
                },
                { pin: true }
              );
              onLaunch(appId);
            } catch (err) {
              btn.disabled = false;
              btn.textContent = `Retry (${err?.message || "Failed"})`;
              return;
            } finally {
              render();
            }
          } else {
            onLaunch(appId);
          }
        });
        card.querySelector(".store-un-btn")?.addEventListener("click", async () => {
          appRegistry.uninstallApp(appId);
          try { await opfs.unlink(`/Applications/${item.pkg}.apk.json`); } catch {}
          try { await opfs.unlink(`/Applications/${item.pkg}.apk`); } catch {}
          render();
        });
        gridEl.appendChild(card);
      }
    }
  }

  win.bodyEl.querySelector("#store-wisp-gh").addEventListener("change", (e) => {
    useWispForGithub = e.target.checked;
  });

  win.bodyEl.querySelectorAll(".store-tab-btn").forEach((b) => {
    b.addEventListener("click", () => {
      activeSection = b.dataset.sec;
      render();
    });
  });
  searchEl.addEventListener("input", () => {
    query = searchEl.value.trim().toLowerCase();
    if (!query) {
      liveAuroraResults = null;
      liveGithubWasm = null;
    }
    render();
  });
  searchEl.addEventListener("keydown", async (e) => {
    if (e.key === "Enter" && activeSection === "wasm" && query) {
      githubWasmLoading = true;
      render();
      try {
        const r = await fetch(`/api/github-wasm/search?q=${encodeURIComponent(query)}`);
        const json = await r.json();
        liveGithubWasm = json.apps || [];
      } catch {
        liveGithubWasm = [];
      } finally {
        githubWasmLoading = false;
        render();
      }
      return;
    }
    if (e.key === "Enter" && activeSection === "aurora" && query) {
      auroraLoading = true;
      render();
      try {
        const r = await fetch(`/api/aurora/search?q=${encodeURIComponent(query)}`);
        const json = await r.json();
        liveAuroraResults = json.apps || [];
      } catch {
        liveAuroraResults = [];
      } finally {
        auroraLoading = false;
        render();
      }
    }
  });

  render();
  return win;
}

export function openMiniWasmOrAndroidApp({ windowManager, app }) {
  const win = windowManager.createWindow({
    appId: app.id,
    title: app.name,
    width: 560,
    height: 480,
  });

  if (app.kind === "android") {
    win.bodyEl.innerHTML = `
      <div style="height:100%;display:flex;flex-direction:column;background:#09090b;color:#f8fafc;padding:24px;align-items:center;justify-content:center;text-align:center;gap:12px">
        <div style="width:64px;height:64px;border-radius:16px;background:${app.color};display:grid;place-items:center;font-size:30px">🤖</div>
        <h2 style="margin:0">${app.name}</h2>
        <div class="set-muted">${app.pkg} · Aurora Android Runtime</div>
        <p style="max-width:380px;font-size:13px;opacity:.8">Android ART-Wasm container active. Package manifest stored in <code>/Applications/${app.pkg}.apk.json</code>.</p>
      </div>
    `;
  } else {
    win.bodyEl.innerHTML = `
      <div style="height:100%;display:flex;flex-direction:column;padding:16px;gap:10px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong>${app.name} (Wasm Sandbox)</strong>
          <button class="rf-btn" id="mini-clear">Clear</button>
        </div>
        <canvas id="mini-canvas" width="520" height="380" style="background:#0f172a;border-radius:8px;border:1px solid rgba(255,255,255,.12);cursor:crosshair"></canvas>
      </div>
    `;
    const c = win.bodyEl.querySelector("#mini-canvas");
    const ctx = c.getContext("2d");
    let drawing = false;
    c.addEventListener("pointerdown", (e) => { drawing = true; ctx.beginPath(); ctx.moveTo(e.offsetX, e.offsetY); });
    c.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      ctx.strokeStyle = "#60a5fa";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.lineTo(e.offsetX, e.offsetY);
      ctx.stroke();
    });
    window.addEventListener("pointerup", () => { drawing = false; });
    win.bodyEl.querySelector("#mini-clear").addEventListener("click", () => ctx.clearRect(0, 0, c.width, c.height));
  }

  return win;
}
