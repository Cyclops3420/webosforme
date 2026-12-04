import { Terminal } from "/vendor/xterm/lib/xterm.mjs";
import { FitAddon } from "/vendor/xterm-fit/lib/addon-fit.mjs";
import { osAlert } from "../ui/modal.js";

/**
 * Linux Terminal + X11/Wayland OffscreenCanvas Compositor
 * Connects xterm.js to the RAM-capped linux-worker.js, registers running
 * Linux GUI apps in the Dock/Taskbar & App Drawer, and guarantees
 * workerRegistry.terminate(pid) when closed.
 */
export function openLinuxTerminal({
  windowManager,
  workerRegistry,
  microkernel,
  opfs,
  profiler,
  appRegistry,
  autoCmd = null,
}) {
  const ramCapMB = profiler.budget.linuxDefaultMB;
  const maxCapMB = profiler.budget.linuxMaxMB;

  const worker = new Worker("/src/apps/linux-worker.js", { type: "module" });
  let proc;
  try {
    proc = workerRegistry.register({
      name: autoCmd ? `linux-${autoCmd}` : "linux-wasm-tty",
      type: "linux",
      memLimitMB: ramCapMB,
      worker,
    });
  } catch (err) {
    worker.terminate();
    osAlert({ title: "Linux Runtime Error", message: err.message });
    return null;
  }

  const term = new Terminal({
    cursorBlink: true,
    fontSize: 13,
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    theme: {
      background: "#0d1117",
      foreground: "#e6edf3",
      cursor: "#60a5fa",
    },
  });
  const fitAddon = new FitAddon();
  term.loadAddon(fitAddon);

  const win = windowManager.createWindow({
    appId: "terminal",
    title: `Terminal (${ramCapMB} MB Cap)`,
    width: 760,
    height: 480,
    onFocus: () => {
      worker.postMessage({ type: "set-fps", fpsCap: 60 });
      try { fitAddon.fit(); } catch {}
    },
    onBlur: () => {
      worker.postMessage({ type: "set-fps", fpsCap: profiler.budget.unfocusedFpsCap });
    },
  });

  win.bodyEl.innerHTML = `
    <div class="term-root">
      <div class="term-toolbar">
        <span class="term-badge">PID ${proc.pid} · 9p Mount</span>
        <div style="display:flex;gap:6px;align-items:center">
          <button class="rf-btn" id="term-boot-v86" style="background:rgba(16,185,129,0.28);border-color:rgba(16,185,129,0.5)">⚡ Boot Linux VM (v86)</button>
          <button class="rf-btn term-quick" data-cmd="neofetch">neofetch</button>
          <button class="rf-btn term-quick" data-cmd="xclock">xclock</button>
          <button class="rf-btn term-quick" data-cmd="xeyes">xeyes</button>
          <button class="rf-btn term-quick" data-cmd="gtk-demo">gtk-demo</button>
          <label class="term-cap-label">
            RAM:
            <select id="term-ram-select">
              ${[128, 256, 512, 768, 1024]
                .filter((v) => v <= maxCapMB)
                .map((v) => `<option value="${v}" ${v === ramCapMB ? "selected" : ""}>${v} MB</option>`)
                .join("")}
            </select>
          </label>
        </div>
      </div>
      <div class="term-body" id="term-mount"></div>
    </div>
  `;

  term.open(win.bodyEl.querySelector("#term-mount"));
  requestAnimationFrame(() => fitAddon.fit());

  const resizeObserver = new ResizeObserver(() => fitAddon.fit());
  resizeObserver.observe(win.bodyEl.querySelector("#term-mount"));

  let x11Window = null;
  let linuxAppRegId = null;
  let v86Emulator = null;
  let v86ScreenWin = null;

  async function bootV86LinuxVM() {
    if (v86Emulator) {
      v86ScreenWin?.focus();
      return;
    }
    term.write("\r\n\x1b[1;33m[v86] Downloading & booting 7.7 MB Linux x86-to-Wasm VM…\x1b[0m\r\n");
    try {
      const mod = await import("/vendor/v86/libv86.mjs");
      const V86 = mod.V86 || mod.default;

      v86ScreenWin = windowManager.createWindow({
        appId: "terminal",
        title: `Linux x86-Wasm VM (${ramCapMB} MB RAM)`,
        width: 740,
        height: 480,
        onClose: () => {
          try { v86Emulator?.destroy(); } catch {}
          v86Emulator = null;
          v86ScreenWin = null;
        },
      });

      const screenDiv = document.createElement("div");
      screenDiv.tabIndex = 0;
      screenDiv.style.cssText = "width:100%;height:100%;background:#000;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;outline:none";
      screenDiv.innerHTML = `<div style="white-space:pre;font:14px monospace;line-height:14px;color:#e2e8f0"></div><canvas style="display:none;max-width:100%;max-height:100%"></canvas>`;
      v86ScreenWin.bodyEl.appendChild(screenDiv);
      screenDiv.addEventListener("click", () => screenDiv.focus());

      v86Emulator = new V86({
        wasm_path: "/vendor/v86/v86.wasm",
        memory_size: Math.min(ramCapMB, 512) * 1024 * 1024,
        vga_memory_size: 8 * 1024 * 1024,
        screen_container: screenDiv,
        bios: { url: "/api/linux/asset/seabios.bin" },
        vga_bios: { url: "/api/linux/asset/vgabios.bin" },
        cdrom: { url: "/api/linux/asset/linux4.iso" },
        autostart: true,
      });

      v86Emulator.add_listener("serial0-output-byte", (byte) => {
        term.write(String.fromCharCode(byte));
      });

      term.write("\x1b[1;32m[v86] Linux kernel booting in VGA Display window!\x1b[0m\r\n");
    } catch (err) {
      term.write(`\r\n\x1b[31m[v86] Boot failed: ${err.message}\x1b[0m\r\n`);
    }
  }

  function openX11Compositor(appTitle = "xclock") {
    if (x11Window) {
      x11Window.setTitle(`Linux App — ${appTitle}`);
      x11Window.focus();
      return;
    }
    linuxAppRegId = appRegistry?.registerRunningLinuxApp(appTitle, "pending") || null;

    x11Window = windowManager.createWindow({
      appId: linuxAppRegId || "terminal",
      title: `Linux App — ${appTitle}`,
      width: 420,
      height: 340,
      onFocus: () => worker.postMessage({ type: "set-fps", fpsCap: 60 }),
      onBlur: () => worker.postMessage({ type: "set-fps", fpsCap: profiler.budget.unfocusedFpsCap }),
      onClose: () => {
        if (linuxAppRegId) appRegistry?.unregisterRunningLinuxApp(linuxAppRegId);
        x11Window = null;
      },
    });

    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 310;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    x11Window.bodyEl.appendChild(canvas);

    if (typeof canvas.transferControlToOffscreen === "function") {
      const offscreen = canvas.transferControlToOffscreen();
      worker.postMessage({ type: "x11-canvas", canvas: offscreen }, [offscreen]);
    }
  }

  term.onData((data) => {
    if (v86Emulator) {
      v86Emulator.serial0_send(data);
    } else {
      worker.postMessage({ type: "tty-in", data });
    }
  });

  worker.onmessage = async (e) => {
    const msg = e.data || {};
    if (msg.type === "tty-out") {
      term.write(msg.data);
    } else if (msg.type === "heap-report") {
      microkernel.updateProcessMemory(proc.pid, msg.usedMB);
    } else if (msg.type === "x11-open") {
      openX11Compositor(msg.app);
    } else if (msg.type === "opfs-rpc") {
      try {
        const result = await opfs.call(msg.method, ...(msg.args || []));
        worker.postMessage({ type: "opfs-reply", id: msg.id, ok: true, result });
      } catch (err) {
        worker.postMessage({ type: "opfs-reply", id: msg.id, ok: false, error: err.message });
      }
    }
  };

  win.bodyEl.querySelector("#term-ram-select").addEventListener("change", (e) => {
    const nextCap = Number(e.target.value);
    proc.memLimitMB = nextCap;
    win.setTitle(`Terminal (${nextCap} MB Cap)`);
    worker.postMessage({ type: "set-ram-cap", ramCapMB: nextCap });
  });

  win.bodyEl.querySelector("#term-boot-v86").addEventListener("click", bootV86LinuxVM);

  win.bodyEl.querySelectorAll(".term-quick").forEach((btn) => {
    btn.addEventListener("click", () => {
      worker.postMessage({ type: "tty-in", data: `${btn.dataset.cmd}\r` });
    });
  });

  worker.postMessage({
    type: "init",
    ramCapMB,
    fpsCap: profiler.budget.unfocusedFpsCap,
    autoCmd,
  });

  win.onClose = () => {
    resizeObserver.disconnect();
    term.dispose();
    if (v86Emulator) {
      try { v86Emulator.destroy(); } catch {}
    }
    if (v86ScreenWin) v86ScreenWin.close();
    if (x11Window) x11Window.close();
    if (linuxAppRegId) appRegistry?.unregisterRunningLinuxApp(linuxAppRegId);
    workerRegistry.terminate(proc.pid);
  };

  return win;
}
