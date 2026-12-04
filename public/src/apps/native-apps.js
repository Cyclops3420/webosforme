import { osAlert, osPrompt } from "../ui/modal.js";

/**
 * Playable Native WebOS Applications:
 * - 2048 (wasm-2048)
 * - Studio Paint (wasm-paint)
 * - Calculator (wasm-calc)
 * - Notes / TextEdit (wasm-notes)
 */

export function open2048({ windowManager }) {
  const win = windowManager.createWindow({
    appId: "wasm-2048",
    title: "2048",
    width: 380,
    height: 460,
  });

  let board = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  let score = 0;

  function spawn() {
    const empty = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (board[r][c] === 0) empty.push([r, c]);
    if (empty.length === 0) return;
    const [r, c] = empty[Math.floor(Math.random() * empty.length)];
    board[r][c] = Math.random() < 0.9 ? 2 : 4;
  }

  function slide(row) {
    const arr = row.filter(Boolean);
    for (let i = 0; i < arr.length - 1; i++) {
      if (arr[i] === arr[i + 1]) {
        arr[i] *= 2;
        score += arr[i];
        arr[i + 1] = 0;
      }
    }
    const res = arr.filter(Boolean);
    while (res.length < 4) res.push(0);
    return res;
  }

  function move(dir) {
    const prev = JSON.stringify(board);
    if (dir === "left") board = board.map(slide);
    else if (dir === "right") board = board.map((r) => slide([...r].reverse()).reverse());
    else if (dir === "up") {
      for (let c = 0; c < 4; c++) {
        const col = slide([board[0][c], board[1][c], board[2][c], board[3][c]]);
        for (let r = 0; r < 4; r++) board[r][c] = col[r];
      }
    } else if (dir === "down") {
      for (let c = 0; c < 4; c++) {
        const col = slide([board[3][c], board[2][c], board[1][c], board[0][c]]).reverse();
        for (let r = 0; r < 4; r++) board[r][c] = col[r];
      }
    }
    if (JSON.stringify(board) !== prev) spawn();
    render();
  }

  const colors = {
    0: "rgba(255,255,255,0.06)",
    2: "#334155",
    4: "#475569",
    8: "#d97706",
    16: "#ea580c",
    32: "#dc2626",
    64: "#e11d48",
    128: "#2563eb",
    256: "#4f46e5",
    512: "#7c3aed",
    1024: "#059669",
    2048: "#10b981",
  };

  win.bodyEl.innerHTML = `
    <div style="padding:14px;display:flex;flex-direction:column;gap:12px;height:100%;align-items:center">
      <div style="width:100%;display:flex;justify-content:space-between;align-items:center">
        <strong>Score: <span id="g2048-score">0</span></strong>
        <button class="rf-btn" id="g2048-reset">New Game</button>
      </div>
      <div id="g2048-grid" style="display:grid;grid-template-columns:repeat(4,74px);gap:8px;background:rgba(0,0,0,.3);padding:10px;border-radius:12px"></div>
      <div class="set-muted">Use Arrow Keys or WASD</div>
    </div>
  `;

  const gridEl = win.bodyEl.querySelector("#g2048-grid");
  const scoreEl = win.bodyEl.querySelector("#g2048-score");

  function render() {
    scoreEl.textContent = String(score);
    gridEl.innerHTML = "";
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const val = board[r][c];
        const cell = document.createElement("div");
        cell.style.cssText = `width:74px;height:74px;border-radius:8px;display:grid;place-items:center;font-weight:700;font-size:${val >= 100 ? 20 : 24}px;background:${colors[val] || "#0d9488"};color:#fff`;
        cell.textContent = val ? String(val) : "";
        gridEl.appendChild(cell);
      }
    }
  }

  const onKey = (e) => {
    if (!win.el.classList.contains("focused")) return;
    if (e.key === "ArrowLeft" || e.key === "a") move("left");
    else if (e.key === "ArrowRight" || e.key === "d") move("right");
    else if (e.key === "ArrowUp" || e.key === "w") move("up");
    else if (e.key === "ArrowDown" || e.key === "s") move("down");
  };
  window.addEventListener("keydown", onKey);
  win.onClose = () => window.removeEventListener("keydown", onKey);

  win.bodyEl.querySelector("#g2048-reset").addEventListener("click", () => {
    board = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    score = 0;
    spawn();
    spawn();
    render();
  });

  spawn();
  spawn();
  render();
  return win;
}

