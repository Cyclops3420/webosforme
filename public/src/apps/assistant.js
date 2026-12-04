/**
 * WebOS Assistant App
 * - Embeds Gemini, Claude, or ChatGPT via Scramjet so users can log in & use native UIs
 * - Includes "Grant OS Access (Agent Mode)" toggle to switch to autonomous OS task execution
 * - Spins off parallel subagents, controls mouse/keyboard/browser/OPFS/apps
 * - Displays a hideable Agent Progress Overlay (hidden from the agent via data-agent-ignore="true")
 * - Includes an instant "Stop Task" abort button
 */

const PROVIDERS = [
  { id: "native", name: "Native AI", url: null, color: "#8b5cf6" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com", color: "#3b82f6" },
  { id: "claude", name: "Claude", url: "https://claude.ai", color: "#d97706" },
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com", color: "#10b981" },
];

export function openAssistant({ windowManager, opfs, appRegistry, workerRegistry, onLaunch }) {
  let activeProvider = PROVIDERS[0];
  let osAccessGranted = false;
  let runningAbort = null;
  let overlayEl = null;
  let showOverlayPill = null;
  let overlayHidden = false;

  const win = windowManager.createWindow({
    appId: "assistant",
    title: "Assistant — Gemini",
    width: 980,
    height: 660,
  });

  win.bodyEl.innerHTML = `
    <div class="ast-root">
      <div class="ast-topbar">
        <div class="ast-providers">
          ${PROVIDERS.map(
            (p, i) => `<button class="ast-prov-btn${i === 0 ? " active" : ""}" data-prov="${p.id}">${p.name}</button>`
          ).join("")}
        </div>
        <div class="ast-controls">
          <button class="rf-btn" id="ast-open-br">↗ Open in Browser</button>
          <button class="rf-btn ast-reload-btn" id="ast-reload">↻ Reload</button>
          <button class="ast-access-btn" id="ast-grant-btn">🔓 Grant OS Access (Agent Mode)</button>
        </div>
      </div>

      <div class="ast-agent-bar hidden" id="ast-agent-bar">
        <input type="text" class="ast-task-input" id="ast-task-input" placeholder="Give the Assistant an OS or Browser task (e.g. 'Create folder /Desktop/Research, open Browser to duckduckgo.com, and launch xclock')…" />
        <button class="ast-run-btn" id="ast-run-btn">Run Task</button>
        <button class="ast-stop-btn hidden" id="ast-stop-btn">■ Stop Task</button>
      </div>

      <div class="ast-stage">
        <div class="ast-native-chat" id="ast-native-chat">
          <div class="ast-chat-msgs" id="ast-chat-msgs">
            <div class="ast-chat-msg bot">Hello! I'm WebOS Native AI. Ask me anything, or toggle <strong>Grant OS Access (Agent Mode)</strong> above to let me automate files, apps, and the browser!</div>
          </div>
          <div class="ast-chat-input-row">
            <input type="text" id="ast-chat-in" class="ast-task-input" placeholder="Message WebOS Native AI…" />
            <button class="ast-run-btn" id="ast-chat-send">Send</button>
          </div>
        </div>
        <iframe class="ast-frame hidden" id="ast-frame" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"></iframe>
        <div class="ast-agent-console hidden" id="ast-agent-console">
          <div class="ast-console-hdr">
            <strong>Autonomous OS Agent Console</strong>
            <span class="set-muted">Full Mouse, Keyboard, Browser & Subagent Access Active</span>
          </div>
          <div class="ast-log" id="ast-log"></div>
        </div>
      </div>
    </div>
  `;

  const frameEl = win.bodyEl.querySelector("#ast-frame");
  const nativeChatEl = win.bodyEl.querySelector("#ast-native-chat");
  const chatMsgsEl = win.bodyEl.querySelector("#ast-chat-msgs");
  const chatInEl = win.bodyEl.querySelector("#ast-chat-in");
  const chatSendBtn = win.bodyEl.querySelector("#ast-chat-send");
  const grantBtn = win.bodyEl.querySelector("#ast-grant-btn");
  const agentBar = win.bodyEl.querySelector("#ast-agent-bar");
  const agentConsole = win.bodyEl.querySelector("#ast-agent-console");
  const taskInput = win.bodyEl.querySelector("#ast-task-input");
  const runBtn = win.bodyEl.querySelector("#ast-run-btn");
  const stopBtn = win.bodyEl.querySelector("#ast-stop-btn");
  const logEl = win.bodyEl.querySelector("#ast-log");
  const chatHistory = [];

  async function sendNativeChat() {
    const txt = chatInEl.value.trim();
    if (!txt) return;
    chatInEl.value = "";
    chatHistory.push({ role: "user", content: txt });
    const uDiv = document.createElement("div");
    uDiv.className = "ast-chat-msg user";
    uDiv.textContent = txt;
    chatMsgsEl.appendChild(uDiv);

    const bDiv = document.createElement("div");
    bDiv.className = "ast-chat-msg bot";
    bDiv.textContent = "Thinking…";
    chatMsgsEl.appendChild(bDiv);
    chatMsgsEl.scrollTop = chatMsgsEl.scrollHeight;

    try {
      const r = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: chatHistory }),
      });
      const json = await r.json();
      const reply = json.reply || json.error || "No response";
      chatHistory.push({ role: "assistant", content: reply });
      bDiv.textContent = reply;
    } catch (err) {
      bDiv.textContent = `Error: ${err.message}`;
    }
    chatMsgsEl.scrollTop = chatMsgsEl.scrollHeight;
  }

  chatSendBtn.addEventListener("click", sendNativeChat);
  chatInEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") sendNativeChat();
  });

  async function ensureSw() {
    if (!("serviceWorker" in navigator)) return;
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((r) => {
        const t = setTimeout(r, 1200);
        navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(t); r(); }, { once: true });
      });
    }
  }

  async function loadProvider(prov) {
    activeProvider = prov;
    win.bodyEl.querySelectorAll(".ast-prov-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.prov === prov.id);
    });
    win.setTitle(`Assistant — ${prov.name}${osAccessGranted ? " (Agent Mode)" : ""}`);
    if (!prov.url) {
      frameEl.classList.add("hidden");
      nativeChatEl.classList.toggle("hidden", osAccessGranted);
      return;
    }
    nativeChatEl.classList.add("hidden");
    frameEl.classList.toggle("hidden", osAccessGranted);
    await ensureSw();
    frameEl.src = `/scramjet/${encodeURIComponent(prov.url)}`;
  }

  function appendLog(msg, kind = "info") {
    const row = document.createElement("div");
    row.className = `ast-log-row ${kind}`;
    row.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    logEl.appendChild(row);
    logEl.scrollTop = logEl.scrollHeight;
  }

  // --- Agent Progress Overlay (Hidden from Agent DOM/Screen Capture) ---
  function ensureOverlay() {
    if (overlayEl) return;
    overlayEl = document.createElement("div");
    overlayEl.className = "ast-overlay";
    overlayEl.dataset.agentIgnore = "true";
    overlayEl.setAttribute("aria-hidden", "true");
    overlayEl.innerHTML = `
      <div class="ast-ov-hdr">
        <span>🤖 Assistant Agent</span>
        <div style="display:flex;gap:6px">
          <button class="rf-btn" id="ast-ov-hide">Hide</button>
          <button class="am-kill-btn" id="ast-ov-stop">Stop Task</button>
        </div>
      </div>
      <div class="ast-ov-think" id="ast-ov-think">Idle</div>
      <div class="ast-ov-steps" id="ast-ov-steps"></div>
      <div class="ast-ov-subs" id="ast-ov-subs"></div>
    `;
    document.body.appendChild(overlayEl);

    showOverlayPill = document.createElement("button");
    showOverlayPill.className = "ast-ov-pill hidden";
    showOverlayPill.dataset.agentIgnore = "true";
    showOverlayPill.textContent = "🤖 Show Agent Progress";
    document.body.appendChild(showOverlayPill);

    overlayEl.querySelector("#ast-ov-hide").addEventListener("click", () => {
      overlayHidden = true;
      overlayEl.classList.add("hidden");
      showOverlayPill.classList.remove("hidden");
    });
    showOverlayPill.addEventListener("click", () => {
      overlayHidden = false;
      showOverlayPill.classList.add("hidden");
      overlayEl.classList.remove("hidden");
    });
    overlayEl.querySelector("#ast-ov-stop").addEventListener("click", () => stopTask());
  }

  function updateOverlay({ thinking, steps, subagents }) {
    ensureOverlay();
    if (!overlayHidden) overlayEl.classList.remove("hidden");
    if (thinking !== undefined) overlayEl.querySelector("#ast-ov-think").textContent = thinking;
    if (steps) {
      overlayEl.querySelector("#ast-ov-steps").innerHTML = steps
        .map((s) => `<div class="ast-ov-step ${s.status}">${s.status === "done" ? "✓" : s.status === "active" ? "▶" : "○"} ${s.label}</div>`)
        .join("");
    }
    if (subagents) {
      overlayEl.querySelector("#ast-ov-subs").innerHTML = subagents.length
        ? `<div class="set-muted" style="margin-top:6px">Subagents (${subagents.length})</div>` +
          subagents.map((sa) => `<div class="ast-ov-sub">⚡ ${sa.name}: ${sa.status}</div>`).join("")
        : "";
    }
  }

  function removeOverlay() {
    overlayEl?.remove();
    showOverlayPill?.remove();
    overlayEl = null;
    showOverlayPill = null;
  }

  // --- Full Mouse / Keyboard / Browser / Subagent OS Primitives ---
  async function moveMouseAndClick(selectorOrEl) {
    const el = typeof selectorOrEl === "string" ? document.querySelector(selectorOrEl) : selectorOrEl;
    if (!el || el.closest?.("[data-agent-ignore='true']")) return false;
    const rect = el.getBoundingClientRect();
    let cursor = document.getElementById("agent-virtual-cursor");
    if (!cursor) {
      cursor = document.createElement("div");
      cursor.id = "agent-virtual-cursor";
      cursor.dataset.agentIgnore = "true";
      cursor.textContent = "➤";
      document.body.appendChild(cursor);
    }
    cursor.style.left = `${rect.left + rect.width / 2}px`;
    cursor.style.top = `${rect.top + rect.height / 2}px`;
    await new Promise((r) => setTimeout(r, 220));
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return true;
  }

  function readVisibleOSState() {
    // Explicitly excludes any element marked data-agent-ignore="true" (the overlay!)
    const windows = Array.from(document.querySelectorAll(".os-window:not([data-agent-ignore='true'])")).map((w) => ({
      appId: w.dataset.appId,
      title: w.querySelector(".os-titlebar-title")?.textContent || "",
    }));
    return { windows };
  }

  function spawnSubagent(name, fn, signal) {
    const subProc = workerRegistry.register({ name: `subagent-${name}`, type: "subagent", memLimitMB: 16 });
    const entry = { name, pid: subProc.pid, status: "running" };
    const promise = (async () => {
      try {
        if (signal.aborted) throw new Error("Aborted");
        const res = await fn();
        entry.status = "done";
        return res;
      } catch (err) {
        entry.status = signal.aborted ? "stopped" : `error: ${err.message}`;
        throw err;
      } finally {
        workerRegistry.terminate(subProc.pid);
      }
    })();
    return { entry, promise };
  }

  function stopTask() {
    if (runningAbort) {
      runningAbort.abort();
      runningAbort = null;
      appendLog("Task stopped by user.", "warn");
      updateOverlay({ thinking: "Stopped by user." });
      stopBtn.classList.add("hidden");
      runBtn.disabled = false;
      document.getElementById("agent-virtual-cursor")?.remove();
    }
  }

  async function planWithLLM(taskText, osState) {
    try {
      const appIds = appRegistry.getAllApps().map((a) => `${a.id} (${a.name})`).join(", ");
      const sysPrompt =
        `You are the WebOS Autonomous OS Agent. Convert the user's task into a JSON array of actions.\n` +
        `Available apps: ${appIds}\n` +
        `Open windows: ${JSON.stringify(osState.windows)}\n` +
        `Allowed tools:\n` +
        `- {"tool":"mkdir","path":"/Desktop/Name"}\n` +
        `- {"tool":"write_file","path":"/Documents/file.md","content":"..."}\n` +
        `- {"tool":"launch_app","appId":"..."}\n` +
        `- {"tool":"open_url","url":"https://..."}\n` +
        `- {"tool":"run_terminal","cmd":"..."}\n` +
        `- {"tool":"spawn_subagent","name":"worker1","path":"/Desktop/file.txt","content":"..."}\n` +
        `- {"tool":"summary","text":"..."}\n` +
        `Return ONLY a valid JSON array, no markdown.`;

      const r = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [
            { role: "system", content: sysPrompt },
            { role: "user", content: taskText },
          ],
        }),
      });
      if (!r.ok) return null;
      const json = await r.json();
      const raw = (json.reply || "").replace(/```json|```/g, "").trim();
      const match = raw.match(/\[[\s\S]*\]/);
      if (match) return JSON.parse(match[0]);
    } catch {
      // fall back to deterministic planner
    }
    return null;
  }

  async function runAgentTask(taskText) {
    if (!taskText.trim()) return;
    runningAbort = new AbortController();
    const { signal } = runningAbort;
    runBtn.disabled = true;
    stopBtn.classList.remove("hidden");

    const lower = taskText.toLowerCase();
    const subagents = [];
    const state = readVisibleOSState();

    appendLog(`Planning task with OS Agent: "${taskText}"`);
    updateOverlay({
      thinking: `Planning "${taskText}"…`,
      steps: [{ label: "Analyzing OS state & building action plan", status: "active" }],
      subagents,
    });

    let plan = await planWithLLM(taskText, state);
    if (!Array.isArray(plan) || plan.length === 0) {
      plan = [];
      if (/folder|mkdir|desktop|file|note|report|write/i.test(lower)) {
        const fm = taskText.match(/(\/(?:Desktop|Home|Documents|Downloads|ArtCraft)\/[A-Za-z0-9_.-]+)/);
        plan.push({ tool: "mkdir", path: fm ? fm[1] : "/Desktop/AgentWorkspace" });
        plan.push({
          tool: "write_file",
          path: `${fm ? fm[1] : "/Desktop/AgentWorkspace"}/task-notes.md`,
          content: `# Agent Task\n\n${taskText}\n`,
        });
      }
      if (/browser|open|search|google|duckduckgo|wiki|web/i.test(lower)) {
        const um = taskText.match(/https?:\/\/[^\s]+|[a-z0-9-]+\.(com|org|net|io)/i);
        plan.push({ tool: "open_url", url: um ? um[0] : "https://duckduckgo.com" });
      }
      if (/youtube/i.test(lower)) plan.push({ tool: "launch_app", appId: "wasm-youtube" });
      if (/spotify/i.test(lower)) plan.push({ tool: "launch_app", appId: "wasm-spotify" });
      if (/calc/i.test(lower)) plan.push({ tool: "launch_app", appId: "wasm-calc" });
      if (/2048/i.test(lower)) plan.push({ tool: "launch_app", appId: "wasm-2048" });
      if (/terminal|linux|neofetch/i.test(lower)) plan.push({ tool: "run_terminal", cmd: "neofetch" });
      if (/settings/i.test(lower)) plan.push({ tool: "launch_app", appId: "settings" });
      if (plan.length === 0) {
        plan.push({ tool: "write_file", path: "/Documents/Assistant-Summary.md", content: `# Summary\n\n${taskText}\n` });
        plan.push({ tool: "launch_app", appId: "preview" });
      }
    }

    const steps = plan.map((a) => ({ label: `${a.tool}: ${a.path || a.appId || a.url || a.cmd || a.text || ""}`, status: "pending" }));
    updateOverlay({ thinking: `Executing ${plan.length} action(s)…`, steps, subagents });

    try {
      for (let i = 0; i < plan.length; i++) {
        if (signal.aborted) break;
        const act = plan[i];
        steps[i].status = "active";
        updateOverlay({ thinking: steps[i].label, steps, subagents });

        if (act.tool === "mkdir" && act.path) {
          await opfs.mkdir(act.path);
          appendLog(`Created directory ${act.path}`);
        } else if (act.tool === "write_file" && act.path) {
          await opfs.write(act.path, act.content || "");
          appendLog(`Wrote file ${act.path}`);
        } else if (act.tool === "launch_app" && act.appId) {
          const aliasMap = {
            calculator: "wasm-calc",
            calc: "wasm-calc",
            youtube: "wasm-youtube",
            spotify: "wasm-spotify",
            notes: "wasm-notes",
            paint: "wasm-paint",
            "2048": "wasm-2048",
          };
          const rawId = String(act.appId).toLowerCase().trim();
          const resolvedId =
            aliasMap[rawId] ||
            appRegistry.getAllApps().find((a) => a.id.toLowerCase() === rawId || a.name.toLowerCase() === rawId)?.id ||
            act.appId;
          await moveMouseAndClick(`.dock-item[data-app-id='${resolvedId}']`);
          onLaunch(resolvedId);
          appendLog(`Launched app ${resolvedId}`);
        } else if (act.tool === "open_url" && act.url) {
          onLaunch("browser", { url: act.url });
          appendLog(`Opened Browser to ${act.url}`);
        } else if (act.tool === "run_terminal" && act.cmd) {
          onLaunch("terminal", { autoCmd: act.cmd });
          appendLog(`Ran terminal command: ${act.cmd}`);
        } else if (act.tool === "spawn_subagent") {
          const sa = spawnSubagent(
            act.name || "worker",
            async () => {
              if (act.path) await opfs.write(act.path, act.content || `Subagent output for ${taskText}`);
            },
            signal
          );
          subagents.push(sa.entry);
          updateOverlay({ subagents });
          await sa.promise;
          appendLog(`Subagent ${sa.entry.name} completed.`);
        } else if (act.tool === "summary" && act.text) {
          appendLog(`Summary: ${act.text}`, "ok");
        }

        await new Promise((r) => setTimeout(r, 250));
        steps[i].status = "done";
        updateOverlay({ steps, subagents });
      }

      if (!signal.aborted) {
        updateOverlay({ thinking: "Task completed cleanly.", steps, subagents });
        appendLog("Task completed.", "ok");
      }
    } catch (err) {
      if (!signal.aborted) {
        appendLog(`Task error: ${err.message}`, "err");
        updateOverlay({ thinking: `Error: ${err.message}`, steps, subagents });
      }
    } finally {
      runningAbort = null;
      stopBtn.classList.add("hidden");
      runBtn.disabled = false;
      document.getElementById("agent-virtual-cursor")?.remove();
    }
  }

  win.bodyEl.querySelectorAll(".ast-prov-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const p = PROVIDERS.find((x) => x.id === b.dataset.prov);
      if (p) loadProvider(p);
    });
  });

  win.bodyEl.querySelector("#ast-open-br").addEventListener("click", () => {
    onLaunch("browser", { url: activeProvider.url });
  });
  win.bodyEl.querySelector("#ast-reload").addEventListener("click", () => loadProvider(activeProvider));

  grantBtn.addEventListener("click", () => {
    osAccessGranted = !osAccessGranted;
    grantBtn.classList.toggle("active", osAccessGranted);
    grantBtn.textContent = osAccessGranted ? "🛡️ OS Access Active (Agent Mode)" : "🔓 Grant OS Access (Agent Mode)";
    agentBar.classList.toggle("hidden", !osAccessGranted);
    agentConsole.classList.toggle("hidden", !osAccessGranted);
    if (activeProvider.url) {
      frameEl.classList.toggle("hidden", osAccessGranted);
      nativeChatEl.classList.add("hidden");
    } else {
      nativeChatEl.classList.toggle("hidden", osAccessGranted);
      frameEl.classList.add("hidden");
    }
    win.setTitle(`Assistant — ${activeProvider.name}${osAccessGranted ? " (Agent Mode)" : ""}`);
    if (osAccessGranted) {
      taskInput.focus();
    } else {
      stopTask();
      removeOverlay();
    }
  });

  runBtn.addEventListener("click", () => runAgentTask(taskInput.value));
  stopBtn.addEventListener("click", stopTask);
  taskInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") runAgentTask(taskInput.value);
  });

  win.onClose = () => {
    stopTask();
    removeOverlay();
    frameEl.src = "about:blank";
  };

  loadProvider(activeProvider);
  return win;
}
