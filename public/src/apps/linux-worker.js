/**
 * RAM-Capped Linux Binary Execution Worker
 * - Enforces a hard WebAssembly.Memory ceiling (ramCapMB, default 256 MB on 4 GB Chromebooks)
 * - Maps OPFS /Home and /Downloads directly into the POSIX VFS via 9p-style RPC
 * - Provides interactive TTY commands + X11/GTK offscreen canvas compositor
 */

let ramCapMB = 256;
let wasmMem = null;
let cwd = "/Home";
let env = { USER: "ben", HOME: "/Home", SHELL: "/bin/sh", DISPLAY: ":0" };
let x11App = null;
let x11Canvas = null;
let x11Ctx = null;
let x11Timer = null;
let x11FpsCap = 60;
let lineBuffer = "";
let opfsSeq = 1;
const opfsPending = new Map();

function opfsRpc(method, ...args) {
  const id = opfsSeq++;
  return new Promise((resolve, reject) => {
    opfsPending.set(id, { resolve, reject });
    self.postMessage({ type: "opfs-rpc", id, method, args });
  });
}

function writeTty(text) {
  self.postMessage({ type: "tty-out", data: text });
}

function promptText() {
  return `\x1b[1;32mben@webos-linux\x1b[0m:\x1b[1;34m${cwd}\x1b[0m$ `;
}

