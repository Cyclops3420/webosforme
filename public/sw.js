/* eslint-disable no-restricted-globals */
/**
 * WebOS Scramjet Service Worker + OPFS Download Interceptor
 * - Routes /scramjet/* requests through the unified /wisp/http & /wisp/ relay
 * - Rewrites HTML/CSS/relative URLs, forms, and history APIs
 * - Reports full real URLs back to the parent Browser window via postMessage
 * - Fixes ac.json / JSON autocomplete false-positive downloads
 * - Intercepts genuine Content-Disposition: attachment and binary MIME downloads
 */

const opfsEvents = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("opfs-events") : null;
const settingsChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("os-settings") : null;
const downloadsChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("os-downloads") : null;

let downloadInterceptionEnabled = true;
let activeStorageMode = "opfs";

if (settingsChannel) {
  settingsChannel.onmessage = (e) => {
    if (typeof e.data?.downloadInterception === "boolean") {
      downloadInterceptionEnabled = e.data.downloadInterception;
    }
    if (e.data?.storageMode === "local-folder" || e.data?.storageMode === "opfs") {
      activeStorageMode = e.data.storageMode;
    }
  };
}

const BINARY_MIME_PREFIXES = [
  "application/zip",
  "application/x-zip-compressed",
  "application/octet-stream",
  "application/x-tar",
  "application/gzip",
  "application/x-gzip",
  "application/x-7z-compressed",
  "application/x-rar-compressed",
  "application/x-debian-package",
  "application/x-executable",
  "application/x-msdownload",
  "application/pdf",
  "application/vnd.android.package-archive",
];

const clientOrigins = new Map();

