/**
 * Activity Monitor: Shows live per-process Wasm heap usage, the SystemProfiler
 * 35% global memory budget, Linux RAM ceiling controls, and an instant
 * "Force Quit" kill switch calling workerRegistry.terminate(pid).
 */
export function openActivityMonitor({ windowManager, microkernel, workerRegistry, profiler }) {
  const win = windowManager.createWindow({
    appId: "activity",
    title: "Activity Monitor",
    width: 680,
    height: 460,
  });

  win.bodyEl.innerHTML = `
    <div class="am-root">
      <div class="am-summary">
        <div class="am-stat">
          <div class="am-stat-label">Profile Mode</div>
          <div class="am-stat-val" id="am-mode"></div>
        </div>
        <div class="am-stat">
          <div class="am-stat-label">Wasm Memory Budget (35% RAM)</div>
          <div class="am-stat-val" id="am-budget"></div>
        </div>
        <div class="am-stat">
          <div class="am-stat-label">Hardware</div>
          <div class="am-stat-val" id="am-hw"></div>
        </div>
      </div>
      <div class="am-bar-wrap">
        <div class="am-bar-fill" id="am-bar-fill"></div>
      </div>
      <div class="am-table-wrap">
        <table class="am-table">
          <thead>
            <tr>
              <th>PID</th>
              <th>Process</th>
              <th>Type</th>
              <th>State</th>
              <th>Wasm Heap / Cap</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="am-tbody"></tbody>
        </table>
      </div>
    </div>
  `;

  const modeEl = win.bodyEl.querySelector("#am-mode");
  const budgetEl = win.bodyEl.querySelector("#am-budget");
  const hwEl = win.bodyEl.querySelector("#am-hw");
  const barFill = win.bodyEl.querySelector("#am-bar-fill");
  const tbody = win.bodyEl.querySelector("#am-tbody");

  function render() {
    const used = microkernel.getUsedMB();
    const budget = microkernel.getBudgetMB();
    const pct = budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 0;

    modeEl.textContent = profiler.mode === "performance" ? "Performance (Chromebook)" : "Full Fidelity";
    budgetEl.textContent = `${used} MB / ${budget} MB (${pct}%)`;
    hwEl.textContent = `${profiler.telemetry.deviceMemoryGB} GB RAM · ${profiler.telemetry.cores} cores · GPU ${profiler.telemetry.gpu.tier}`;
    barFill.style.width = `${pct}%`;
    barFill.style.background = pct > 80 ? "#ef4444" : pct > 55 ? "#f59e0b" : "#10b981";

    const procs = microkernel.listProcesses();
    tbody.innerHTML = "";
    for (const p of procs) {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${p.pid}</td>
        <td><strong>${p.name}</strong></td>
        <td>${p.type}</td>
        <td><span class="am-state ${p.state}">${p.state}</span></td>
        <td>${p.memUsedMB} / ${p.memLimitMB} MB</td>
        <td>
          ${
            p.name === "opfs-daemon"
              ? `<span class="am-protected">System</span>`
              : `<button class="am-kill-btn" data-pid="${p.pid}">Force Quit</button>`
          }
        </td>
      `;
      tbody.appendChild(tr);
    }

    tbody.querySelectorAll(".am-kill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = Number(btn.dataset.pid);
        workerRegistry.terminate(pid);
        render();
      });
    });
  }

  render();
  const timer = setInterval(render, 1000);
  win.onClose = () => clearInterval(timer);
  return win;
}