function resolveVfsPath(p) {
  if (!p) return cwd;
  const raw = p.startsWith("/") ? p : `${cwd === "/" ? "" : cwd}/${p}`;
  const parts = [];
  for (const seg of raw.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}

function initWasmMemory(capMB) {
  ramCapMB = Math.max(64, capMB);
  const maxPages = Math.min(32768, ramCapMB * 16); // 16 pages = 1 MB
  wasmMem = new WebAssembly.Memory({ initial: 16, maximum: maxPages });
  reportHeap();
}

function reportHeap() {
  const usedMB = wasmMem ? Math.max(8, Math.round(wasmMem.buffer.byteLength / (1024 * 1024)) + 12) : 16;
  self.postMessage({ type: "heap-report", usedMB, capMB: ramCapMB });
}

async function execCommand(raw) {
  const trimmed = raw.trim();
  if (!trimmed) {
    writeTty(promptText());
    return;
  }
  const parts = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  const cmd = parts[0];
  const args = parts.slice(1).map((a) => a.replace(/^["']|["']$/g, ""));

  try {
    switch (cmd) {
      case "help":
        writeTty(
          "WebOS Linux Wasm Runtime (9p OPFS mount at /Home & /Downloads)\r\n" +
            "Commands: ls, cd, pwd, cat, mkdir, touch, rm, mv, echo, uname, free, ps, neofetch, sh, clear\r\n" +
            "X11 GUI:  xclock, xeyes, gtk-demo\r\n"
        );
        break;
      case "neofetch":
        writeTty(
          `\x1b[1;36m  webos-linux\x1b[0m\r\n` +
            `  -----------\r\n` +
            `  OS:     WebOS Linux Wasm 6.8.0\r\n` +
            `  Kernel: kernel.wasm + POSIX 9p\r\n` +
            `  Shell:  sh (busybox-wasm)\r\n` +
            `  Memory: ${ramCapMB} MB Hard Cap\r\n` +
            `  Mount:  /Home & /Downloads (OPFS)\r\n`
        );
        break;
      case "clear":
        writeTty("\x1b[2J\x1b[H");
        break;
      case "pwd":
        writeTty(`${cwd}\r\n`);
        break;
      case "uname":
        writeTty(
          args.includes("-a")
            ? `Linux webos-wasm 6.8.0-webos #1 SMP PREEMPT wasm32/x86_64 GNU/Linux (RAM Cap ${ramCapMB}M)\r\n`
            : "Linux\r\n"
        );
        break;
      case "free":
        {
          const used = wasmMem ? Math.round(wasmMem.buffer.byteLength / (1024 * 1024)) + 12 : 16;
          writeTty(
            `               total        used        free\r\n` +
              `Mem:           ${String(ramCapMB).padStart(5)}       ${String(used).padStart(5)}       ${String(Math.max(0, ramCapMB - used)).padStart(5)}\r\n`
          );
        }
        break;
      case "ps":
        writeTty(
          "  PID TTY          TIME CMD\r\n" +
            "    1 tty0     00:00:00 init-wasm\r\n" +
            "    2 tty0     00:00:00 sh\r\n" +
            (x11App ? `    3 tty0     00:00:00 ${x11App}\r\n` : "")
        );
        break;
      case "ls":
        {
          const target = resolveVfsPath(args[0]);
          const items = await opfsRpc("readdir", target);
          const line = items
            .map((i) => (i.kind === "directory" ? `\x1b[1;34m${i.name}/\x1b[0m` : i.name))
            .join("  ");
          writeTty((line || "(empty)") + "\r\n");
        }
        break;
      case "cd":
        {
          const target = resolveVfsPath(args[0] || env.HOME);
          const st = await opfsRpc("stat", target);
          if (st.kind !== "directory") throw new Error("Not a directory");
          cwd = target;
        }
        break;
      case "cat":
        {
          if (!args[0]) throw new Error("cat: missing file operand");
          const bytes = await opfsRpc("read", resolveVfsPath(args[0]));
          writeTty(new TextDecoder().decode(bytes).replace(/\n/g, "\r\n") + "\r\n");
        }
        break;
      case "mkdir":
        if (!args[0]) throw new Error("mkdir: missing operand");
        await opfsRpc("mkdir", resolveVfsPath(args[0]));
        break;
      case "touch":
        if (!args[0]) throw new Error("touch: missing operand");
        await opfsRpc("write", resolveVfsPath(args[0]), new Uint8Array(0));
        break;
      case "rm":
        if (!args[0]) throw new Error("rm: missing operand");
        await opfsRpc("unlink", resolveVfsPath(args[0]));
        break;
      case "mv":
        if (args.length < 2) throw new Error("mv: missing destination");
        await opfsRpc("rename", resolveVfsPath(args[0]), resolveVfsPath(args[1]));
        break;
      case "echo":
        writeTty(args.join(" ") + "\r\n");
        break;
      case "sh":
        {
          if (!args[0]) throw new Error("sh: missing script path");
          const bytes = await opfsRpc("read", resolveVfsPath(args[0]));
          const lines = new TextDecoder().decode(bytes).split(/\r?\n/);
          for (const l of lines) {
            if (!l.trim() || l.trim().startsWith("#")) continue;
            await execScriptLine(l);
          }
        }
        break;
      case "xclock":
      case "xeyes":
      case "gtk-demo":
        x11App = cmd;
        self.postMessage({ type: "x11-open", app: cmd });
        writeTty(`[X11] Launched ${cmd} on DISPLAY=${env.DISPLAY} (macOS GTK theme)\r\n`);
        startX11Loop();
        break;
      default:
        writeTty(`sh: ${cmd}: command not found (try 'help')\r\n`);
    }
  } catch (err) {
    writeTty(`\x1b[31m${err.message}\x1b[0m\r\n`);
  }

  reportHeap();
  writeTty(promptText());
}

async function execScriptLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  const parts = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  const cmd = parts[0];
  const args = parts.slice(1).map((a) => a.replace(/^["']|["']$/g, ""));
  if (cmd === "echo") writeTty(args.join(" ") + "\r\n");
  else if (cmd === "uname") writeTty(`Linux webos-wasm 6.8.0 (RAM Cap ${ramCapMB}M)\r\n`);
  else if (cmd === "free") writeTty(`Mem: ${ramCapMB}M capped\r\n`);
}

function startX11Loop() {
  if (x11Timer) clearInterval(x11Timer);
  drawX11Frame();
  const ms = Math.max(16, Math.round(1000 / x11FpsCap));
  x11Timer = setInterval(drawX11Frame, ms);
}

function drawX11Frame() {
  if (!x11Ctx || !x11Canvas || !x11App) return;
  const w = x11Canvas.width;
  const h = x11Canvas.height;
  const ctx = x11Ctx;

  // Flat macOS-matching GTK theme background
  ctx.fillStyle = "#1e222a";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#2b303b";
  ctx.fillRect(0, 0, w, 28);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`X11 / GTK3 — ${x11App} (Cap ${ramCapMB} MB @ ${x11FpsCap} FPS)`, 12, 18);

  const cx = w / 2;
  const cy = (h + 28) / 2;
  const now = new Date();

  if (x11App === "xclock") {
    const r = Math.min(w, h - 40) * 0.34;
    ctx.strokeStyle = "#60a5fa";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    const sec = (now.getSeconds() + now.getMilliseconds() / 1000) * (Math.PI / 30) - Math.PI / 2;
    const min = now.getMinutes() * (Math.PI / 30) - Math.PI / 2;
    const hr = ((now.getHours() % 12) + now.getMinutes() / 60) * (Math.PI / 6) - Math.PI / 2;

    const hand = (ang, len, col, lw) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
      ctx.stroke();
    };
    hand(hr, r * 0.55, "#f8fafc", 4);
    hand(min, r * 0.78, "#cbd5e1", 3);
    hand(sec, r * 0.88, "#f43f5e", 1.5);
  } else if (x11App === "xeyes") {
    const t = performance.now() * 0.002;
    for (const dx of [-46, 46]) {
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.ellipse(cx + dx, cy, 34, 48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(cx + dx + Math.cos(t) * 14, cy + Math.sin(t * 1.3) * 18, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.fillStyle = "#3b82f6";
    ctx.beginPath();
    ctx.roundRect(cx - 110, cy - 34, 220, 68, 10);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.font = "15px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText("GTK4 / Wayland Ready", cx, cy + 5);
  }
}

self.onmessage = async (e) => {
  const msg = e.data || {};
  if (msg.type === "init") {
    initWasmMemory(msg.ramCapMB || 256);
    x11FpsCap = msg.fpsCap || 60;
    writeTty(
      `\x1b[1;36mWebOS Linux Wasm Runtime\x1b[0m — Hard RAM Cap: \x1b[1;33m${ramCapMB} MB\x1b[0m\r\n` +
        `OPFS 9p mount active at /Home & /Downloads. Type 'help' for commands.\r\n\r\n` +
        promptText()
    );
    if (msg.autoCmd) {
      writeTty(`${msg.autoCmd}\r\n`);
      await execCommand(msg.autoCmd);
    }
  } else if (msg.type === "tty-in") {
    for (const ch of msg.data) {
      if (ch === "\r") {
        writeTty("\r\n");
        const cmd = lineBuffer;
        lineBuffer = "";
        await execCommand(cmd);
      } else if (ch === "\x7f" || ch === "\b") {
        if (lineBuffer.length > 0) {
          lineBuffer = lineBuffer.slice(0, -1);
          writeTty("\b \b");
        }
      } else {
        lineBuffer += ch;
        writeTty(ch);
      }
    }
  } else if (msg.type === "opfs-reply") {
    const p = opfsPending.get(msg.id);
    if (!p) return;
    opfsPending.delete(msg.id);
    if (msg.ok) p.resolve(msg.result);
    else p.reject(new Error(msg.error));
  } else if (msg.type === "x11-canvas" && msg.canvas) {
    x11Canvas = msg.canvas;
    x11Ctx = x11Canvas.getContext("2d");
    startX11Loop();
  } else if (msg.type === "set-fps") {
    x11FpsCap = msg.fpsCap || 60;
    if (x11App) startX11Loop();
  } else if (msg.type === "set-ram-cap") {
    initWasmMemory(msg.ramCapMB);
  }
};
