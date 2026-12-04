/**
 * YouTube Player (1:1 YouTube UI powered by Innertube)
 * - Home, Trending, Shorts (9:16 vertical player), Search
 * - Resolution / Quality selector
 * - Creator Channel Pages
 * - Picture-in-Picture when minimized while playing
 */
const YT_INTERESTS_KEY = "webos_yt_interests_v1";
function recordYtInterest(topic) {
  const clean = String(topic || "").trim();
  if (!clean || clean.length < 2) return;
  try {
    const list = JSON.parse(localStorage.getItem(YT_INTERESTS_KEY) || "[]").filter((x) => x !== clean);
    list.unshift(clean);
    localStorage.setItem(YT_INTERESTS_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {}
}
function getYtInterests() {
  try {
    return JSON.parse(localStorage.getItem(YT_INTERESTS_KEY) || "[]");
  } catch {
    return [];
  }
}

export function openYouTubeInvidious({ windowManager }) {
  let activeVideoEl = null;
  let pipOverlay = null;

  const win = windowManager.createWindow({
    appId: "wasm-youtube",
    title: "YouTube",
    width: 1120,
    height: 700,
    onMinimize: () => {
      if (activeVideoEl && !activeVideoEl.paused) {
        if (document.pictureInPictureEnabled && typeof activeVideoEl.requestPictureInPicture === "function") {
          activeVideoEl.requestPictureInPicture().catch(() => showOsMiniPip());
        } else {
          showOsMiniPip();
        }
      }
    },
    onFocus: () => {
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
      if (pipOverlay) {
        pipOverlay.remove();
        pipOverlay = null;
      }
    },
    onClose: () => {
      if (pipOverlay) pipOverlay.remove();
      if (document.pictureInPictureElement) {
        document.exitPictureInPicture().catch(() => {});
      }
    },
  });

  function showOsMiniPip() {
    if (!activeVideoEl || pipOverlay) return;
    pipOverlay = document.createElement("div");
    pipOverlay.className = "yt-mini-pip";
    pipOverlay.innerHTML = `
      <div class="yt-pip-hdr">
        <span>YouTube PiP</span>
        <button class="rf-btn" id="yt-pip-restore">Restore</button>
      </div>
      <video class="yt-pip-vid" controls autoplay src="${activeVideoEl.src}"></video>
    `;
    const pv = pipOverlay.querySelector(".yt-pip-vid");
    pv.currentTime = activeVideoEl.currentTime || 0;
    activeVideoEl.pause();
    pipOverlay.querySelector("#yt-pip-restore").addEventListener("click", () => {
      activeVideoEl.currentTime = pv.currentTime;
      activeVideoEl.play().catch(() => {});
      pipOverlay.remove();
      pipOverlay = null;
      win.focus();
    });
    document.body.appendChild(pipOverlay);
  }

  win.bodyEl.innerHTML = `
    <div class="yt-root">
      <header class="yt-header">
        <div class="yt-hdr-left">
          <button class="yt-icon-btn" id="yt-menu-btn" title="Menu">☰</button>
          <button class="yt-logo-btn" id="yt-home-btn">
            <span class="yt-play-badge">▶</span>
            <span class="yt-brand">YouTube</span>
          </button>
        </div>
        <div class="yt-search-wrap">
          <input type="text" id="yt-search-input" class="yt-search-input" placeholder="Search" />
          <button class="yt-search-btn" id="yt-search-btn" title="Search">🔍</button>
        </div>
        <div class="yt-hdr-right">
          <span class="yt-status-pill" id="yt-instance-pill">Innertube</span>
        </div>
      </header>
      <div class="yt-body">
        <aside class="yt-sidebar" id="yt-sidebar">
          <button class="yt-nav-btn active" data-feed="popular">🏠 Home</button>
          <button class="yt-nav-btn" data-feed="shorts">📱 Shorts</button>
          <button class="yt-nav-btn" data-feed="trending">🔥 Trending</button>
          <button class="yt-nav-btn" data-feed="Gaming">🎮 Gaming</button>
          <button class="yt-nav-btn" data-feed="Music">🎵 Music</button>
          <button class="yt-nav-btn" data-feed="News">📰 News</button>
        </aside>
        <main class="yt-main" id="yt-main">
          <div class="yt-chips" id="yt-chips">
            ${["All", "Gaming", "Music", "Tech", "Coding", "Live", "News"]
              .map((c, i) => `<button class="yt-chip${i === 0 ? " active" : ""}" data-chip="${c}">${c}</button>`)
              .join("")}
          </div>
          <div class="yt-grid" id="yt-grid"></div>
          <div class="yt-watch hidden" id="yt-watch"></div>
          <div class="yt-shorts hidden" id="yt-shorts"></div>
          <div class="yt-channel hidden" id="yt-channel"></div>
        </main>
      </div>
    </div>
  `;

  const gridEl = win.bodyEl.querySelector("#yt-grid");
  const watchEl = win.bodyEl.querySelector("#yt-watch");
  const shortsEl = win.bodyEl.querySelector("#yt-shorts");
  const channelEl = win.bodyEl.querySelector("#yt-channel");
  const chipsEl = win.bodyEl.querySelector("#yt-chips");
  const sidebarEl = win.bodyEl.querySelector("#yt-sidebar");
  const searchInput = win.bodyEl.querySelector("#yt-search-input");
  const pillEl = win.bodyEl.querySelector("#yt-instance-pill");

  function fmtViews(v) {
    if (!v) return "0 views";
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M views`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K views`;
    return `${v} views`;
  }

  function fmtDur(sec) {
    if (!sec) return "";
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  async function apiGet(path) {
    const res = await fetch(`/api/invidious${path}`);
    const inst = res.headers.get("x-invidious-instance");
    if (inst) pillEl.textContent = new URL(inst).hostname;
    if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
    return res.json();
  }

  function hideSubViews() {
    watchEl.innerHTML = "";
    shortsEl.innerHTML = "";
    channelEl.innerHTML = "";
    activeVideoEl = null;
    watchEl.classList.add("hidden");
    shortsEl.classList.add("hidden");
    channelEl.classList.add("hidden");
  }

  function showGridMode() {
    hideSubViews();
    chipsEl.classList.remove("hidden");
    gridEl.classList.remove("hidden");
  }

  async function loadFeed(feed = "popular") {
    if (feed === "shorts") return openShortsFeed();
    showGridMode();
    gridEl.innerHTML = `<div class="yt-loading">Loading videos…</div>`;
    try {
      const endpoint =
        feed === "popular"
          ? "/api/v1/popular?region=US"
          : feed === "trending"
          ? "/api/v1/trending?region=US"
          : `/api/v1/trending?region=US&type=${encodeURIComponent(feed)}`;
      const videos = await apiGet(endpoint);
      renderGrid(Array.isArray(videos) ? videos : [], gridEl);
    } catch (err) {
      gridEl.innerHTML = `<div class="yt-loading">Error: ${err.message}</div>`;
    }
  }

  async function runSearch(q) {
    if (!q.trim()) return loadFeed("popular");
    recordYtInterest(q.trim());
    showGridMode();
    gridEl.innerHTML = `<div class="yt-loading">Searching "${q}"…</div>`;
    try {
      const results = await apiGet(`/api/v1/search?q=${encodeURIComponent(q)}&type=video`);
      renderGrid(Array.isArray(results) ? results : [], gridEl);
    } catch (err) {
      gridEl.innerHTML = `<div class="yt-loading">Search error: ${err.message}</div>`;
    }
  }

  function renderGrid(videos, targetEl) {
    targetEl.innerHTML = "";
    const items = videos.filter((v) => v.videoId).slice(0, 24);
    if (items.length === 0) {
      targetEl.innerHTML = `<div class="yt-loading">No videos found.</div>`;
      return;
    }
    for (const v of items) {
      const rawThumb = v.videoThumbnails?.[0]?.url || "";
      const thumb = rawThumb ? `/api/invidious/stream?url=${encodeURIComponent(rawThumb)}` : "";
      const card = document.createElement("div");
      card.className = "yt-card";
      card.innerHTML = `
        <div class="yt-thumb-wrap">
          <img class="yt-thumb" src="${thumb}" alt="" loading="lazy" />
          ${v.lengthSeconds ? `<span class="yt-dur">${fmtDur(v.lengthSeconds)}</span>` : ""}
        </div>
        <div class="yt-card-info">
          <button class="yt-avatar yt-chan-link" title="View Channel">${(v.author || "Y")[0].toUpperCase()}</button>
          <div class="yt-card-meta">
            <div class="yt-card-title">${v.title || "Untitled"}</div>
            <button class="yt-card-sub yt-chan-link">${v.author || "Unknown"}</button>
            <div class="yt-card-sub">${fmtViews(v.viewCount)} · ${v.publishedText || ""}</div>
          </div>
        </div>
      `;
      card.querySelector(".yt-thumb-wrap").addEventListener("click", () => openWatch(v.videoId));
      card.querySelector(".yt-card-title").addEventListener("click", () => openWatch(v.videoId));
      card.querySelectorAll(".yt-chan-link").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          openChannel(v.author, v.authorId);
        });
      });
      targetEl.appendChild(card);
    }
  }

  async function openShortsFeed() {
    hideSubViews();
    chipsEl.classList.add("hidden");
    gridEl.classList.add("hidden");
    shortsEl.classList.remove("hidden");
    shortsEl.innerHTML = `<div class="yt-loading">Loading Shorts…</div>`;

    try {
      const topics = getYtInterests().join(",");
      const list = await apiGet(`/api/v1/shorts?topics=${encodeURIComponent(topics)}`);
      let idx = 0;

      const playShort = async (i) => {
        idx = (i + list.length) % list.length;
        const item = list[idx];
        shortsEl.innerHTML = `<div class="yt-loading">Loading Short ${idx + 1}/${list.length}…</div>`;
        const data = await apiGet(`/api/v1/videos/${encodeURIComponent(item.videoId)}`);
        const s = data.formatStreams?.[0];
        const src = s ? `/api/invidious/stream?url=${encodeURIComponent(s.url)}` : "";
        shortsEl.innerHTML = `
          <div class="yt-short-stage">
            <div class="yt-short-phone">
              ${src ? `<video class="yt-short-vid" controls autoplay loop playsinline src="${src}"></video>` : `<div class="yt-loading">Stream unavailable</div>`}
              <div class="yt-short-meta">
                <strong>${data.title}</strong>
                <div>@${data.author}</div>
              </div>
            </div>
            <div class="yt-short-nav">
              <button class="rf-btn" id="yt-sh-prev">▲ Prev</button>
              <button class="rf-btn" id="yt-sh-next">▼ Next</button>
            </div>
          </div>
        `;
        activeVideoEl = shortsEl.querySelector(".yt-short-vid");
        shortsEl.querySelector("#yt-sh-prev").addEventListener("click", () => playShort(idx - 1));
        shortsEl.querySelector("#yt-sh-next").addEventListener("click", () => playShort(idx + 1));
      };

      if (list.length > 0) playShort(0);
      else shortsEl.innerHTML = `<div class="yt-loading">No Shorts found.</div>`;
    } catch (err) {
      shortsEl.innerHTML = `<div class="yt-loading">Shorts error: ${err.message}</div>`;
    }
  }

  async function openChannel(name, id = "") {
    hideSubViews();
    chipsEl.classList.add("hidden");
    gridEl.classList.add("hidden");
    channelEl.classList.remove("hidden");
    channelEl.innerHTML = `<div class="yt-loading">Loading channel ${name}…</div>`;

    try {
      const data = await apiGet(`/api/invidious/api/v1/channels?name=${encodeURIComponent(name)}&id=${encodeURIComponent(id)}`.replace("/api/invidious", ""));
      channelEl.innerHTML = `
        <div class="yt-chan-hdr">
          <div class="yt-avatar" style="width:64px;height:64px;font-size:26px">${(data.name || "C")[0].toUpperCase()}</div>
          <div style="flex:1">
            <h2 style="margin:0">${data.name}</h2>
            <div class="yt-card-sub">${data.subCount || "Creator Channel"}</div>
          </div>
          <button class="yt-sub-btn" id="yt-ch-sub">Subscribe</button>
          <button class="yt-pill-btn" id="yt-ch-back">← Home</button>
        </div>
        <div class="yt-grid" id="yt-chan-grid"></div>
      `;
      channelEl.querySelector("#yt-ch-back").addEventListener("click", () => loadFeed("popular"));
      channelEl.querySelector("#yt-ch-sub").addEventListener("click", (e) => {
        e.currentTarget.textContent = e.currentTarget.textContent === "Subscribe" ? "Subscribed ✓" : "Subscribe";
      });
      renderGrid(data.videos || [], channelEl.querySelector("#yt-chan-grid"));
    } catch (err) {
      channelEl.innerHTML = `<div class="yt-loading">Channel error: ${err.message}</div>`;
    }
  }

  async function openWatch(videoId) {
    hideSubViews();
    chipsEl.classList.add("hidden");
    gridEl.classList.add("hidden");
    watchEl.classList.remove("hidden");
    watchEl.innerHTML = `<div class="yt-loading">Loading video stream…</div>`;

    try {
      const data = await apiGet(`/api/v1/videos/${encodeURIComponent(videoId)}`);
      const streams = (data.formatStreams || []).filter((s) => s.url);
      const best = streams[0];
      const streamSrc = best ? `/api/invidious/stream?url=${encodeURIComponent(best.url)}` : "";

      win.setTitle(`${data.title || "Video"} — YouTube`);
      watchEl.innerHTML = `
        <div class="yt-watch-left">
          <div class="yt-player-box">
            ${
              streamSrc
                ? `<video class="yt-video" id="yt-main-video" controls autoplay playsinline src="${streamSrc}"></video>`
                : `<div class="yt-loading">No stream available for this video.</div>`
            }
          </div>
          <h1 class="yt-watch-title">${data.title || ""}</h1>
          <div class="yt-watch-bar">
            <div class="yt-channel-row">
              <button class="yt-avatar yt-open-ch">${(data.author || "Y")[0].toUpperCase()}</button>
              <div>
                <button class="yt-chan-link" style="background:none;border:none;color:#fff;font-weight:700;cursor:pointer;padding:0">${data.author || ""}</button>
                <div class="yt-card-sub">${data.subCountText || "Creator"}</div>
              </div>
              <button class="yt-sub-btn" id="yt-sub-btn">Subscribe</button>
            </div>
            <div class="yt-watch-actions" style="display:flex;gap:8px;align-items:center">
              ${
                streams.length > 0
                  ? `<select id="yt-quality" class="set-select">${streams
                      .map((s, i) => `<option value="${i}">${s.qualityLabel}${s.hasAudio ? "" : " (Video)"}</option>`)
                      .join("")}</select>`
                  : ""
              }
              <button class="yt-pill-btn" id="yt-pip-btn">PiP</button>
              <button class="yt-pill-btn" id="yt-back-btn">← Back</button>
            </div>
          </div>
          <div class="yt-desc">${(data.description || "").slice(0, 600).replace(/\n/g, "<br>")}</div>
        </div>
        <div class="yt-watch-right">
          <div class="yt-upnext-hdr">Up Next</div>
          <div id="yt-upnext-list"></div>
        </div>
      `;

      activeVideoEl = watchEl.querySelector("#yt-main-video");

      watchEl.querySelector("#yt-quality")?.addEventListener("change", (e) => {
        const chosen = streams[Number(e.target.value)];
        if (chosen && activeVideoEl) {
          const t = activeVideoEl.currentTime;
          activeVideoEl.src = `/api/invidious/stream?url=${encodeURIComponent(chosen.url)}`;
          activeVideoEl.currentTime = t;
          activeVideoEl.play().catch(() => {});
        }
      });

      watchEl.querySelector("#yt-pip-btn").addEventListener("click", () => {
        if (activeVideoEl && document.pictureInPictureEnabled && activeVideoEl.requestPictureInPicture) {
          activeVideoEl.requestPictureInPicture().catch(() => showOsMiniPip());
        } else {
          showOsMiniPip();
        }
      });

      watchEl.querySelectorAll(".yt-open-ch, .yt-chan-link").forEach((b) => {
        b.addEventListener("click", () => openChannel(data.author, data.authorId));
      });
      watchEl.querySelector("#yt-back-btn").addEventListener("click", () => {
        win.setTitle("YouTube");
        showGridMode();
      });
      watchEl.querySelector("#yt-sub-btn").addEventListener("click", (e) => {
        e.currentTarget.textContent = e.currentTarget.textContent === "Subscribe" ? "Subscribed ✓" : "Subscribe";
      });

      const upNext = watchEl.querySelector("#yt-upnext-list");
      for (const rec of (data.recommendedVideos || []).slice(0, 12)) {
        const rawRecThumb = rec.videoThumbnails?.[0]?.url || "";
        const recThumb = rawRecThumb ? `/api/invidious/stream?url=${encodeURIComponent(rawRecThumb)}` : "";
        const rBtn = document.createElement("button");
        rBtn.className = "yt-rec-card";
        rBtn.innerHTML = `
          <img src="${recThumb}" alt="" />
          <div>
            <div class="yt-rec-title">${rec.title || ""}</div>
            <div class="yt-card-sub">${rec.author || ""}</div>
            <div class="yt-card-sub">${fmtViews(rec.viewCount)}</div>
          </div>
        `;
        rBtn.addEventListener("click", () => openWatch(rec.videoId));
        upNext.appendChild(rBtn);
      }
    } catch (err) {
      watchEl.innerHTML = `<div class="yt-loading">Failed to load video: ${err.message}</div>`;
    }
  }

  win.bodyEl.querySelector("#yt-menu-btn").addEventListener("click", () => sidebarEl.classList.toggle("collapsed"));
  win.bodyEl.querySelector("#yt-home-btn").addEventListener("click", () => loadFeed("popular"));
  win.bodyEl.querySelector("#yt-search-btn").addEventListener("click", () => runSearch(searchInput.value));
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") runSearch(searchInput.value);
  });

  win.bodyEl.querySelectorAll(".yt-nav-btn").forEach((b) => {
    b.addEventListener("click", () => {
      win.bodyEl.querySelectorAll(".yt-nav-btn").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      loadFeed(b.dataset.feed);
    });
  });

  win.bodyEl.querySelectorAll(".yt-chip").forEach((c) => {
    c.addEventListener("click", () => {
      win.bodyEl.querySelectorAll(".yt-chip").forEach((x) => x.classList.remove("active"));
      c.classList.add("active");
      if (c.dataset.chip === "All") loadFeed("popular");
      else runSearch(c.dataset.chip);
    });
  });

  loadFeed("popular");
  return win;
}
