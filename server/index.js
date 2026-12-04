import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { attachWispRelay, handleWispHttpRelay, handleScramjetServerFallback } from "./wisp-handler.js";
import { handleInvidiousApi } from "./invidious-handler.js";
import { handleAuroraSearch, handleAuroraDownload } from "./aurora-handler.js";
import {
  handleMusicTrending,
  handleMusicSearch,
  handleMusicArtist,
  handleMusicStream,
  handleMusicLyrics,
} from "./music-handler.js";
import {
  handleArtCraftCatalog,
  handleArtCraftRelease,
  handleArtCraftDownload,
  handleArtCraftInstallWeb,
} from "./artscraft-handler.js";
import { handleLinuxAsset } from "./linux-handler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const NODE_MODULES = path.join(ROOT_DIR, "node_modules");

const PORT = Number(process.env.PORT) || 3000;
const app = express();

// Disable X-Powered-By header
app.disable("x-powered-by");

/**
 * Enforce strict Cross-Origin Isolation headers on every response so
 * SharedArrayBuffer and high-resolution performance timers are available
 * across the main thread, Web Workers, and Service Workers.
 */
app.use((req, res, next) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Origin-Agent-Cluster", "?1");
  next();
});

// Note: Express 5 handles standard MIME types; .wasm and .mjs are explicitly
// enforced in each static middleware's setHeaders hook below.

// Render health check endpoint
app.get("/healthz", (_req, res) => {
  res.status(200).json({
    ok: true,
    service: "webosforme",
    isolation: "COOP+COEP",
    wisp: "/wisp/",
    uptime: process.uptime(),
  });
});

// Same-origin HTTP/TLS relay for Scramjet ProxyTransport
app.post("/wisp/http", handleWispHttpRelay);
app.get("/scramjet/{*splat}", handleScramjetServerFallback);

// Invidious API & media stream relay for the 1:1 YouTube Player
app.get("/api/invidious/{*splat}", handleInvidiousApi);

// Anonymous Aurora Store (F-Droid + Google Play) API
app.get("/api/aurora/search", handleAuroraSearch);
app.get("/api/aurora/download", handleAuroraDownload);

// Free Unlimited Adless Music & Synced Lyrics API (Audius + iTunes + LRCLIB)
app.get("/api/music/trending", handleMusicTrending);
app.get("/api/music/search", handleMusicSearch);
app.get("/api/music/artist", handleMusicArtist);
app.get("/api/music/stream", handleMusicStream);
app.get("/api/music/lyrics", handleMusicLyrics);

// Real github.com/storytold ArtCraft Suite API
app.get("/api/artscraft/catalog", handleArtCraftCatalog);
app.get("/api/artscraft/release", handleArtCraftRelease);
app.get("/api/artscraft/download", handleArtCraftDownload);
app.get("/api/artscraft/install-web", handleArtCraftInstallWeb);

