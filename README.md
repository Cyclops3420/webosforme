# WebOS (`webosforme`)

A macOS-inspired WebOS backed by a custom WebAssembly microkernel (`kernel.wasm`), localized Origin Private File System (OPFS) virtual disk + `rustyfiles` explorer, Scramjet web-app embedding over a unified `/wisp/` WebSocket relay, and RAM-capped Linux execution with `xterm.js` and an X11 offscreen canvas compositor.

## Local Development

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3000` in Chromium/Chrome/Edge/Firefox.

## One-Click Render Deployment

1. Push this repository to GitHub/GitLab.
2. In Render, choose **New -> Blueprint** and select this repository (`render.yaml` is included).
3. Render runs `npm install && npm run build` and starts `npm start` on `process.env.PORT` with:
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Cross-Origin-Embedder-Policy: require-corp`
   - `/wisp/` WebSocket relay multiplexed on the same HTTP server
   - `/healthz` health check endpoint