export function openStudioPaint({ windowManager, opfs }) {
  const win = windowManager.createWindow({
    appId: "wasm-paint",
    title: "Studio Paint",
    width: 720,
    height: 520,
  });

  win.bodyEl.innerHTML = `
    <div style="height:100%;display:flex;flex-direction:column;padding:10px;gap:8px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <label style="font-size:12px">Color <input type="color" id="pt-color" value="#60a5fa" /></label>
        <label style="font-size:12px">Size <input type="range" id="pt-size" min="1" max="28" value="4" /></label>
        <button class="rf-btn" id="pt-eraser">Eraser</button>
        <button class="rf-btn" id="pt-clear">Clear</button>
        <button class="rf-btn" id="pt-save">Save to /Documents</button>
      </div>
      <canvas id="pt-canvas" width="680" height="410" style="flex:1;background:#0f172a;border-radius:10px;border:1px solid rgba(255,255,255,.14);cursor:crosshair"></canvas>
    </div>
  `;

  const c = win.bodyEl.querySelector("#pt-canvas");
  const ctx = c.getContext("2d");
  const colorEl = win.bodyEl.querySelector("#pt-color");
  const sizeEl = win.bodyEl.querySelector("#pt-size");
  let erasing = false;
  let drawing = false;

  c.addEventListener("pointerdown", (e) => {
    drawing = true;
    const r = c.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height);
  });
  c.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const r = c.getBoundingClientRect();
    ctx.strokeStyle = erasing ? "#0f172a" : colorEl.value;
    ctx.lineWidth = Number(sizeEl.value);
    ctx.lineCap = "round";
    ctx.lineTo(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height);
    ctx.stroke();
  });
  window.addEventListener("pointerup", () => { drawing = false; });

  win.bodyEl.querySelector("#pt-eraser").addEventListener("click", (e) => {
    erasing = !erasing;
    e.currentTarget.textContent = erasing ? "Brush" : "Eraser";
  });
  win.bodyEl.querySelector("#pt-clear").addEventListener("click", () => ctx.clearRect(0, 0, c.width, c.height));
  win.bodyEl.querySelector("#pt-save").addEventListener("click", async () => {
    const name = await osPrompt({ title: "Save Artwork", defaultValue: `sketch-${Date.now()}.png` });
    if (!name) return;
    c.toBlob(async (blob) => {
      if (!blob) return;
      await opfs.write(`/Documents/${name.trim()}`, new Uint8Array(await blob.arrayBuffer()));
      await osAlert({ title: "Saved", message: `Saved to /Documents/${name.trim()}` });
    });
  });

  return win;
}

export function openCalculator({ windowManager }) {
  const win = windowManager.createWindow({
    appId: "wasm-calc",
    title: "Calculator",
    width: 280,
    height: 390,
  });

  let expr = "0";
  win.bodyEl.innerHTML = `
    <div style="height:100%;display:flex;flex-direction:column;padding:12px;gap:10px;background:#111827">
      <div id="calc-disp" style="font-size:32px;text-align:right;padding:14px 10px;background:rgba(255,255,255,.06);border-radius:10px;overflow:hidden;font-variant-numeric:tabular-nums">0</div>
      <div id="calc-keys" style="flex:1;display:grid;grid-template-columns:repeat(4,1fr);gap:8px"></div>
    </div>
  `;

  const disp = win.bodyEl.querySelector("#calc-disp");
  const keysEl = win.bodyEl.querySelector("#calc-keys");
  const keys = ["AC", "+/-", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "-", "1", "2", "3", "+", "0", ".", "="];

  keys.forEach((k) => {
    const b = document.createElement("button");
    b.className = "rf-btn";
    b.textContent = k;
    b.style.fontSize = "16px";
    b.style.fontWeight = "600";
    if (k === "0") b.style.gridColumn = "span 2";
    if (["÷", "×", "-", "+", "="].includes(k)) b.style.background = "#f59e0b";
    b.addEventListener("click", () => {
      if (k === "AC") expr = "0";
      else if (k === "+/-") expr = expr.startsWith("-") ? expr.slice(1) : `-${expr}`;
      else if (k === "=") {
        try {
          const js = expr.replace(/×/g, "*").replace(/÷/g, "/");
          expr = String(Function(`"use strict"; return (${js})`)());
        } catch {
          expr = "Error";
        }
      } else {
        expr = expr === "0" || expr === "Error" ? k : expr + k;
      }
      disp.textContent = expr;
    });
    keysEl.appendChild(b);
  });

  return win;
}

export function openNotes({ windowManager, opfs }) {
  const win = windowManager.createWindow({
    appId: "wasm-notes",
    title: "Notes",
    width: 620,
    height: 460,
  });

  win.bodyEl.innerHTML = `
    <div style="height:100%;display:flex;flex-direction:column">
      <div style="display:flex;justify-content:space-between;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.1)">
        <input type="text" id="notes-name" class="set-input" value="/Documents/Untitled.md" style="width:260px" />
        <button class="rf-btn" id="notes-save">Save to Storage</button>
      </div>
      <textarea id="notes-area" style="flex:1;background:transparent;border:none;color:#f8fafc;padding:14px;font-size:13.5px;outline:none;resize:none;user-select:text" placeholder="Write Markdown or plain text…"></textarea>
    </div>
  `;

  win.bodyEl.querySelector("#notes-save").addEventListener("click", async () => {
    const p = win.bodyEl.querySelector("#notes-name").value.trim() || "/Documents/Untitled.md";
    const text = win.bodyEl.querySelector("#notes-area").value;
    await opfs.write(p, text);
    await osAlert({ title: "Note Saved", message: `Saved to ${p}` });
  });

  return win;
}