// Live GitHub Wasm App Search for App Store
app.get("/api/github-wasm/search", async (req, res) => {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const q = (u.searchParams.get("q") || "wasm").trim();
    const r = await fetch(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(q + " wasm")}&sort=stars&per_page=12`,
      { headers: { "user-agent": "WebOS-AppStore/1.0" } }
    );
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
    const json = await r.json();
    const apps = (json.items || []).map((x) => ({
      id: `ghwasm-${x.id}`,
      name: x.name,
      repo: x.full_name,
      subtitle: x.description || x.full_name,
      stars: x.stargazers_count || 0,
      url: x.homepage && /^https?:\/\//i.test(x.homepage) ? x.homepage : x.html_url,
      category: "GitHub Wasm",
      kind: "github-wasm",
      icon: "webapp",
      color: "#4f46e5",
    }));
    return res.status(200).json({ apps });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "GitHub Wasm search failed" });
  }
});

// Minimal v86 Linux VM BIOS & 7.7 MB Linux ISO cache
app.get("/api/linux/asset/:name", handleLinuxAsset);

// Built-in Native AI Chat endpoint for Assistant (Pollinations free text API)
app.post("/api/assistant/chat", async (req, res) => {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const messages = body.messages || [{ role: "user", content: body.prompt || "Hello" }];
    const r = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "openai", messages }),
    });
    if (!r.ok) throw new Error(`Upstream AI HTTP ${r.status}`);
    const data = await r.json();
    const reply = data.choices?.[0]?.message?.content || "No response.";
    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "AI chat error" });
  }
});

// Serve pre-bundled vendor libraries directly from node_modules (zero build chain)
const vendorMounts = [
  ["/vendor/scramjet", path.join(NODE_MODULES, "@mercuryworkshop/scramjet/dist")],
  ["/vendor/bare-mux", path.join(NODE_MODULES, "@mercuryworkshop/bare-mux/dist")],
  ["/vendor/wisp-js", path.join(NODE_MODULES, "@mercuryworkshop/wisp-js/dist")],
  ["/vendor/xterm", path.join(NODE_MODULES, "@xterm/xterm")],
  ["/vendor/xterm-fit", path.join(NODE_MODULES, "@xterm/addon-fit")],
  ["/vendor/fflate", path.join(NODE_MODULES, "fflate/esm")],
  ["/vendor/v86", path.join(NODE_MODULES, "v86/build")],
];

for (const [mountPath, fsPath] of vendorMounts) {
  app.use(
    mountPath,
    express.static(fsPath, {
      maxAge: "1d",
      setHeaders: (res, filePath) => {
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        if (filePath.endsWith(".wasm")) {
          res.setHeader("Content-Type", "application/wasm");
        }
      },
    })
  );
}

// Mirror /artcraft-web/:repo/app/snippets/* -> /artcraft-web/:repo/snippets/* for Rust/egui trunk bundles
app.get("/artcraft-web/:repo/app/snippets/{*splat}", (req, res, next) => {
  const repo = path.basename(req.params.repo || "");
  const rest = Array.isArray(req.params.splat) ? req.params.splat.join("/") : req.params.splat || "";
  const candidate = path.join(PUBLIC_DIR, "artcraft-web", repo, "snippets", rest);
  if (fs.existsSync(candidate)) {
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    return res.sendFile(candidate);
  }
  return next();
});

// Serve static WebOS frontend
app.use(
  express.static(PUBLIC_DIR, {
    maxAge: process.env.NODE_ENV === "production" ? "1h" : 0,
    setHeaders: (res, filePath) => {
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      if (filePath.endsWith("sw.js")) {
        // Service Worker must not be aggressively cached and needs root scope
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Service-Worker-Allowed", "/");
      }
      if (filePath.endsWith(".wasm")) {
        res.setHeader("Content-Type", "application/wasm");
      }
    },
  })
);

// SPA fallback to index.html for HTML navigations; proxy leaked subresources from /scramjet/ referers
app.get("/{*splat}", (req, res, next) => {
  const ref = req.headers.referer || "";
  if (ref.includes("/scramjet/") && !req.originalUrl.startsWith("/scramjet/")) {
    try {
      const refUrl = new URL(ref);
      const encoded = refUrl.pathname.slice("/scramjet/".length);
      const upstreamOrigin = new URL(decodeURIComponent(encoded)).origin;
      req.originalUrl = `/scramjet/${encodeURIComponent(upstreamOrigin + req.originalUrl)}`;
      return handleScramjetServerFallback(req, res);
    } catch {
      // fall through
    }
  }
  if (req.headers.accept?.includes("text/html")) {
    return res.sendFile(path.join(PUBLIC_DIR, "index.html"));
  }
  return res.status(404).end();
});

const server = http.createServer(app);
attachWispRelay(server);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[webosforme] Unified OS + Wisp server listening on http://0.0.0.0:${PORT}`);
  console.log(`[webosforme] COOP/COEP Cross-Origin Isolation enabled`);
  console.log(`[webosforme] Wisp WebSocket relay mounted at /wisp/`);
});
