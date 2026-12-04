import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ARTCRAFT_WEB_DIR = path.resolve(__dirname, "../public/artcraft-web");

/**
 * Real `github.com/storytold` ArtCraft Suite Integration (`/api/artscraft/*`)
 * - Lists storytold's pure-Rust Craft repositories & release assets (.deb, .AppImage, -web.zip)
 * - Extracts official Rust/Wasm web builds (artcraft-launcher-web) to /artcraft-web/
 * - Supports optional Wisp-relay routing when direct GitHub access is blocked
 */

const STORYTOLD_CRAFT_APPS = [
  { repo: "craft-launcher", name: "ArtCraft Launcher (Wasm)", desc: "Official ArtCraft App Launcher compiled from Rust to WebAssembly (storytold/craft-launcher)", color: "#4f46e5" },
  { repo: "photocraft", name: "PhotoCraft", desc: "Open-source photo editor written from scratch in pure Rust", color: "#2563eb" },
  { repo: "vectorcraft", name: "VectorCraft", desc: "Open-source vector art tool written from scratch in pure Rust", color: "#7c3aed" },
  { repo: "anicraft", name: "AniCraft", desc: "Open-source 2D animation editor written from scratch in pure Rust", color: "#ec4899" },
  { repo: "cadcraft", name: "CADCraft", desc: "Clean-room CAD drafting application in pure Rust", color: "#0284c7" },
  { repo: "deckcraft", name: "DeckCraft", desc: "Clean-room presentations and slide shows in pure Rust", color: "#f59e0b" },
  { repo: "designcraft", name: "DesignCraft", desc: "Page and layout design editor written from scratch in pure Rust", color: "#8b5cf6" },
  { repo: "effectcraft", name: "EffectCraft", desc: "Motion graphics and compositing tool in pure Rust", color: "#ef4444" },
  { repo: "figcraft", name: "FigCraft", desc: "Interface design and prototyping in pure Rust", color: "#a855f7" },
  { repo: "filmcraft", name: "FilmCraft", desc: "Nonlinear video editor written from scratch in pure Rust", color: "#ea580c" },
  { repo: "gridcraft", name: "GridCraft", desc: "Clean-room spreadsheet in pure Rust", color: "#10b981" },
  { repo: "lightcraft", name: "LightCraft", desc: "Non-destructive photo editor in pure Rust", color: "#06b6d4" },
  { repo: "loopcraft", name: "LoopCraft", desc: "Music production studio and beat maker in pure Rust", color: "#14b8a6" },
  { repo: "materialcraft", name: "MaterialCraft", desc: "Node-based material designer in pure Rust", color: "#6366f1" },
  { repo: "pdfcraft", name: "PdfCraft", desc: "PDF reader and editor in pure Rust", color: "#dc2626" },
  { repo: "soundcraft", name: "SoundCraft", desc: "Clean-room digital audio workstation (DAW) in pure Rust", color: "#059669" },
  { repo: "texturecraft", name: "TextureCraft", desc: "3D texture painting workflow in pure Rust", color: "#d946ef" },
  { repo: "wordcraft", name: "WordCraft", desc: "Clean-room word processor in pure Rust", color: "#3b82f6" },
];

export async function handleArtCraftCatalog(_req, res) {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  return res.status(200).json({
    org: "https://github.com/storytold",
    apps: STORYTOLD_CRAFT_APPS,
  });
}

export async function handleArtCraftRelease(req, res) {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const repo = (u.searchParams.get("repo") || "photocraft").replace(/[^a-zA-Z0-9._-]/g, "");
    const r = await fetch(`https://api.github.com/repos/storytold/${repo}/releases?per_page=8`, {
      headers: { "user-agent": "WebOS-ArtCraft/1.0" },
    });
    if (!r.ok) {
      return res.status(200).json({ repo, tag: null, assets: [], repoUrl: `https://github.com/storytold/${repo}` });
    }
    const list = await r.json();
    const releases = Array.isArray(list) ? list : [];
    const assets = [];
    let bestTag = releases[0]?.tag_name || null;

    // Prefer official -web-*.zip Wasm build across recent releases
    for (const rel of releases) {
      const webAsset = (rel.assets || []).find((a) => a.name.includes("-web-") && a.name.endsWith(".zip"));
      if (webAsset) {
        bestTag = rel.tag_name;
        assets.push({ name: webAsset.name, size: webAsset.size, url: webAsset.browser_download_url, isWebWasm: true });
        break;
      }
    }

    // Also include Linux .deb / .AppImage from latest release
    for (const a of releases[0]?.assets || []) {
      if (/\.(deb|AppImage)$/i.test(a.name) && !a.name.endsWith(".zsync")) {
        assets.push({ name: a.name, size: a.size, url: a.browser_download_url, isWebWasm: false });
      }
    }

    return res.status(200).json({
      repo,
      tag: bestTag,
      assets,
      repoUrl: `https://github.com/storytold/${repo}`,
    });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "GitHub release lookup failed" });
  }
}

export async function handleArtCraftDownload(req, res) {
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const url = u.searchParams.get("url");
    if (!url || !/^https:\/\/(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)\//i.test(url)) {
      return res.status(400).json({ error: "Invalid GitHub release asset URL" });
    }
    const upstream = await fetch(url, {
      headers: { "user-agent": "WebOS-ArtCraft/1.0" },
      redirect: "follow",
    });
    res.status(upstream.status);
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/octet-stream");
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
    return res.status(502).json({ error: err?.message || "Asset download failed" });
  }
}

export async function handleArtCraftInstallWeb(req, res) {
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const repo = (u.searchParams.get("repo") || "craft-launcher").replace(/[^a-zA-Z0-9._-]/g, "");
    const zipUrl =
      u.searchParams.get("url") ||
      "https://github.com/storytold/craft-launcher/releases/download/v0.20.6/artcraft-launcher-web-0.20.6.zip";

    const upstream = await fetch(zipUrl, {
      headers: { "user-agent": "WebOS-ArtCraft/1.0" },
      redirect: "follow",
    });
    if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
    const buf = new Uint8Array(await upstream.arrayBuffer());
    const entries = unzipSync(buf);

    const targetDir = path.join(ARTCRAFT_WEB_DIR, repo);
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.mkdirSync(targetDir, { recursive: true });

    for (const [rawName, data] of Object.entries(entries)) {
      if (rawName.endsWith("/")) continue;
      const parts = rawName.split("/");
      const rel = parts.length > 1 ? parts.slice(1).join("/") : rawName;
      if (!rel || rel.includes("..")) continue;
      const outPath = path.join(targetDir, rel);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, data);
    }

    // Mirror root snippets/ into app/snippets/ if app/ exists (fixes photocraft-web-0.23.1 relative import)
    const rootSnippets = path.join(targetDir, "snippets");
    const appDir = path.join(targetDir, "app");
    if (fs.existsSync(rootSnippets) && fs.existsSync(appDir)) {
      fs.cpSync(rootSnippets, path.join(appDir, "snippets"), { recursive: true });
    }

    return res.status(200).json({ ok: true, entryUrl: `/artcraft-web/${repo}/index.html` });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "Failed to install ArtCraft Web Wasm bundle" });
  }
}