function decodeScramjetSegment(raw) {
  try {
    const decoded = decodeURIComponent(raw);
    if (/^https?:\/\//i.test(decoded)) return decoded;
  } catch {
    // ignore
  }
  if (/^https?:\/\//i.test(raw)) return raw;
  return null;
}

function getBaseFromReferer(referer, clientId) {
  if (referer) {
    try {
      const ru = new URL(referer);
      if (ru.pathname.startsWith("/scramjet/")) {
        const inner = decodeScramjetSegment(ru.pathname.slice("/scramjet/".length) + ru.search);
        if (inner) return inner;
      }
    } catch {
      // ignore
    }
  }
  return clientOrigins.get(clientId) || null;
}

function decodeTargetUrl(requestUrl, referer, clientId) {
  const u = new URL(requestUrl);
  if (u.pathname.startsWith("/scramjet/")) {
    const raw = u.pathname.slice("/scramjet/".length) + u.search;
    const abs = decodeScramjetSegment(raw);
    if (abs) return abs;
    const base = getBaseFromReferer(referer, clientId);
    if (base) {
      try {
        return new URL(raw.startsWith("/") ? raw : `/${raw}`, base).toString();
      } catch {
        // ignore
      }
    }
    return `https://${raw}`;
  }
  const base = getBaseFromReferer(referer, clientId);
  if (base) {
    return new URL(u.pathname + u.search, base).toString();
  }
  return null;
}

function encodeProxyUrl(absUrl) {
  return `/scramjet/${encodeURIComponent(absUrl)}`;
}

function shouldHijackDownload(request, headers, targetUrl) {
  if (!downloadInterceptionEnabled) return false;

  const ct = (headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const disp = (headers.get("content-disposition") || "").toLowerCase();

  // Never hijack JSON/autocomplete responses (e.g. DuckDuckGo ac.json / /ac/)
  let pathname = "";
  try {
    pathname = new URL(targetUrl).pathname.toLowerCase();
  } catch {
    // ignore
  }
  if (
    ct.includes("json") ||
    ct.startsWith("text/") ||
    ct.includes("javascript") ||
    pathname.endsWith(".json") ||
    pathname.endsWith("/ac/") ||
    pathname.includes("/ac.json")
  ) {
    return false;
  }

  // Only hijack fetch/subresource if it explicitly has attachment disposition and is binary
  if (disp.includes("attachment")) {
    return true;
  }

  const isNav = request.mode === "navigate" || request.destination === "document" || request.destination === "iframe";
  return isNav && BINARY_MIME_PREFIXES.some((m) => ct === m);
}

function extractFilename(targetUrl, headers) {
  const disp = headers.get("content-disposition") || "";
  const utf8Match = disp.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]).replace(/[\\/:*?"<>|]/g, "_");
    } catch {
      // ignore
    }
  }
  const plainMatch = disp.match(/filename=["']?([^"';]+)["']?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim().replace(/[\\/:*?"<>|]/g, "_");
  }
  try {
    const seg = new URL(targetUrl).pathname.split("/").filter(Boolean).pop();
    if (seg) return seg.replace(/[\\/:*?"<>|]/g, "_");
  } catch {
    // ignore
  }
  return `download-${Date.now()}.bin`;
}

async function streamToOPFSDownloads(filename, bodyStream, destFolder = "Downloads") {
  let totalBytes = 0;

  if (activeStorageMode === "local-folder" && downloadsChannel) {
    const chunks = [];
    if (bodyStream) {
      const reader = bodyStream.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          chunks.push(value);
        }
      }
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    const reqId = `dl-${Date.now()}-${Math.random()}`;
    const saved = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 3000);
      const prevHandler = downloadsChannel.onmessage;
      downloadsChannel.onmessage = (ev) => {
        if (ev.data?.type === "save-download-ack" && ev.data?.reqId === reqId) {
          clearTimeout(timer);
          downloadsChannel.onmessage = prevHandler;
          resolve(Boolean(ev.data.ok));
        }
      };
      downloadsChannel.postMessage({ type: "save-download", reqId, filename, folder: destFolder, buffer: merged.buffer }, [merged.buffer]);
    });
    if (saved) {
      if (opfsEvents) {
        opfsEvents.postMessage({
          type: "download-complete",
          op: "write",
          name: filename,
          path: `/${destFolder}/${filename}`,
          size: totalBytes,
          timestamp: Date.now(),
        });
      }
      return totalBytes;
    }
  }

  const root = await navigator.storage.getDirectory();
  const targetDir = await root.getDirectoryHandle(destFolder, { create: true });
  const fileHandle = await targetDir.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();

  totalBytes = 0;
  if (bodyStream) {
    const reader = bodyStream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          await writable.write(value);
        }
      }
    } finally {
      await writable.close();
    }
  } else {
    await writable.close();
  }

  if (opfsEvents) {
    opfsEvents.postMessage({
      type: "download-complete",
      op: "write",
      name: filename,
      path: `/${destFolder}/${filename}`,
      size: totalBytes,
      timestamp: Date.now(),
    });
  }
  return totalBytes;
}

