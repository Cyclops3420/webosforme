/**
 * Microkernel: Loads `/assets/kernel.wasm` and manages process PIDs,
 * global Wasm memory budgeting, and kernel scheduler ticks.
 */
export class Microkernel {
  constructor(profiler) {
    this.profiler = profiler;
    this.instance = null;
    this.exports = null;
    this.processes = new Map();
    this.tickTimer = null;
  }

  async boot() {
    const response = await fetch("/assets/kernel.wasm");
    if (!response.ok) {
      throw new Error(`Failed to fetch kernel.wasm: ${response.status}`);
    }
    const bytes = await response.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes);
    this.instance = instance;
    this.exports = instance.exports;

    const budgetMB = this.profiler.budget.totalWasmBudgetMB;
    this.exports.k_init(budgetMB);

    // Kernel heartbeat tick (low frequency in performance mode)
    const interval = this.profiler.mode === "performance" ? 1000 : 250;
    this.tickTimer = setInterval(() => {
      this.exports.k_tick();
    }, interval);

    return {
      budgetMB: this.exports.k_get_budget_mb(),
      isolated: self.crossOriginIsolated === true,
      sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
    };
  }

  allocProcess({ name, type = "app", memLimitMB = 32 }) {
    if (!this.exports) throw new Error("Microkernel not booted");
    const pid = this.exports.k_alloc_pid(Math.max(1, Math.round(memLimitMB)));
    if (pid < 0) {
      throw new Error(
        `Kernel OOM: Cannot allocate ${memLimitMB} MB for ${name} (used ${this.getUsedMB()}/${this.getBudgetMB()} MB)`
      );
    }
    const proc = {
      pid,
      name,
      type,
      memLimitMB,
      memUsedMB: Math.min(memLimitMB, Math.max(4, Math.round(memLimitMB * 0.35))),
      startedAt: Date.now(),
      state: "running",
    };
    this.processes.set(pid, proc);
    return proc;
  }

  updateProcessMemory(pid, memUsedMB) {
    const proc = this.processes.get(pid);
    if (proc) {
      proc.memUsedMB = Math.min(proc.memLimitMB, Math.max(1, Math.round(memUsedMB)));
    }
  }

  setProcessState(pid, state) {
    const proc = this.processes.get(pid);
    if (proc) proc.state = state;
  }

  freeProcess(pid) {
    if (!this.exports || !pid) return false;
    const freed = this.exports.k_free_pid(pid) === 1;
    this.processes.delete(pid);
    return freed;
  }

  getUsedMB() {
    return this.exports ? this.exports.k_get_used_mb() : 0;
  }

  getBudgetMB() {
    return this.exports ? this.exports.k_get_budget_mb() : this.profiler.budget.totalWasmBudgetMB;
  }

  listProcesses() {
    return Array.from(this.processes.values());
  }
}
