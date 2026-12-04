/**
 * SystemProfiler: Hardware telemetry auto-tuner at boot.
 * Inspects navigator.deviceMemory, navigator.hardwareConcurrency, and WebGL GPU tier
 * to toggle between Performance Mode (4-8 GB Chromebooks / low-end GPUs) and
 * Full Fidelity Mode, while enforcing the 35% Wasm linear memory budget.
 */
export class SystemProfiler {
  constructor() {
    this.telemetry = this.collectTelemetry();
    this.mode = this.determineMode(this.telemetry);
    this.budget = this.computeMemoryBudget(this.telemetry, this.mode);
    this.listeners = new Set();
    this.applyBodyClass();
  }

  collectTelemetry() {
    const deviceMemoryGB = typeof navigator.deviceMemory === "number" ? navigator.deviceMemory : 4;
    const cores = typeof navigator.hardwareConcurrency === "number" ? navigator.hardwareConcurrency : 4;
    const gpu = this.probeWebGL();
    const sharedArrayBuffer = typeof SharedArrayBuffer !== "undefined" && self.crossOriginIsolated === true;

    return {
      deviceMemoryGB,
      cores,
      gpu,
      sharedArrayBuffer,
      userAgent: navigator.userAgent,
      isChromebook: /\bCrOS\b/i.test(navigator.userAgent),
    };
  }

  probeWebGL() {
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      if (!gl) {
        return { supported: false, tier: "low", renderer: "None", maxTextureSize: 0 };
      }
      const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : "Generic WebGL";
      const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;

      const lowEndPattern = /SwiftShader|llvmpipe|Mali-4|Adreno\s*3|Intel.*HD.*(400|500|505|600)|Software/i;
      let tier = "high";
      if (lowEndPattern.test(renderer) || maxTextureSize < 4096) {
        tier = "low";
      } else if (/Intel.*(UHD|Iris)|Mali-G|Adreno\s*[56]/i.test(renderer)) {
        tier = "mid";
      }

      // Clean up probe context immediately
      const loseExt = gl.getExtension("WEBGL_lose_context");
      if (loseExt) loseExt.loseContext();

      return { supported: true, tier, renderer, maxTextureSize };
    } catch {
      return { supported: false, tier: "low", renderer: "Blocked", maxTextureSize: 0 };
    }
  }

  determineMode(t) {
    if (t.isChromebook || t.deviceMemoryGB <= 8 || t.gpu.tier === "low" || t.cores <= 4) {
      return "performance";
    }
    return "full-fidelity";
  }

  computeMemoryBudget(t, mode) {
    // Cap total Wasm linear memory across all workers to 35% of reported deviceMemory
    const rawTotalMB = Math.floor(t.deviceMemoryGB * 1024 * 0.35);
    const totalWasmBudgetMB = t.deviceMemoryGB <= 4 ? Math.min(rawTotalMB, 1228) : rawTotalMB;

    // Hard-cap Linux runtime worker to 512 MB on 4 GB Chromebooks (default 256 MB)
    const linuxDefaultMB = t.deviceMemoryGB <= 4 ? 256 : mode === "performance" ? 512 : 768;
    const linuxMaxMB = t.deviceMemoryGB <= 4 ? 512 : 1024;

    return {
      totalWasmBudgetMB,
      linuxDefaultMB,
      linuxMaxMB,
      unfocusedFpsCap: mode === "performance" ? 15 : 60,
      useWebGLFileView: t.gpu.supported && t.gpu.tier !== "low",
    };
  }

  setMode(nextMode) {
    if (nextMode !== "performance" && nextMode !== "full-fidelity") return;
    this.mode = nextMode;
    this.budget = this.computeMemoryBudget(this.telemetry, this.mode);
    this.applyBodyClass();
    for (const cb of this.listeners) cb(this.mode, this.budget);
  }

  toggleMode() {
    this.setMode(this.mode === "performance" ? "full-fidelity" : "performance");
    return this.mode;
  }

  applyBodyClass() {
    document.body.classList.toggle("perf-mode", this.mode === "performance");
    document.body.classList.toggle("fidelity-mode", this.mode === "full-fidelity");
  }

  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}
