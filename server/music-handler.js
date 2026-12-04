import { getInnertube } from "./innertube-client.js";

/**
 * Real Popular Music & Synced Lyrics Relay (`/api/music/*`)
 * - Catalog & Metadata: Apple iTunes Search (clean titles, artists, 600x600 art)
 * - Full-Length Adless Audio: Innertube IOS/ANDROID audio-only streams (3-5 min full songs!)
 * - Synced Lyrics: LRCLIB API (exact + fuzzy match)
 */

function mapItunesItem(item) {
  const art = (item.artworkUrl100 || "").replace("100x100bb", "600x600bb").replace("100x100", "600x600");
  const title = item.trackName || item.name || "Unknown Track";
  const artist = item.artistName || "Unknown Artist";
  const fallback = item.previewUrl || "";
  return {
    id: `tr-${item.trackId || item.id || `${artist}-${title}`}`,
    title,
    artist,
    album: item.collectionName || "Single",
    duration: Math.round((item.trackTimeMillis || 200000) / 1000),
    artwork: art ? `/api/music/stream?url=${encodeURIComponent(art)}` : "",
    streamUrl: `/api/music/stream?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}&fallback=${encodeURIComponent(fallback)}`,
    source: "innertube-music",
  };
}

export async function handleMusicTrending(_req, res) {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const r = await fetch(
      "https://itunes.apple.com/search?term=top+hits+2025&media=music&entity=song&limit=24"
    );
    if (r.ok) {
      const json = await r.json();
      const tracks = (json.results || []).filter((x) => x.trackName).map(mapItunesItem);
      if (tracks.length > 0) return res.status(200).json({ tracks });
    }
  } catch {
    // ignore
  }
  return res.status(200).json({ tracks: [] });
}

export async function handleMusicSearch(req, res) {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const u = new URL(req.originalUrl, "http://localhost");
  const q = (u.searchParams.get("q") || "").trim();
  if (!q) return handleMusicTrending(req, res);

  try {
    const [songResp, artistResp] = await Promise.all([
      fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=24`),
      fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=musicArtist&limit=6`),
    ]);
    const songs = songResp.ok ? ((await songResp.json()).results || []).filter((x) => x.trackName).map(mapItunesItem) : [];
    const artists = artistResp.ok
      ? ((await artistResp.json()).results || []).map((a) => ({
          id: a.artistId,
          name: a.artistName,
          genre: a.primaryGenreName || "Artist",
        }))
      : [];
    return res.status(200).json({ tracks: songs, artists });
  } catch {
    // ignore
  }
  return res.status(200).json({ tracks: [], artists: [] });
}

export async function handleMusicArtist(req, res) {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const id = (u.searchParams.get("id") || "").trim();
    const name = (u.searchParams.get("name") || "").trim();

    let results = [];
    if (id) {
      const r = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=album,song&limit=30`);
      if (r.ok) results = (await r.json()).results || [];
    } else if (name) {
      const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(name)}&media=music&entity=song&limit=24`);
      if (r.ok) results = (await r.json()).results || [];
    }

    const artistObj = results.find((x) => x.wrapperType === "artist") || { artistName: name || "Artist", primaryGenreName: "Music" };
    const albums = results
      .filter((x) => x.wrapperType === "collection")
      .map((c) => ({
        id: c.collectionId,
        name: c.collectionName,
        year: c.releaseDate ? c.releaseDate.slice(0, 4) : "",
        artwork: c.artworkUrl100 ? `/api/music/stream?url=${encodeURIComponent(c.artworkUrl100.replace("100x100bb", "400x400bb"))}` : "",
      }));
    const tracks = results.filter((x) => x.trackName).map(mapItunesItem);

    return res.status(200).json({
      artist: { id: artistObj.artistId || id, name: artistObj.artistName || name, genre: artistObj.primaryGenreName || "Music" },
      albums,
      tracks,
    });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "Artist lookup failed" });
  }
}

const streamUrlCache = new Map();

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

async function resolveFromSaavn(title, artist) {
  try {
    const q = `${title} ${artist}`.trim();
    const r = await fetch(`https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=6`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!r.ok) return null;
    const j = await r.json();
    const results = j?.data?.results || [];
    const wantKaraoke = /karaoke|instrumental/i.test(title);
    const match =
      results.find((s) => {
        const sName = (s.name || "").toLowerCase();
        if (!wantKaraoke && /karaoke|instrumental|ringtone/i.test(sName)) return false;
        return Number(s.duration) > 45 && Array.isArray(s.downloadUrl) && s.downloadUrl.length > 0;
      }) || results.find((s) => Number(s.duration) > 45 && s.downloadUrl?.length);
    if (!match) return null;
    const best = match.downloadUrl[match.downloadUrl.length - 1]?.url;
    return best || null;
  } catch {
    return null;
  }
}