function rewriteHtmlForSandbox(html, baseUrl) {
  const resolveAndProxy = (raw) => {
    if (!raw || /^(data:|blob:|javascript:|mailto:|#)/i.test(raw.trim())) return raw;
    try {
      const abs = new URL(raw.trim(), baseUrl).toString();
      return encodeProxyUrl(abs);
    } catch {
      return raw;
    }
  };

  let out = html
    .replace(/\s+(integrity|nonce)\s*=\s*(["'])[^"']*\2/gi, "")
    .replace(
      /\b(href|src|action|poster)\s*=\s*(["'])([^"']+)\2/gi,
      (_m, attr, q, val) => `${attr}=${q}${resolveAndProxy(val)}${q}`
    );

  out = out.replace(/\bsrcset\s*=\s*(["'])([^"']+)\1/gi, (_m, q, val) => {
    const rewritten = val
      .split(",")
      .map((part) => {
        const [u, desc] = part.trim().split(/\s+/, 2);
        return desc ? `${resolveAndProxy(u)} ${desc}` : resolveAndProxy(u);
      })
      .join(", ");
    return `srcset=${q}${rewritten}${q}`;
  });

  // Inject navigation, form, fetch, and full-URL sync reporter
  const hookScript = `<script>
    (() => {
      const BASE = ${JSON.stringify(baseUrl)};
      const decodeProxy = (href) => {
        try {
          const u = new URL(href, location.origin);
          if (u.pathname.startsWith("/scramjet/")) {
            return decodeURIComponent(u.pathname.slice("/scramjet/".length)) + u.search + u.hash;
          }
        } catch {}
        return BASE;
      };
      const reportUrl = () => {
        try {
          window.parent.postMessage({
            type: "scramjet:navigate",
            url: decodeProxy(location.href),
            title: document.title || ""
          }, "*");
        } catch {}
      };
      const proxy = (u) => {
        if (!u || /^(data:|blob:|javascript:|mailto:|#)/i.test(String(u)) || String(u).startsWith("/scramjet/")) return u;
        try { return "/scramjet/" + encodeURIComponent(new URL(u, BASE).toString()); } catch { return u; }
      };

      const origFetch = window.fetch;
      window.fetch = (input, init) => {
        if (typeof input === "string") return origFetch(proxy(input), init);
        if (input instanceof Request) return origFetch(new Request(proxy(input.url), input), init);
        return origFetch(input, init);
      };

      const origXhrOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        return origXhrOpen.call(this, method, typeof url === "string" ? proxy(url) : url, ...rest);
      };

      const origPush = history.pushState.bind(history);
      history.pushState = (state, title, url) => {
        const res = origPush(state, title, url ? proxy(url) : url);
        reportUrl();
        return res;
      };
      const origReplace = history.replaceState.bind(history);
      history.replaceState = (state, title, url) => {
        const res = origReplace(state, title, url ? proxy(url) : url);
        reportUrl();
        return res;
      };

      window.open = (u) => {
        if (u) {
          try {
            window.top.postMessage({ type: "webos:open-tab", url: new URL(String(u), BASE).toString() }, "*");
          } catch {}
        }
        return window;
      };

      document.addEventListener("click", (e) => {
        const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
        if (!a) return;
        const href = a.getAttribute("href");
        if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
        if (a.getAttribute("target") === "_blank") {
          e.preventDefault();
          try {
            window.top.postMessage({ type: "webos:open-tab", url: new URL(href, BASE).toString() }, "*");
          } catch {}
          return;
        }
        if (!href.startsWith("/scramjet/")) {
          e.preventDefault();
          location.href = proxy(href);
        }
      }, true);

      document.addEventListener("submit", (e) => {
        const form = e.target;
        if (!form || form.tagName !== "FORM") return;
        const action = form.getAttribute("action") || BASE;
        const method = (form.getAttribute("method") || "GET").toUpperCase();
        if (method === "GET") {
          e.preventDefault();
          const target = new URL(action.startsWith("/scramjet/") ? decodeProxy(action) : action, BASE);
          const fd = new FormData(form);
          for (const [k, v] of fd.entries()) {
            target.searchParams.set(k, String(v));
          }
          location.href = "/scramjet/" + encodeURIComponent(target.toString());
        }
      }, true);

      window.addEventListener("popstate", reportUrl);
      window.addEventListener("hashchange", reportUrl);
      window.addEventListener("DOMContentLoaded", reportUrl);
      reportUrl();
    })();
  </script>`;

  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>${hookScript}`);
  } else {
    out = hookScript + out;
  }
  return out;
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const referer = event.request.referrer || event.request.headers.get("referer") || "";
  const isScramjetPath = url.pathname.startsWith("/scramjet/");
  const isProxiedSubresource =
    !isScramjetPath &&
    url.origin === self.location.origin &&
    referer.includes("/scramjet/") &&
    !url.pathname.startsWith("/src/") &&
    !url.pathname.startsWith("/styles/") &&
    !url.pathname.startsWith("/vendor/") &&
    !url.pathname.startsWith("/assets/") &&
    !url.pathname.startsWith("/api/") &&
    !url.pathname.startsWith("/wisp/");

  if (!isScramjetPath && !isProxiedSubresource) return;

  event.respondWith(
    (async () => {
      const targetUrl = decodeTargetUrl(event.request.url, referer, event.clientId);
      if (!targetUrl) return fetch(event.request);
      try {
        if (event.clientId && isScramjetPath) {
          clientOrigins.set(event.clientId, new URL(targetUrl).origin);
        }
      } catch {}

      try {
        const reqHeaders = [];
        event.request.headers.forEach((v, k) => reqHeaders.push([k, v]));

        let bodyBase64 = null;
        if (event.request.method !== "GET" && event.request.method !== "HEAD") {
          const buf = await event.request.arrayBuffer();
          if (buf.byteLength > 0) {
            const bytes = new Uint8Array(buf);
            let bin = "";
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            bodyBase64 = btoa(bin);
          }
        }

        const relayResp = await fetch("/wisp/http", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: targetUrl,
            method: event.request.method,
            headers: reqHeaders,
            bodyBase64,
          }),
        });

        if (!relayResp.ok && relayResp.headers.get("content-type")?.includes("application/json")) {
          const errJson = await relayResp.json();
          throw new Error(errJson.error || `Relay error ${relayResp.status}`);
        }

        const upstreamStatus = Number(relayResp.headers.get("x-relay-status") || 200);
        const upstreamStatusText = relayResp.headers.get("x-relay-status-text") || "OK";
        const rawHeaders = JSON.parse(decodeURIComponent(relayResp.headers.get("x-relay-headers") || "%5B%5D"));
        const finalUrl = decodeURIComponent(relayResp.headers.get("x-relay-final-url") || encodeURIComponent(targetUrl));

        const outHeaders = new Headers();
        for (const [k, v] of rawHeaders) {
          try {
            outHeaders.append(k, v);
          } catch {
            // ignore forbidden headers
          }
        }
        outHeaders.set("Cross-Origin-Resource-Policy", "same-origin");
        outHeaders.set("Cross-Origin-Embedder-Policy", "require-corp");

        if (shouldHijackDownload(event.request, outHeaders, finalUrl)) {
          const filename = extractFilename(finalUrl, outHeaders);
          const destFolder = referer.includes("/artcraft-web/") ? "ArtCraft" : "Downloads";
          await streamToOPFSDownloads(filename, relayResp.body, destFolder);
          return new Response(
            `<!doctype html><html><body style="font-family:system-ui;background:#0f172a;color:#e2e8f0;display:grid;place-items:center;height:100vh;margin:0">
              <div style="text-align:center;padding:24px;border:1px solid rgba(255,255,255,.15);border-radius:12px;background:rgba(30,41,59,.85)">
                <h3 style="margin:0 0 8px">Saved to OPFS /${destFolder}</h3>
                <p style="margin:0;opacity:.8">${filename} was streamed directly to your local /${destFolder} folder.</p>
              </div>
            </body></html>`,
            {
              status: 200,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cross-Origin-Resource-Policy": "same-origin",
              },
            }
          );
        }

        const ct = (outHeaders.get("content-type") || "").toLowerCase();
        if (ct.includes("text/html")) {
          const html = await relayResp.text();
          const rewritten = rewriteHtmlForSandbox(html, finalUrl);
          return new Response(rewritten, {
            status: upstreamStatus,
            statusText: upstreamStatusText,
            headers: outHeaders,
          });
        }

        if (ct.includes("javascript") || ct.includes("ecmascript")) {
          const js = await relayResp.text();
          const jsOrigin = new URL(finalUrl).origin;
          const rewrittenJs = js.replace(
            /(from\s*|import\s*\(\s*)(["'])\/(?!scramjet\/)([^"']+)\2/g,
            (_m, prefix, q, p) => `${prefix}${q}/scramjet/${encodeURIComponent(`${jsOrigin}/${p}`)}${q}`
          );
          return new Response(rewrittenJs, {
            status: upstreamStatus,
            statusText: upstreamStatusText,
            headers: outHeaders,
          });
        }

        return new Response(relayResp.body, {
          status: upstreamStatus,
          statusText: upstreamStatusText,
          headers: outHeaders,
        });
      } catch (err) {
        return new Response(
          `<!doctype html><html><body style="font-family:system-ui;background:#111827;color:#f87171;padding:24px">
            <h3>Scramjet Transport Notice</h3>
            <pre style="white-space:pre-wrap">${err?.message || String(err)}</pre>
          </body></html>`,
          {
            status: 502,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cross-Origin-Resource-Policy": "same-origin",
              "Cross-Origin-Embedder-Policy": "require-corp",
            },
          }
        );
      }
    })()
  );
});
