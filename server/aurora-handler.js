/**
 * Anonymous Aurora Store / Google Play + F-Droid Search & APK Relay
 */

const PLAY_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";

function decodeHtml(s = "") {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function parseGooglePlaySearchHtml(html, seen, results, limit = 24) {
  const linkRe = /href="\/store\/apps\/details\?id=([a-zA-Z0-9_.]+)"([^>]*)>/g;
  let m;
  while ((m = linkRe.exec(html)) !== null && results.length < limit) {
    const pkg = m[1];
    if (seen.has(pkg)) continue;

    const tagAttrs = m[2] || "";
    const chunk = html.slice(m.index, m.index + 2000);
    const aria = tagAttrs.match(/aria-label="([^"]+)"/)?.[1];
    const titleDiv = chunk.match(/<div class="vWM94c">([^<]+)<\/div>/)?.[1];
    const titleSpan = chunk.match(/<span class="DdYX5">([^<]+)<\/span>/)?.[1];
    const rawName = aria || titleDiv || titleSpan;
    if (!rawName) continue;

    const dev =
      chunk.match(/<div class="LbQbAe">([^<]+)<\/div>/)?.[1] ||
      chunk.match(/<span class="wMUdtb">([^<]+)<\/span>/)?.[1] ||
      "Google Play (Aurora Anonymous)";

    const summary =
      chunk.match(/<div class="omXQ6c">([^<]+)<\/div>/)?.[1] ||
      `Google Play app (${pkg}) via Aurora Anonymous`;

    const iconMatch = chunk.match(/https:\/\/play-lh\.googleusercontent\.com\/[^"'\s]+=s(?:64|128|96)[^"'\s]*/);
    const icon = iconMatch ? iconMatch[0] : "";

    seen.add(pkg);
    results.push({
      pkg,
      name: decodeHtml(rawName),
      dev: decodeHtml(dev),
      summary: decodeHtml(summary),
      icon,
      source: "gplay",
      hasApk: true,
    });
  }
}

async function streamUpstreamApk(res, upstreamResp, sourceTag, versionTag = "") {
  res.status(200);
  res.setHeader("Content-Type", "application/vnd.android.package-archive");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("X-Aurora-Source", sourceTag);
  if (versionTag) res.setHeader("X-Aurora-Version", versionTag);
  const len = upstreamResp.headers.get("content-length");
  if (len) res.setHeader("Content-Length", len);

  const reader = upstreamResp.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) res.write(Buffer.from(value));
  }
  return res.end();
}

export async function handleAuroraSearch(req, res) {
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const q = (u.searchParams.get("q") || "").trim();
    const results = [];
    const seen = new Set();

    if (q) {
      // 1. Anonymous Google Play Store Web Search (no Google account needed)
      try {
        const gpResp = await fetch(
          `https://play.google.com/store/search?q=${encodeURIComponent(q)}&c=apps&hl=en&gl=US`,
          { headers: { "user-agent": PLAY_UA } }
        );
        if (gpResp.ok) {
          const html = await gpResp.text();
          parseGooglePlaySearchHtml(html, seen, results, 16);
        }
      } catch {
        // continue to F-Droid search
      }

      // 2. Search F-Droid Open Android Repository
      try {
        const fdResp = await fetch(`https://search.f-droid.org/api/search_apps?q=${encodeURIComponent(q)}`, {
          headers: { "user-agent": "AuroraStore/4.4.0 (WebOS)" },
        });
        if (fdResp.ok) {
          const fdJson = await fdResp.json();
          for (const app of (fdJson.apps || []).slice(0, 10)) {
            const pkg = app.url?.split("/packages/")[1]?.replace(/\/$/, "") || app.name.toLowerCase().replace(/[^a-z0-9]+/g, ".");
            if (seen.has(pkg)) continue;
            seen.add(pkg);
            results.push({
              pkg,
              name: app.name,
              dev: "F-Droid / Open Source",
              summary: app.summary || "",
              icon: app.icon || "",
              source: "fdroid",
              hasApk: true,
            });
          }
        }
      } catch {
        // ignore F-Droid search error
      }
    }

    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    return res.status(200).json({ query: q, apps: results });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "Aurora search failed" });
  }
}

export async function handleAuroraDownload(req, res) {
  try {
    const u = new URL(req.originalUrl, "http://localhost");
    const pkg = (u.searchParams.get("pkg") || "").trim();
    if (!pkg) return res.status(400).json({ error: "Missing pkg" });

    // 1. Try F-Droid API for open-source APKs
    try {
      const metaResp = await fetch(`https://f-droid.org/api/v1/packages/${encodeURIComponent(pkg)}`);
      if (metaResp.ok) {
        const meta = await metaResp.json();
        const latest = meta.packages?.[0];
        if (latest?.versionCode) {
          const apkUrl = `https://f-droid.org/repo/${pkg}_${latest.versionCode}.apk`;
          const apkResp = await fetch(apkUrl);
          if (apkResp.ok && apkResp.body) {
            return await streamUpstreamApk(res, apkResp, "fdroid-apk", String(latest.versionName || latest.versionCode));
          }
        }
      }
    } catch {
      // fall through to Play Store APK mirror
    }

    // 2. Fetch real Google Play Store APK / XAPK binary via anonymous CDN relay
    for (const kind of ["APK", "XAPK"]) {
      try {
        const dlResp = await fetch(`https://d.cdnpure.com/b/${kind}/${encodeURIComponent(pkg)}?version=latest`, {
          headers: { "user-agent": PLAY_UA },
          redirect: "follow",
        });
        const ct = dlResp.headers.get("content-type") || "";
        if (dlResp.ok && dlResp.body && !ct.includes("text/html")) {
          const finalKind = dlResp.url.includes("/XAPK/") || kind === "XAPK" ? "play-xapk" : "play-apk";
          return await streamUpstreamApk(res, dlResp, finalKind);
        }
      } catch {
        // try next format
      }
    }

    return res.status(404).json({ error: `APK not found for package ${pkg}` });
  } catch (err) {
    return res.status(502).json({ error: err?.message || "Aurora download failed" });
  }
}
