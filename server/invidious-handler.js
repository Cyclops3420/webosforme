import { getInnertube } from "./innertube-client.js";

/**
 * YouTube / Invidious API & Media Stream Relay (`/api/invidious/*`)
 * Uses Innertube (youtubei.js) for reliable search, trending, and full-length
 * video+audio playback without relying on rate-limited public Invidious instances.
 */

function mapYtVideo(v) {
  return {
    videoId: v.id || "",
    title: v.title?.text || v.title?.toString?.() || "Untitled",
    author: v.author?.name || "Unknown",
    authorId: v.author?.id || "",
    viewCount: Number(String(v.view_count?.text || "0").replace(/[^0-9]/g, "")) || 0,
    lengthSeconds: v.duration?.seconds || 0,
    publishedText: v.published?.text || "",
    videoThumbnails: (v.thumbnails || []).map((t) => ({ url: t.url })),
  };
}

export async function handleInvidiousApi(req, res) {
  try {
    const subPath = req.originalUrl.replace(/^\/api\/invidious/, "");
    if (subPath.startsWith("/stream?")) {
      return handleInvidiousStream(req, res);
    }

    const yt = await getInnertube();
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Invidious-Instance", "https://innertube.local");

    if (subPath.startsWith("/api/v1/popular") || subPath.startsWith("/api/v1/trending")) {
      const u = new URL(subPath, "http://localhost");
      const type = u.searchParams.get("type");
      const feed = await yt.search(type ? `trending ${type} 2026` : "popular trending videos", { type: "video" });
      const videos = (feed.videos || []).filter((v) => v.id).map(mapYtVideo);
      return res.status(200).json(videos);
    }

    if (subPath.startsWith("/api/v1/search")) {
      const u = new URL(subPath, "http://localhost");
      const q = u.searchParams.get("q") || "";
      const sr = await yt.search(q, { type: "video" });
      const videos = (sr.videos || []).filter((v) => v.id).map(mapYtVideo);
      return res.status(200).json(videos);
    }

    if (subPath.startsWith("/api/v1/shorts")) {
      const u = new URL(subPath, "http://localhost");
      const userTopics = (u.searchParams.get("topics") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const discoveryPool = ["comedy", "science", "tech", "gaming", "music", "cooking", "sports", "space", "animals", "art"];
      const combined = [...userTopics, ...discoveryPool.sort(() => Math.random() - 0.5).slice(0, 3)];
      const chosen = combined.sort(() => Math.random() - 0.5).slice(0, 3);

      const searches = await Promise.all(
        chosen.map((topic) => yt.search(`${topic} #shorts`, { type: "video" }).catch(() => ({ videos: [] })))
      );
      const seen = new Set();
      const pool = [];
      for (const sr of searches) {
        for (const v of sr.videos || []) {
          if (!v.id || seen.has(v.id)) continue;
          const dur = v.duration?.seconds || 0;
          if (dur === 0 || dur <= 90) {
            seen.add(v.id);
            pool.push(mapYtVideo(v));
          }
        }
      }
      // Fisher-Yates shuffle
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      return res.status(200).json(pool.slice(0, 24));
    }

    if (subPath.startsWith("/api/v1/channels")) {
      const u = new URL(subPath, "http://localhost");
      const name = u.searchParams.get("name") || "Creator";
      const chId = u.searchParams.get("id") || "";
      let videos = [];
      let subCount = "";
      let banner = "";
      if (chId) {
        try {
          const ch = await yt.getChannel(chId);
          subCount = ch.metadata?.subscriber_count || "";
          banner = ch.header?.banner?.[0]?.url || "";
          const vidsTab = await ch.getVideos();
          videos = (vidsTab.videos || []).filter((v) => v.id).map(mapYtVideo);
        } catch {
          // fallback to search below
        }
      }
      if (videos.length === 0) {
        const sr = await yt.search(name, { type: "video" });
        videos = (sr.videos || []).filter((v) => v.id).map(mapYtVideo);
      }
      return res.status(200).json({ name, id: chId, subCount, banner, videos });
    }

    if (subPath.startsWith("/api/v1/videos/")) {
      const vid = subPath.slice("/api/v1/videos/".length).split("?")[0];
      let formatStreams = [];
      let info = null;
      for (const client of ["ANDROID", "IOS", "TV", "WEB"]) {
        try {
          info = await yt.getBasicInfo(vid, { client });
          const fmts = [...(info.streaming_data?.formats || []), ...(info.streaming_data?.adaptive_formats || [])];
          const extracted = fmts
            .filter((f) => f.has_video !== false && (f.url || f.signature_cipher))
            .map((f) => ({
              url: f.url || f.decipher?.(yt.session.player),
              qualityLabel: f.quality_label || f.quality || "360p",
              hasAudio: Boolean(f.has_audio),
            }))
            .filter((f) => f.url);
          if (extracted.length > 0) {
            formatStreams = extracted;
            break;
          }
        } catch {
          // try next client
        }
      }
      formatStreams.sort((a, b) => Number(b.hasAudio) - Number(a.hasAudio));

      let recommendedVideos = [];
      try {
        const rel = await yt.search(info?.basic_info?.title || "trending", { type: "video" });
        recommendedVideos = (rel.videos || []).filter((v) => v.id && v.id !== vid).slice(0, 12).map(mapYtVideo);
      } catch {
        // ignore
      }

      return res.status(200).json({
        videoId: vid,
        title: info?.basic_info?.title || "",
        author: info?.basic_info?.author || "",
        authorId: info?.basic_info?.channel_id || "",
        subCountText: "",
        likeCount: info?.basic_info?.like_count || 0,
        description: info?.basic_info?.short_description || "",
        formatStreams,
        recommendedVideos,
      });
    }

    return res.status(404).json({ error: "Unknown YouTube API route" });
  } catch (err) {
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    return res.status(502).json({ error: err?.message || "YouTube relay failed" });
  }
}

async function handleInvidiousStream(req, res) {
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const target = u.searchParams.get("url");
    if (!target || !/^https?:\/\//i.test(target)) {
      return res.status(400).send("Invalid stream url");
    }

    const headers = {
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    };
    if (req.headers.range) headers.range = req.headers.range;

    const upstream = await fetch(target, { headers, redirect: "follow" });
    res.status(upstream.status);
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    if (upstream.body) {
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(Buffer.from(value));
      }
    }
    return res.end();
  } catch (err) {
    return res.status(502).send(err?.message || "Stream error");
  }
}
