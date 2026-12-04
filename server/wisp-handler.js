import http from "node:http";
import https from "node:https";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";

const MAX_HEADER_SIZE = 131072; // 128 KB to prevent UND_ERR_HEADERS_OVERFLOW on Gemini/Google

/**
 * Configures and attaches the Wisp WebSocket relay to the shared HTTP server
 * under `/wisp/`.
 */
export function attachWispRelay(httpServer) {
  wisp.options.dns_method = "resolve";
  wisp.options.allow_direct_ip = true;
  wisp.options.allow_loopback_ips = false;
  wisp.options.allow_private_ips = false;

  httpServer.on("upgrade", (req, socket, head) => {
    if (req.url && req.url.startsWith("/wisp/")) {
      wisp.routeRequest(req, socket, head);
    } else {
      socket.destroy();
    }
  });
}

async function requestViaNodeHttp(targetUrl, { method = "GET", headers = {}, body = null } = {}, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const u = new URL(targetUrl);
    const mod = u.protocol === "https:" ? https : http;

    const req = mod.request(
      u,
      {
        method,
        headers,
        maxHeaderSize: MAX_HEADER_SIZE,
        family: 4,
        agent: false,
      },
      (res) => {
        const status = res.statusCode || 200;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, u).toString();
          const nextMethod = status === 303 ? "GET" : method;
          const nextBody = nextMethod === "GET" ? null : body;
          return resolve(requestViaNodeHttp(nextUrl, { method: nextMethod, headers, body: nextBody }, redirectsLeft - 1));
        }
        resolve({ status, statusText: res.statusMessage || "OK", headers: res.headers, stream: res, finalUrl: u.toString() });
      }
    );

    req.setTimeout(12000, () => {
      req.destroy(new Error("Upstream request timeout"));
    });
    req.on("error", reject);
    if (body && method !== "GET" && method !== "HEAD") {
      req.write(body);
    }
    req.end();
  });
}

async function requestLargeHeaders(targetUrl, opts = {}) {
  try {
    const resp = await fetch(targetUrl, {
      method: opts.method || "GET",
      headers: opts.headers || {},
      body: opts.body && opts.method !== "GET" && opts.method !== "HEAD" ? opts.body : undefined,
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    });
    const headersObj = {};
    for (const [k, v] of resp.headers.entries()) {
      headersObj[k] = v;
    }
    const { Readable } = await import("node:stream");
    const stream = resp.body ? Readable.fromWeb(resp.body) : Readable.from([]);
    return {
      status: resp.status,
      statusText: resp.statusText || "OK",
      headers: headersObj,
      stream,
      finalUrl: resp.url || targetUrl,
    };
  } catch {
    return requestViaNodeHttp(targetUrl, opts);
  }
}

/**
 * Same-origin HTTP/TLS relay for Scramjet at `/wisp/http`.
 */
export async function handleWispHttpRelay(req, res) {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));

    const targetUrl = new URL(payload.url);
    if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") {
      return res.status(400).json({ error: "Only http/https URLs are supported" });
    }

    const fwdHeaders = {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "accept-encoding": "identity",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
    };
    for (const [k, v] of payload.headers || []) {
      const kl = k.toLowerCase();
      if (kl === "host" || kl === "connection" || kl === "content-length" || kl === "accept-encoding" || kl === "origin" || kl === "referer") {
        continue;
      }
      fwdHeaders[k] = v;
    }

    const body = payload.bodyBase64 ? Buffer.from(payload.bodyBase64, "base64") : null;
    const upstream = await requestLargeHeaders(targetUrl.toString(), {
      method: payload.method || "GET",
      headers: fwdHeaders,
      body,
    });

    const rawHeaders = [];
    for (const [key, val] of Object.entries(upstream.headers)) {
      const kl = key.toLowerCase();
      if (
        kl === "x-frame-options" ||
        kl === "content-security-policy" ||
        kl === "content-security-policy-report-only" ||
        kl === "content-encoding" ||
        kl === "content-length" ||
        kl === "transfer-encoding"
      ) {
        continue;
      }
      if (Array.isArray(val)) {
        for (const item of val) rawHeaders.push([key, item]);
      } else if (val !== undefined) {
        rawHeaders.push([key, String(val)]);
      }
    }

    res.status(200);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("X-Relay-Status", String(upstream.status));
    res.setHeader("X-Relay-Status-Text", upstream.statusText || "OK");
    res.setHeader("X-Relay-Headers", encodeURIComponent(JSON.stringify(rawHeaders)));
    res.setHeader("X-Relay-Final-Url", encodeURIComponent(upstream.finalUrl));

    for await (const chunk of upstream.stream) {
      res.write(chunk);
    }
    res.end();
  } catch (err) {
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    res.status(502).json({ error: err?.message || String(err) });
  }
}

/**
 * Direct server-side fallback for `/scramjet/*` if a browser navigation
 * arrives before the Service Worker has claimed the client.
 */
export async function handleScramjetServerFallback(req, res) {
  try {
    const raw = req.originalUrl.slice("/scramjet/".length);
    const targetUrl = decodeURIComponent(raw);
    const upstream = await requestLargeHeaders(targetUrl, {
      headers: {
        "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
        "accept-encoding": "identity",
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      },
    });

    res.status(upstream.status);
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");

    const ct = String(upstream.headers["content-type"] || "application/octet-stream");
    res.setHeader("Content-Type", ct);

    const chunks = [];
    for await (const c of upstream.stream) chunks.push(c);
    const buf = Buffer.concat(chunks);

    if (ct.includes("text/html")) {
      const html = buf.toString("utf8");
      const baseUrl = upstream.finalUrl || targetUrl;
      let rewritten = html.replace(
        /\b(href|src|action)\s*=\s*(["'])([^"']+)\2/gi,
        (_m, attr, q, val) => {
          if (!val || /^(data:|blob:|javascript:|mailto:|#)/i.test(val.trim())) return _m;
          try {
            return `${attr}=${q}/scramjet/${encodeURIComponent(new URL(val.trim(), baseUrl).toString())}${q}`;
          } catch {
            return _m;
          }
        }
      );
      const hook = `<script>(() => { try { window.parent.postMessage({ type: "scramjet:navigate", url: ${JSON.stringify(baseUrl)}, title: document.title || "" }, "*"); } catch {} })();</script>`;
      rewritten = /<head[^>]*>/i.test(rewritten) ? rewritten.replace(/<head([^>]*)>/i, `<head$1>${hook}`) : hook + rewritten;
      return res.send(rewritten);
    }

    return res.send(buf);
  } catch (err) {
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    return res.status(502).send(`<pre>Scramjet fallback error: ${err?.message || err}</pre>`);
  }
}
