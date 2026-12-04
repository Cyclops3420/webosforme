import { osPrompt, osAlert } from "../ui/modal.js";

/**
 * 1:1 Spotify App
 * - Real popular songs + full-length adless Innertube audio
 * - Blurred animating album cover behind 60 FPS syllable-synced lyrics
 * - Artists in Search + Artist Pages (music & albums)
 * - Custom User Playlists (create, add tracks, play)
 */

const LIKED_KEY = "webos_spotify_liked_v1";
const PLAYLISTS_KEY = "webos_spotify_playlists_v1";

function loadLiked() {
  try {
    return JSON.parse(localStorage.getItem(LIKED_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveLiked(list) {
  localStorage.setItem(LIKED_KEY, JSON.stringify(list));
}

function loadPlaylists() {
  try {
    return JSON.parse(localStorage.getItem(PLAYLISTS_KEY) || "[]");
  } catch {
    return [];
  }
}

function savePlaylists(list) {
  localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(list));
}

function parseLrc(lrcText) {
  if (!lrcText) return [];
  const lines = [];
  const regex = /\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)/;
  for (const raw of lrcText.split(/\r?\n/)) {
    const m = raw.match(regex);
    if (!m) continue;
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const ms = Number(m[3].padEnd(3, "0"));
    const time = min * 60 + sec + ms / 1000;
    const text = m[4].trim();
    if (text) lines.push({ time, text });
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

const GENRES = [
  { name: "Pop", color: "#db2777", q: "pop hits" },
  { name: "Hip-Hop", color: "#ea580c", q: "hip hop hits" },
  { name: "Rock", color: "#dc2626", q: "rock classics" },
  { name: "R&B", color: "#7c3aed", q: "r&b hits" },
  { name: "Electronic", color: "#0284c7", q: "electronic dance" },
  { name: "Chill", color: "#0d9488", q: "chill lofi" },
];

export function openSpotify({ windowManager, audioService }) {
  let activeView = "home"; // "home" | "search" | "liked" | "lyrics" | "artist" | "playlist"
  let activePlaylistId = null;
  let tracks = [];
  let searchArtists = [];
  let parsedLyrics = [];
  let plainLyrics = "";
  let lyricsLoaded = false;
  let lastLyricsTrackId = null;
  let lyricsRafId = null;
  let lastActiveLineIdx = -1;

  const win = windowManager.createWindow({
    appId: "wasm-spotify",
    title: "Spotify",
    width: 1080,
    height: 700,
  });

  win.bodyEl.innerHTML = `
    <div class="sp-root">
      <div class="sp-top">
        <aside class="sp-sidebar">
          <div class="sp-brand">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="#1db954"><circle cx="12" cy="12" r="10"/><path d="M7.5 10c3-.9 6.8-.7 9.5.8M8.3 13c2.5-.7 5.5-.5 7.8.6M9.1 15.8c2-.5 4.2-.3 6 .5" stroke="#000" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>
            <span>Spotify</span>
          </div>
          <button class="sp-nav active" data-view="home">🏠 Home</button>
          <button class="sp-nav" data-view="search">🔍 Search</button>
          <div class="sp-lib-hdr" style="display:flex;justify-content:space-between;align-items:center">
            <span>Your Library</span>
            <button class="rf-btn" id="sp-new-pl" title="Create Playlist" style="padding:1px 6px">+</button>
          </div>
          <button class="sp-nav" data-view="liked">💚 Liked Songs</button>
          <button class="sp-nav" data-view="lyrics">🎤 Lyrics</button>
          <div id="sp-pl-list" class="sp-pl-list"></div>
        </aside>
        <main class="sp-main" id="sp-main">
          <div class="sp-search-bar hidden" id="sp-search-bar">
            <input type="text" id="sp-search-input" class="sp-search-input" placeholder="What do you want to play?" />
            <button class="sp-green-btn" id="sp-search-btn">Search</button>
          </div>
          <div class="sp-view" id="sp-view"></div>
        </main>
      </div>
      <footer class="sp-player">
        <div class="sp-now-left">
          <img class="sp-now-art" id="sp-now-art" alt="" />
          <div>
            <div class="sp-now-title" id="sp-now-title">Select a track</div>
            <button class="sp-now-artist-btn" id="sp-now-artist">Adless Streaming</button>
          </div>
          <button class="sp-like-btn" id="sp-like-btn" title="Save to Liked Songs">♡</button>
          <button class="rf-btn" id="sp-add-pl-btn" title="Add to Playlist">+</button>
        </div>
        <div class="sp-now-center">
          <div class="sp-ctrl-row">
            <button class="sp-ctrl-btn" id="sp-prev">⏮</button>
            <button class="sp-play-circle" id="sp-play">▶</button>
            <button class="sp-ctrl-btn" id="sp-next">⏭</button>
          </div>
          <div class="sp-seek-row">
            <span id="sp-cur-time">0:00</span>
            <input type="range" id="sp-seek" min="0" max="100" value="0" />
            <span id="sp-tot-time">0:00</span>
          </div>
        </div>
        <div class="sp-now-right">
          <button class="rf-btn" id="sp-lyrics-toggle">🎤 Lyrics</button>
          <span>🔊</span>
          <input type="range" id="sp-vol" min="0" max="1" step="0.02" value="0.8" style="width:86px" />
        </div>
      </footer>
    </div>
  `;

  const viewEl = win.bodyEl.querySelector("#sp-view");
  const searchBar = win.bodyEl.querySelector("#sp-search-bar");
  const searchInput = win.bodyEl.querySelector("#sp-search-input");
  const plListEl = win.bodyEl.querySelector("#sp-pl-list");

  function fmt(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function renderSidebarPlaylists() {
    const pls = loadPlaylists();
    plListEl.innerHTML = "";
    for (const pl of pls) {
      const b = document.createElement("button");
      b.className = `sp-nav${activeView === "playlist" && activePlaylistId === pl.id ? " active" : ""}`;
      b.textContent = `🎵 ${pl.name} (${pl.tracks.length})`;
      b.addEventListener("click", () => {
        activePlaylistId = pl.id;
        switchView("playlist");
      });
      plListEl.appendChild(b);
    }
  }

  async function addTrackToPlaylistPrompt(track) {
    if (!track) return;
    let pls = loadPlaylists();
    if (pls.length === 0) {
      const name = await osPrompt({ title: "Create Playlist", message: "No playlists yet. Enter a name:", defaultValue: "My Favorites" });
      if (!name || !name.trim()) return;
      const pl = { id: `pl-${Date.now()}`, name: name.trim(), tracks: [track] };
      pls.push(pl);
      savePlaylists(pls);
      renderSidebarPlaylists();
      await osAlert({ title: "Added", message: `Added "${track.title}" to "${pl.name}".` });
      return;
    }
    const names = pls.map((p, i) => `${i + 1}. ${p.name}`).join("\n");
    const choice = await osPrompt({
      title: "Add to Playlist",
      message: `Enter playlist number or new name:\n${names}`,
      defaultValue: "1",
    });
    if (!choice) return;
    const idx = Number(choice.trim()) - 1;
    if (Number.isInteger(idx) && pls[idx]) {
      if (!pls[idx].tracks.some((x) => x.id === track.id)) pls[idx].tracks.push(track);
      savePlaylists(pls);
      renderSidebarPlaylists();
      await osAlert({ title: "Added", message: `Added "${track.title}" to "${pls[idx].name}".` });
    } else {
      const pl = { id: `pl-${Date.now()}`, name: choice.trim(), tracks: [track] };
      pls.push(pl);
      savePlaylists(pls);
      renderSidebarPlaylists();
    }
  }

  async function loadTrending() {
    viewEl.innerHTML = `<div class="yt-loading">Loading top hits…</div>`;
    try {
      const r = await fetch("/api/music/trending");
      const json = await r.json();
      tracks = json.tracks || [];
      renderHome();
    } catch (err) {
      viewEl.innerHTML = `<div class="yt-loading">Music API error: ${err.message}</div>`;
    }
  }

  async function runSearch(q) {
    if (!q.trim()) return renderSearchHome();
    viewEl.innerHTML = `<div class="yt-loading">Searching "${q}"…</div>`;
    const r = await fetch(`/api/music/search?q=${encodeURIComponent(q)}`);
    const json = await r.json();
    tracks = json.tracks || [];
    searchArtists = json.artists || [];
    renderSearchResults(`Results for "${q}"`);
  }

  function renderSearchResults(heading) {
    viewEl.innerHTML = "";
    if (searchArtists.length > 0) {
      const artSec = document.createElement("div");
      artSec.innerHTML = `<h2 class="sp-heading">Artists</h2><div class="sp-artist-row" id="sp-art-row"></div>`;
      const row = artSec.querySelector("#sp-art-row");
      for (const a of searchArtists) {
        const card = document.createElement("button");
        card.className = "sp-artist-pill";
        card.innerHTML = `<div class="sp-art-circle">${a.name[0]}</div><div><strong>${a.name}</strong><div class="sp-card-sub">${a.genre}</div></div>`;
        card.addEventListener("click", () => openArtistPage(a.id, a.name));
        row.appendChild(card);
      }
      viewEl.appendChild(artSec);
    }
    const trSec = document.createElement("div");
    trSec.innerHTML = `<h2 class="sp-heading" style="margin-top:16px">${heading}</h2><div class="sp-grid" id="sp-grid"></div>`;
    viewEl.appendChild(trSec);
    populateGrid(trSec.querySelector("#sp-grid"), tracks);
  }

  async function openArtistPage(id, name) {
    activeView = "artist";
    win.bodyEl.querySelectorAll(".sp-nav").forEach((b) => b.classList.remove("active"));
    searchBar.classList.add("hidden");
    viewEl.innerHTML = `<div class="yt-loading">Loading ${name}…</div>`;

    try {
      const r = await fetch(`/api/music/artist?id=${encodeURIComponent(id || "")}&name=${encodeURIComponent(name || "")}`);
      const data = await r.json();
      const artTracks = data.tracks || [];
      const albums = data.albums || [];

      viewEl.innerHTML = `
        <div class="sp-artist-hero">
          <div class="sp-art-circle" style="width:76px;height:76px;font-size:32px">${(data.artist.name || "A")[0]}</div>
          <div>
            <div class="set-muted">Verified Artist · ${data.artist.genre}</div>
            <h1 style="margin:4px 0 10px;font-size:32px">${data.artist.name}</h1>
            <button class="sp-green-btn" id="sp-art-play">▶ Play Top Songs</button>
          </div>
        </div>
        <h2 class="sp-heading" style="margin-top:18px">Popular Songs</h2>
        <div class="sp-grid" id="sp-art-tracks"></div>
        ${
          albums.length > 0
            ? `<h2 class="sp-heading" style="margin-top:22px">Albums</h2><div class="sp-grid" id="sp-art-albums"></div>`
            : ""
        }
      `;
      viewEl.querySelector("#sp-art-play").addEventListener("click", () => {
        if (artTracks[0]) audioService.playTrack(artTracks[0], artTracks);
      });
      populateGrid(viewEl.querySelector("#sp-art-tracks"), artTracks);

      const albGrid = viewEl.querySelector("#sp-art-albums");
      if (albGrid) {
        for (const al of albums) {
          const c = document.createElement("div");
          c.className = "sp-card";
          c.innerHTML = `
            <div class="sp-card-art-wrap"><img src="${al.artwork}" alt="" /></div>
            <div class="sp-card-title">${al.name}</div>
            <div class="sp-card-sub">${al.year || "Album"}</div>
          `;
          c.addEventListener("click", () => runSearch(`${data.artist.name} ${al.name}`));
          albGrid.appendChild(c);
        }
      }
    } catch (err) {
      viewEl.innerHTML = `<div class="yt-loading">Artist error: ${err.message}</div>`;
    }
  }

  function renderHome() {
    if (activeView !== "home") return;
    const picks = tracks.slice(0, 6);
    const rest = tracks.slice(6);
    viewEl.innerHTML = `
      <div class="sp-hero-grad">
        <h2 class="sp-heading" style="font-size:24px;margin-bottom:14px">Good evening</h2>
        <div class="sp-quick-grid" id="sp-quick-grid"></div>
      </div>
      <h2 class="sp-heading" style="margin-top:20px">Popular Hits</h2>
      <div class="sp-grid" id="sp-grid"></div>
    `;
    const qg = viewEl.querySelector("#sp-quick-grid");
    for (const t of picks) {
      const row = document.createElement("button");
      row.className = "sp-quick-card";
      row.innerHTML = `
        <img src="${t.artwork || ""}" alt="" />
        <span class="sp-quick-title">${t.title}</span>
        <span class="sp-quick-play">▶</span>
      `;
      row.addEventListener("click", () => audioService.playTrack(t, tracks));
      qg.appendChild(row);
    }
    populateGrid(viewEl.querySelector("#sp-grid"), rest.length ? rest : tracks);
  }

  function renderSearchHome() {
    viewEl.innerHTML = `
      <h2 class="sp-heading">Browse all</h2>
      <div class="sp-genre-grid">
        ${GENRES.map(
          (g) => `<button class="sp-genre-card" style="background:${g.color}" data-q="${g.q}">${g.name}</button>`
        ).join("")}
      </div>
    `;
    viewEl.querySelectorAll(".sp-genre-card").forEach((b) => {
      b.addEventListener("click", () => {
        searchInput.value = b.dataset.q;
        runSearch(b.dataset.q);
      });
    });
  }

  function populateGrid(grid, list) {
    if (!grid) return;
    grid.innerHTML = "";
    if (list.length === 0) {
      grid.innerHTML = `<div class="set-muted">No tracks found.</div>`;
      return;
    }
    for (const t of list) {
      const card = document.createElement("div");
      card.className = "sp-card";
      card.innerHTML = `
        <div class="sp-card-art-wrap">
          <img src="${t.artwork || ""}" alt="" />
          <button class="sp-card-play" title="Play">▶</button>
        </div>
        <div class="sp-card-title">${t.title}</div>
        <button class="sp-card-sub sp-artist-link">${t.artist}</button>
      `;
      card.querySelector(".sp-card-play").addEventListener("click", (e) => {
        e.stopPropagation();
        audioService.playTrack(t, list);
      });
      card.querySelector(".sp-artist-link").addEventListener("click", (e) => {
        e.stopPropagation();
        openArtistPage("", t.artist);
      });
      card.addEventListener("dblclick", () => audioService.playTrack(t, list));
      grid.appendChild(card);
    }
  }

  function renderTrackGrid(heading, customList = null) {
    if (activeView === "lyrics") return renderLyricsView();
    const list = customList || (activeView === "liked" ? loadLiked() : tracks);
    viewEl.innerHTML = `<h2 class="sp-heading">${heading}</h2><div class="sp-grid" id="sp-grid"></div>`;
    populateGrid(viewEl.querySelector("#sp-grid"), list);
  }

  async function loadLyricsForTrack(track) {
    if (!track || lastLyricsTrackId === track.id) return;
    lastLyricsTrackId = track.id;
    parsedLyrics = [];
    plainLyrics = "";
    lyricsLoaded = false;
    lastActiveLineIdx = -1;
    try {
      const r = await fetch(
        `/api/music/lyrics?track=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`
      );
      const json = await r.json();
      parsedLyrics = parseLrc(json.syncedLyrics);
      plainLyrics = json.plainLyrics || "";
    } catch {
      // ignore
    } finally {
      lyricsLoaded = true;
      if (activeView === "lyrics") renderLyricsView();
    }
  }

  function renderLyricsView() {
    const st = audioService.getState();
    if (!st.track) {
      viewEl.innerHTML = `<div class="yt-loading">Play any song to see real-time syllable-synced lyrics.</div>`;
      return;
    }

    const art = st.track.artwork || "";
    viewEl.innerHTML = `
      <div class="sp-lyrics-stage">
        ${art ? `<img class="sp-lyrics-bg" id="sp-lyrics-bg" src="${art}" alt="" />` : ""}
        <div class="sp-lyrics-scrim"></div>
        <div class="sp-lyrics-fg" id="sp-lyrics-fg"></div>
      </div>
    `;
    const fg = viewEl.querySelector("#sp-lyrics-fg");

    if (!lyricsLoaded) {
      fg.innerHTML = `<div class="yt-loading">Loading synced lyrics for "${st.track.title}"…</div>`;
      return;
    }
    if (parsedLyrics.length === 0 && !plainLyrics) {
      fg.innerHTML = `<div class="yt-loading">No synced lyrics found for "${st.track.title}".</div>`;
      return;
    }
    if (parsedLyrics.length === 0) {
      fg.innerHTML = `<div class="sp-lyrics-box"><pre class="sp-plain-lyrics">${plainLyrics}</pre></div>`;
      return;
    }

    fg.innerHTML = `<div class="sp-lyrics-box" id="sp-lyrics-box"></div>`;
    const box = fg.querySelector("#sp-lyrics-box");
    box.innerHTML = parsedLyrics
      .map((line, idx) => `<div class="sp-lyr-line" data-idx="${idx}" data-time="${line.time}">${line.text}</div>`)
      .join("");
    box.querySelectorAll(".sp-lyr-line").forEach((el) => {
      el.addEventListener("click", () => audioService.seek(Number(el.dataset.time)));
    });
    startLyricsRaf();
  }

  function startLyricsRaf() {
    if (lyricsRafId) cancelAnimationFrame(lyricsRafId);
    const tick = () => {
      if (activeView !== "lyrics") {
        lyricsRafId = null;
        return;
      }
      updateSyllableHighlight(audioService.getState());
      lyricsRafId = requestAnimationFrame(tick);
    };
    lyricsRafId = requestAnimationFrame(tick);
  }

  function updateSyllableHighlight(st) {
    const box = viewEl.querySelector("#sp-lyrics-box");
    if (!box || parsedLyrics.length === 0) return;

    const now = st.currentTime || 0;
    let activeIdx = 0;
    for (let i = 0; i < parsedLyrics.length; i++) {
      if (parsedLyrics[i].time <= now) activeIdx = i;
      else break;
    }

    const curLine = parsedLyrics[activeIdx];
    const nextTime = parsedLyrics[activeIdx + 1]?.time ?? curLine.time + 4;
    const pct = Math.max(0, Math.min(100, ((now - curLine.time) / Math.max(0.4, nextTime - curLine.time)) * 100));

    const nodes = box.children;
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      el.classList.toggle("past", i < activeIdx);
      el.classList.toggle("active", i === activeIdx);
      if (i === activeIdx) el.style.setProperty("--syl-pct", `${pct.toFixed(1)}%`);
      else el.style.removeProperty("--syl-pct");
    }

    if (activeIdx !== lastActiveLineIdx) {
      lastActiveLineIdx = activeIdx;
      nodes[activeIdx]?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  function switchView(v) {
    activeView = v;
    win.bodyEl.querySelectorAll(".sp-nav").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    renderSidebarPlaylists();
    searchBar.classList.toggle("hidden", v !== "search");
    if (v === "home") renderHome();
    else if (v === "search") renderSearchHome();
    else if (v === "liked") renderTrackGrid("Liked Songs");
    else if (v === "lyrics") renderLyricsView();
    else if (v === "playlist") {
      const pl = loadPlaylists().find((p) => p.id === activePlaylistId);
      renderTrackGrid(pl ? pl.name : "Playlist", pl ? pl.tracks : []);
    }
  }

  win.bodyEl.querySelectorAll(".sp-nav").forEach((b) => {
    b.addEventListener("click", () => switchView(b.dataset.view));
  });
  win.bodyEl.querySelector("#sp-new-pl").addEventListener("click", async () => {
    const name = await osPrompt({ title: "Create Playlist", message: "Playlist name:", defaultValue: "New Playlist" });
    if (!name || !name.trim()) return;
    const pls = loadPlaylists();
    const pl = { id: `pl-${Date.now()}`, name: name.trim(), tracks: [] };
    pls.push(pl);
    savePlaylists(pls);
    activePlaylistId = pl.id;
    switchView("playlist");
  });
  win.bodyEl.querySelector("#sp-add-pl-btn").addEventListener("click", () => addTrackToPlaylistPrompt(audioService.currentTrack));
  win.bodyEl.querySelector("#sp-now-artist").addEventListener("click", () => {
    if (audioService.currentTrack) openArtistPage("", audioService.currentTrack.artist);
  });

  win.bodyEl.querySelector("#sp-search-btn").addEventListener("click", () => runSearch(searchInput.value));
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") runSearch(searchInput.value);
  });

  win.bodyEl.querySelector("#sp-play").addEventListener("click", () => audioService.togglePlay());
  win.bodyEl.querySelector("#sp-prev").addEventListener("click", () => audioService.prev());
  win.bodyEl.querySelector("#sp-next").addEventListener("click", () => audioService.next());
  win.bodyEl.querySelector("#sp-lyrics-toggle").addEventListener("click", () => switchView("lyrics"));
  win.bodyEl.querySelector("#sp-seek").addEventListener("input", (e) => {
    const st = audioService.getState();
    audioService.seek((Number(e.target.value) / 100) * (st.duration || 0));
  });
  win.bodyEl.querySelector("#sp-vol").addEventListener("input", (e) => audioService.setVolume(Number(e.target.value)));

  win.bodyEl.querySelector("#sp-like-btn").addEventListener("click", () => {
    const t = audioService.currentTrack;
    if (!t) return;
    let liked = loadLiked();
    if (liked.some((x) => x.id === t.id)) liked = liked.filter((x) => x.id !== t.id);
    else liked.unshift(t);
    saveLiked(liked);
    if (activeView === "liked") renderTrackGrid("Liked Songs");
  });

  const unsub = audioService.onChange((st) => {
    if (st.track) {
      win.bodyEl.querySelector("#sp-now-title").textContent = st.track.title;
      win.bodyEl.querySelector("#sp-now-artist").textContent = st.track.artist;
      if (st.track.artwork) win.bodyEl.querySelector("#sp-now-art").src = st.track.artwork;
      if (lastLyricsTrackId !== st.track.id) {
        loadLyricsForTrack(st.track);
        if (activeView === "lyrics") renderLyricsView();
      }
    }
    win.bodyEl.querySelector("#sp-play").textContent = st.playing ? "⏸" : "▶";
    win.bodyEl.querySelector("#sp-cur-time").textContent = fmt(st.currentTime);
    win.bodyEl.querySelector("#sp-tot-time").textContent = fmt(st.duration);
    if (st.duration > 0) {
      win.bodyEl.querySelector("#sp-seek").value = String(Math.round((st.currentTime / st.duration) * 100));
    }
  });

  win.onClose = () => {
    if (lyricsRafId) cancelAnimationFrame(lyricsRafId);
    unsub();
  };
  renderSidebarPlaylists();
  loadTrending();
  return win;
}
