/**
 * Customizable Wallpaper Engine with 5 Unique Built-in Presets + Custom Image/Color
 * Presets:
 *  1. aurora   - Aurora Mesh (Northern Lights WebGL shader)
 *  2. sonoma   - Sonoma Horizon (Warm Golden-Hour macOS Sunset)
 *  3. cyber    - Cyber Grid (Neon Synthwave Horizon)
 *  4. ocean    - Deep Ocean (Bioluminescent Currents)
 *  5. slate    - Monochrome Slate (Minimalist Studio)
 */

export const WALLPAPER_PRESETS = [
  {
    id: "aurora",
    name: "Aurora Mesh",
    desc: "Northern lights procedural shader",
    preview: "linear-gradient(135deg, #0f172a, #1d4ed8, #7e22ce, #0d9488)",
    c1: [0.05, 0.10, 0.24],
    c2: [0.14, 0.36, 0.62],
    c3: [0.46, 0.18, 0.56],
    c4: [0.06, 0.58, 0.56],
  },
  {
    id: "sonoma",
    name: "Sonoma Horizon",
    desc: "Warm golden-hour macOS ridges",
    preview: "linear-gradient(135deg, #2d1b4e, #9d174d, #ea580c, #f59e0b)",
    c1: [0.18, 0.10, 0.31],
    c2: [0.62, 0.12, 0.32],
    c3: [0.88, 0.35, 0.08],
    c4: [0.96, 0.62, 0.14],
  },
  {
    id: "cyber",
    name: "Cyber Grid",
    desc: "Electric magenta & cyan synthwave",
    preview: "linear-gradient(135deg, #09051a, #4c1d95, #db2777, #06b6d4)",
    c1: [0.04, 0.02, 0.12],
    c2: [0.30, 0.11, 0.58],
    c3: [0.86, 0.15, 0.47],
    c4: [0.03, 0.72, 0.84],
  },
  {
    id: "ocean",
    name: "Deep Ocean",
    desc: "Bioluminescent abyssal waves",
    preview: "linear-gradient(135deg, #020617, #0c4a6e, #0284c7, #2dd4bf)",
    c1: [0.01, 0.03, 0.09],
    c2: [0.05, 0.29, 0.43],
    c3: [0.02, 0.52, 0.78],
    c4: [0.18, 0.83, 0.75],
  },
  {
    id: "slate",
    name: "Monochrome Slate",
    desc: "Minimalist studio graphite",
    preview: "linear-gradient(135deg, #09090b, #18181b, #3f3f46, #52525b)",
    c1: [0.04, 0.04, 0.05],
    c2: [0.11, 0.12, 0.15],
    c3: [0.22, 0.24, 0.28],
    c4: [0.32, 0.34, 0.40],
  },
];

const STORAGE_WP_KEY = "webos_wallpaper_v1";

export class ProceduralWallpaper {
  constructor(canvas, profiler) {
    this.canvas = canvas;
    this.profiler = profiler;
    this.gl = null;
    this.lastFrame = 0;
    this.startTime = performance.now();
    this.config = this.loadConfig();
    this.init();
    this.applyConfig();
  }

  loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_WP_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return { type: "preset", presetId: "aurora", customUrl: "" };
  }

  saveConfig() {
    localStorage.setItem(STORAGE_WP_KEY, JSON.stringify(this.config));
  }

  setPreset(presetId) {
    this.config = { type: "preset", presetId, customUrl: "" };
    this.saveConfig();
    this.applyConfig();
  }

  setCustomImage(url) {
    this.config = { type: "custom", presetId: "aurora", customUrl: url };
    this.saveConfig();
    this.applyConfig();
  }

  applyConfig() {
    if (this.config.type === "custom" && this.config.customUrl) {
      this.canvas.style.display = "none";
      document.body.style.backgroundImage = `url("${this.config.customUrl}")`;
      document.body.style.backgroundSize = "cover";
      document.body.style.backgroundPosition = "center";
    } else {
      document.body.style.backgroundImage = "";
      if (this.gl) {
        this.canvas.style.display = "block";
      } else {
        const p = WALLPAPER_PRESETS.find((x) => x.id === this.config.presetId) || WALLPAPER_PRESETS[0];
        document.body.style.background = p.preview;
      }
    }
  }

  init() {
    if (!this.profiler.telemetry.gpu.supported) {
      this.canvas.style.display = "none";
      return;
    }
    const gl = this.canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) {
      this.canvas.style.display = "none";
      return;
    }
    this.gl = gl;

    const vsSrc = `attribute vec2 a_pos; void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;
    const fsSrc = `
      precision mediump float;
      uniform vec2 u_res;
      uniform float u_time;
      uniform vec3 u_c1;
      uniform vec3 u_c2;
      uniform vec3 u_c3;
      uniform vec3 u_c4;
      void main() {
        vec2 uv = gl_FragCoord.xy / u_res.xy;
        float t = u_time * 0.16;
        float w1 = 0.5 + 0.5 * sin(uv.x * 3.1 + t + sin(uv.y * 2.3 - t * 0.7));
        float w2 = 0.5 + 0.5 * cos(uv.y * 2.8 - t * 0.8 + cos(uv.x * 2.0 + t));
        vec3 col = mix(mix(u_c1, u_c2, w1), mix(u_c3, u_c4, w2), 0.45 + 0.25 * sin(t * 0.5 + uv.x));
        gl_FragColor = vec4(col, 1.0);
      }
    `;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };

    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.uRes = gl.getUniformLocation(prog, "u_res");
    this.uTime = gl.getUniformLocation(prog, "u_time");
    this.uC1 = gl.getUniformLocation(prog, "u_c1");
    this.uC2 = gl.getUniformLocation(prog, "u_c2");
    this.uC3 = gl.getUniformLocation(prog, "u_c3");
    this.uC4 = gl.getUniformLocation(prog, "u_c4");

    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.loop();
  }

  resize() {
    if (!this.gl) return;
    const scale = this.profiler.mode === "performance" ? 0.5 : 0.75;
    this.canvas.width = Math.max(320, Math.floor(window.innerWidth * scale));
    this.canvas.height = Math.max(180, Math.floor(window.innerHeight * scale));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  loop = (now = performance.now()) => {
    requestAnimationFrame(this.loop);
    if (document.hidden || this.config.type === "custom" || !this.gl) return;

    const targetFps = !document.hasFocus() || this.profiler.mode === "performance" ? 15 : 30;
    if (now - this.lastFrame < 1000 / targetFps) return;
    this.lastFrame = now;

    const p = WALLPAPER_PRESETS.find((x) => x.id === this.config.presetId) || WALLPAPER_PRESETS[0];
    const gl = this.gl;
    gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.uTime, (now - this.startTime) / 1000);
    gl.uniform3fv(this.uC1, p.c1);
    gl.uniform3fv(this.uC2, p.c2);
    gl.uniform3fv(this.uC3, p.c3);
    gl.uniform3fv(this.uC4, p.c4);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}
