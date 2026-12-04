import { WALLPAPER_PRESETS } from "../ui/wallpaper.js";

const BROWSER_SETTINGS_KEY = "webos_browser_settings_v1";

export function getBrowserSettings() {
  try {
    const raw = localStorage.getItem(BROWSER_SETTINGS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {
    searchEngine: "https://duckduckgo.com/?q=",
    homepage: "webos://home",
    downloadInterception: true,
  };
}

export function saveBrowserSettings(next) {
  localStorage.setItem(BROWSER_SETTINGS_KEY, JSON.stringify(next));
  try {
    const ch = new BroadcastChannel("os-settings");
    ch.postMessage({ downloadInterception: next.downloadInterception });
    ch.close();
  } catch {
    // ignore
  }
}

export function openSettings({ windowManager, profiler, wallpaper, opfs, microkernel, initialTab = "appearance" }) {
  let activeTab = initialTab;

  const win = windowManager.createWindow({
    appId: "settings",
    title: "System Settings",
    width: 780,
    height: 540,
  });

  const tabs = [
    { id: "appearance", label: "🎨 Appearance" },
    { id: "performance", label: "⚡ Performance" },
    { id: "storage", label: "💾 Storage & Disk" },
    { id: "browser", label: "🌐 Browser" },
    { id: "linux", label: "🐧 Linux Runtime" },
    { id: "credits", label: "ℹ️ Credits" },
  ];

  win.bodyEl.innerHTML = `
    <div class="set-root">
      <aside class="set-sidebar">
        ${tabs.map((t) => `<button class="set-tab-btn" data-tab="${t.id}">${t.label}</button>`).join("")}
      </aside>
      <div class="set-content" id="set-content"></div>
    </div>
  `;

  const contentEl = win.bodyEl.querySelector("#set-content");

  function renderTab() {
    win.bodyEl.querySelectorAll(".set-tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === activeTab);
    });

    if (activeTab === "appearance") {
      const curBlur = getComputedStyle(document.documentElement).getPropertyValue("--glass-blur").trim() || "28px";
      const blurNum = parseInt(curBlur, 10) || 28;

      contentEl.innerHTML = `
        <h2>Appearance & Wallpaper</h2>
        <p class="set-sub">Choose from 5 built-in procedural wallpapers or upload your own image.</p>
        <div class="wp-grid">
          ${WALLPAPER_PRESETS.map(
            (p) => `
            <button class="wp-card ${wallpaper.config.type === "preset" && wallpaper.config.presetId === p.id ? "active" : ""}" data-preset="${p.id}">
              <div class="wp-swatch" style="background:${p.preview}"></div>
              <div class="wp-name">${p.name}</div>
              <div class="wp-desc">${p.desc}</div>
            </button>
          `
          ).join("")}
        </div>
        <div class="set-section">
          <label class="set-row">
            <span>Custom Wallpaper Image</span>
            <input type="file" id="set-wp-file" accept="image/*" />
          </label>
          <div class="set-row">
            <span>Custom Image URL</span>
            <div style="display:flex;gap:6px">
              <input type="text" id="set-wp-url" class="set-input" placeholder="https://..." value="${wallpaper.config.customUrl || ""}" />
              <button class="rf-btn" id="set-wp-url-btn">Apply</button>
            </div>
          </div>
          <label class="set-row">
            <span>Frosted Glass Blur (<strong id="set-blur-val">${blurNum}px</strong>)</span>
            <input type="range" id="set-blur-range" min="8" max="44" value="${blurNum}" />
          </label>
          <label class="set-row">
            <span>Accent Color</span>
            <input type="color" id="set-accent-color" value="#3b82f6" />
          </label>
        </div>
      `;

      contentEl.querySelectorAll(".wp-card").forEach((c) => {
        c.addEventListener("click", () => {
          wallpaper.setPreset(c.dataset.preset);
          renderTab();
        });
      });

      contentEl.querySelector("#set-wp-file").addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          wallpaper.setCustomImage(String(reader.result));
          renderTab();
        };
        reader.readAsDataURL(file);
      });

      contentEl.querySelector("#set-wp-url-btn").addEventListener("click", () => {
        const url = contentEl.querySelector("#set-wp-url").value.trim();
        if (url) {
          wallpaper.setCustomImage(url);
          renderTab();
        }
      });

      contentEl.querySelector("#set-blur-range").addEventListener("input", (e) => {
        const v = `${e.target.value}px`;
        document.documentElement.style.setProperty("--glass-blur", v);
        contentEl.querySelector("#set-blur-val").textContent = v;
      });

      contentEl.querySelector("#set-accent-color").addEventListener("input", (e) => {
        document.documentElement.style.setProperty("--accent", e.target.value);
      });
    } else if (activeTab === "performance") {
      const t = profiler.telemetry;
      contentEl.innerHTML = `
        <h2>Performance & System Profiler</h2>
        <p class="set-sub">Hardware auto-tuning and Wasm linear memory budgeting.</p>
        <div class="set-section">
          <div class="set-row">
            <div>
              <strong>Graphics & Compositor Mode</strong>
              <div class="set-muted">Full Fidelity enables multi-layer Gaussian blur; Performance Mode optimizes for 4–8 GB Chromebooks.</div>
            </div>
            <select id="set-perf-mode" class="set-select">
              <option value="full-fidelity" ${profiler.mode === "full-fidelity" ? "selected" : ""}>Full Fidelity (Frosted Glass)</option>
              <option value="performance" ${profiler.mode === "performance" ? "selected" : ""}>Performance Mode (Low-Power)</option>
            </select>
          </div>
          <div class="set-row"><span>Device Memory</span><strong>${t.deviceMemoryGB} GB</strong></div>
          <div class="set-row"><span>CPU Cores</span><strong>${t.cores}</strong></div>
          <div class="set-row"><span>WebGL GPU Tier</span><strong>${t.gpu.tier} (${t.gpu.renderer})</strong></div>
          <div class="set-row"><span>SharedArrayBuffer (COOP/COEP)</span><strong>${t.sharedArrayBuffer ? "Enabled" : "Disabled"}</strong></div>
          <div class="set-row"><span>Global Wasm Budget (35% RAM)</span><strong>${microkernel.getUsedMB()} / ${microkernel.getBudgetMB()} MB</strong></div>
        </div>
      `;
      contentEl.querySelector("#set-perf-mode").addEventListener("change", (e) => {
        profiler.setMode(e.target.value);
        renderTab();
      });
    } else if (activeTab === "storage") {
      const info = opfs.getStorageInfo();
      contentEl.innerHTML = `
        <h2>Storage & Virtual Disk</h2>
        <p class="set-sub">Swap seamlessly between Browser OPFS memory and a real folder on your machine.</p>
        <div class="set-section">
          <div class="set-row">
            <span>Active Storage Backend</span>
            <strong class="set-pill">${info.mode === "local-folder" ? `Local Folder: ${info.name}` : "Browser OPFS"}</strong>
          </div>
          <div class="set-row">
            <div>
              <strong>Use Local Machine Folder</strong>
              <div class="set-muted">Mounts a real directory from your computer via File System Access API.</div>
            </div>
            <button class="rf-btn" id="set-swap-local" ${info.supportedLocalPicker ? "" : "disabled"}>Choose Machine Folder…</button>
          </div>
          <div class="set-row">
            <div>
              <strong>Use Browser OPFS</strong>
              <div class="set-muted">Sandboxed Origin Private File System inside browser storage.</div>
            </div>
            <button class="rf-btn" id="set-swap-opfs">Use Browser OPFS</button>
          </div>
          <div class="set-muted" id="set-storage-msg"></div>
        </div>
      `;

      contentEl.querySelector("#set-swap-local").addEventListener("click", async () => {
        const msg = contentEl.querySelector("#set-storage-msg");
        try {
          const name = await opfs.useLocalDirectory();
          msg.textContent = `Swapped OS disk to local folder "${name}".`;
          renderTab();
        } catch (err) {
          msg.textContent = `Error: ${err.message}`;
        }
      });

      contentEl.querySelector("#set-swap-opfs").addEventListener("click", () => {
        opfs.useOPFS();
        renderTab();
      });
    } else if (activeTab === "browser") {
      const bs = getBrowserSettings();
      contentEl.innerHTML = `
        <h2>Browser Settings</h2>
        <p class="set-sub">Configure Scramjet search engine, homepage, and OPFS download hijacking.</p>
        <div class="set-section">
          <label class="set-row">
            <span>Default Search Engine</span>
            <select id="set-br-engine" class="set-select">
              <option value="https://duckduckgo.com/?q=" ${bs.searchEngine.includes("duckduckgo") ? "selected" : ""}>DuckDuckGo</option>
              <option value="https://en.wikipedia.org/w/index.php?search=" ${bs.searchEngine.includes("wikipedia") ? "selected" : ""}>Wikipedia</option>
              <option value="https://www.google.com/search?q=" ${bs.searchEngine.includes("google") ? "selected" : ""}>Google</option>
              <option value="https://www.bing.com/search?q=" ${bs.searchEngine.includes("bing") ? "selected" : ""}>Bing</option>
            </select>
          </label>
          <label class="set-row">
            <span>Homepage URL</span>
            <input type="text" id="set-br-home" class="set-input" value="${bs.homepage}" />
          </label>
          <label class="set-row">
            <span>Hijack Downloads to /Downloads</span>
            <input type="checkbox" id="set-br-dl" ${bs.downloadInterception ? "checked" : ""} />
          </label>
          <div class="set-row">
            <span>Browsing History</span>
            <button class="rf-btn" id="set-br-clear">Clear History</button>
          </div>
        </div>
      `;
      const update = () => {
        saveBrowserSettings({
          searchEngine: contentEl.querySelector("#set-br-engine").value,
          homepage: contentEl.querySelector("#set-br-home").value.trim() || "webos://home",
          downloadInterception: contentEl.querySelector("#set-br-dl").checked,
        });
      };
      contentEl.querySelector("#set-br-engine").addEventListener("change", update);
      contentEl.querySelector("#set-br-home").addEventListener("change", update);
      contentEl.querySelector("#set-br-dl").addEventListener("change", update);
      contentEl.querySelector("#set-br-clear").addEventListener("click", () => {
        localStorage.removeItem("webos_browser_history_v1");
        contentEl.querySelector("#set-br-clear").textContent = "Cleared ✓";
      });
    } else if (activeTab === "linux") {
      contentEl.innerHTML = `
        <h2>Linux Runtime</h2>
        <p class="set-sub">RAM-capped Wasm Linux execution and X11 compositor settings.</p>
        <div class="set-section">
          <div class="set-row"><span>Default Linux RAM Cap</span><strong>${profiler.budget.linuxDefaultMB} MB</strong></div>
          <div class="set-row"><span>Maximum Allowed RAM Cap</span><strong>${profiler.budget.linuxMaxMB} MB</strong></div>
          <div class="set-row"><span>Unfocused X11 FPS Cap</span><strong>${profiler.budget.unfocusedFpsCap} FPS</strong></div>
          <div class="set-row"><span>9p OPFS Mount</span><strong>/Home & /Downloads</strong></div>
        </div>
      `;
    } else if (activeTab === "credits") {
      contentEl.innerHTML = `
        <h2>About & Credits</h2>
        <p class="set-sub">WebOS — Custom WebAssembly Microkernel Desktop</p>
        <div class="set-section">
          <div class="set-row"><span>Microkernel</span><strong>Custom 458B kernel.wasm</strong></div>
          <div class="set-row"><span>Files Explorer</span><strong>Inspired by rustyfiles</strong></div>
          <div class="set-row"><span>Web Proxy Transport</span><strong>Scramjet + Wisp Protocol</strong></div>
          <div class="set-row"><span>Terminal Emulator</span><strong>xterm.js + Wasm POSIX/X11</strong></div>
          <div class="set-row"><span>Video Player</span><strong>Invidious Open API</strong></div>
        </div>
      `;
    }
  }

  win.bodyEl.querySelectorAll(".set-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab;
      renderTab();
    });
  });

  renderTab();
  return win;
}
