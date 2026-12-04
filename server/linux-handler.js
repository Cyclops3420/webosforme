import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CACHE_DIR = path.resolve(__dirname, "../public/linux-cache");

const ALLOWED_ASSETS = {
  "seabios.bin": "https://copy.sh/v86/bios/seabios.bin",
  "vgabios.bin": "https://copy.sh/v86/bios/vgabios.bin",
  "linux4.iso": "https://copy.sh/v86/images/linux4.iso",
};

/**
 * Serves and caches v86 BIOS & minimal 7.7 MB Linux ISO with CORP: same-origin.
 */
export async function handleLinuxAsset(req, res) {
  const name = path.basename(req.params.name || "");
  const upstreamUrl = ALLOWED_ASSETS[name];
  if (!upstreamUrl) {
    return res.status(404).json({ error: "Unknown Linux asset" });
  }

  const localPath = path.join(CACHE_DIR, name);
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Content-Type", "application/octet-stream");

  if (fs.existsSync(localPath)) {
    return res.sendFile(localPath);
  }

  try {
    const upstream = await fetch(upstreamUrl);
    if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
    const buf = Buffer.from(await upstream.arrayBuffer());
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(localPath, buf);
    return res.send(buf);
  } catch (err) {
    return res.status(502).json({ error: err?.message || "Failed to fetch Linux asset" });
  }
}