async function resolveFromInnertube(title, artist) {
  try {
    const yt = await getInnertube();
    const sr = await yt.search(`${title} ${artist} official audio`, { type: "video" });
    const first = (sr.videos || []).find((v) => v.id);
    if (!first?.id) return null;
    for (const client of ["ANDROID", "IOS"]) {
      try {
        const info = await yt.getBasicInfo(first.id, { client });
        const audioFmt =
          info.streaming_data?.adaptive_formats?.find(
            (f) => f.mime_type?.startsWith("audio/mp4") && (f.url || f.signature_cipher)
          ) ||
          info.streaming_data?.adaptive_formats?.find(
            (f) => f.mime_type?.startsWith("audio/") && (f.url || f.signature_cipher)
          ) ||
          info.streaming_data?.formats?.[0];
        const resolved = audioFmt?.url || audioFmt?.decipher?.(yt.session.player);
        if (resolved) return resolved;
      } catch {
        // try next client
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function resolveFullAudioUrl(title, artist) {
  const cacheKey = `${artist}::${title}`.toLowerCase();
  const cached = streamUrlCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.url;

  // Try fast Saavn full-track audio first (~500ms); fall back to Innertube (<2.5s)
  const saavnUrl = await withTimeout(resolveFromSaavn(title, artist), 3000);
  const resolved = saavnUrl || (await withTimeout(resolveFromInnertube(title, artist), 2500));
  if (resolved) {
    streamUrlCache.set(cacheKey, { url: resolved, expires: Date.now() + 25 * 60 * 1000 });
    return resolved;
  }
  return null;
}

export async function handleMusicStream(req, res) {
  const ac = new AbortController();
  req.on("close", () => ac.abort());
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const directUrl = u.searchParams.get("url");
    const title = u.searchParams.get("title");
    const artist = u.searchParams.get("artist");
    const fallback = u.searchParams.get("fallback");

    let target = directUrl;
    if (!target && title) {
      target = (await resolveFullAudioUrl(title, artist || "")) || fallback;
    }

    if (!target || !/^https?:\/\//i.test(target)) {
      return res.status(400).send("Invalid audio/media stream");
    }

    const headers = {
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    };
    if (req.headers.range) headers.range = req.headers.range;

    let upstream = null;
    try {
      const sig = AbortSignal.any([ac.signal, AbortSignal.timeout(5000)]);
      upstream = await fetch(target, { headers, redirect: "follow", signal: sig });
    } catch {
      upstream = null;
    }
    if ((!upstream || !upstream.ok) && fallback && target !== fallback && !ac.signal.aborted) {
      const sig2 = AbortSignal.any([ac.signal, AbortSignal.timeout(8000)]);
      upstream = await fetch(fallback, { headers, redirect: "follow", signal: sig2 });
    }
    if (!upstream) {
      return res.status(502).send("Upstream audio unavailable");
    }
    res.status(upstream.status);
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    if (req.method === "HEAD") {
      return res.end();
    }
    if (upstream.body) {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done || ac.signal.aborted) break;
        if (value) res.write(Buffer.from(value));
      }
    }
    return res.end();
  } catch (err) {
    if (ac.signal.aborted) return res.end();
    return res.status(502).send(err?.message || "Audio stream error");
  }
}

export async function handleMusicLyrics(req, res) {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const track = (u.searchParams.get("track") || "").trim();
    const artist = (u.searchParams.get("artist") || "").trim();

    const exact = await fetch(
      `https://lrclib.net/api/get?track_name=${encodeURIComponent(track)}&artist_name=${encodeURIComponent(artist)}`,
      { headers: { "user-agent": "WebOS-Spotify/1.0" } }
    );
    if (exact.ok) {
      const item = await exact.json();
      if (item?.syncedLyrics || item?.plainLyrics) {
        return res.status(200).json({
          found: true,
          syncedLyrics: item.syncedLyrics || "",
          plainLyrics: item.plainLyrics || "",
        });
      }
    }

    const sr = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${track} ${artist}`)}`,
      { headers: { "user-agent": "WebOS-Spotify/1.0" } }
    );
    if (sr.ok) {
      const list = await sr.json();
      const best = Array.isArray(list) ? list.find((x) => x.syncedLyrics) || list[0] : null;
      if (best) {
        return res.status(200).json({
          found: true,
          syncedLyrics: best.syncedLyrics || "",
          plainLyrics: best.plainLyrics || "",
        });
      }
    }
    return res.status(200).json({ found: false, syncedLyrics: "", plainLyrics: "" });
  } catch (err) {
    return res.status(200).json({ found: false, error: err?.message });
  }
}
