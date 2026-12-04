/**
 * WorkerRegistry: Enforces strict worker termination (`worker.terminate()`)
 * whenever an app, Scramjet tab, or Linux process closes so V8/SpiderMonkey
 * reclaims Wasm linear memory pages cleanly without tab crashes.
 */
export class WorkerRegistry {
  constructor(microkernel) {
    this.microkernel = microkernel;
    this.entries = new Map(); // pid -> { worker, onTerminate, proc }
  }

  register({ name, type = "worker", memLimitMB = 64, worker = null, onTerminate = null }) {
    const proc = this.microkernel.allocProcess({ name, type, memLimitMB });
    this.entries.set(proc.pid, { worker, onTerminate, proc });
    return proc;
  }

  attachWorker(pid, worker) {
    const entry = this.entries.get(pid);
    if (entry) {
      entry.worker = worker;
    }
  }

  terminate(pid) {
    const entry = this.entries.get(pid);
    if (!entry) return false;

    if (typeof entry.onTerminate === "function") {
      try {
        entry.onTerminate();
      } catch {
        // Ignore cleanup errors during forced termination
      }
    }

    if (entry.worker && typeof entry.worker.terminate === "function") {
      entry.worker.terminate();
    }

    this.entries.delete(pid);
    this.microkernel.freeProcess(pid);
    return true;
  }

  terminateAll() {
    for (const pid of Array.from(this.entries.keys())) {
      this.terminate(pid);
    }
  }
}
