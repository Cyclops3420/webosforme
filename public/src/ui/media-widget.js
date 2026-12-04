/**
 * Floating Frosted-Glass Desktop Media Widget
 * Displays current track, seek controls, play/pause, next/prev, and volume
 * directly on the desktop regardless of which app is focused.
 */
export class DesktopMediaWidget {
  constructor(audioService) {
    this.audioService = audioService;
    this.el = document.createElement("div");
    this.el.className = "desktop-media-widget hidden";
    this.el.innerHTML = `
      <div class="dmw-top">
        <img class="dmw-art" id="dmw-art" alt="" />
        <div class="dmw-meta">
          <div class="dmw-title" id="dmw-title">Not Playing</div>
          <div class="dmw-artist" id="dmw-artist">WebOS Audio</div>
        </div>
        <button class="dmw-close" id="dmw-close" title="Hide Widget">×</button>
      </div>
      <div class="dmw-seek-row">
        <span id="dmw-cur">0:00</span>
        <input type="range" id="dmw-seek" min="0" max="100" value="0" />
        <span id="dmw-dur">0:00</span>
      </div>
      <div class="dmw-controls">
        <button class="dmw-btn" id="dmw-prev" title="Previous">⏮</button>
        <button class="dmw-btn dmw-play" id="dmw-play" title="Play/Pause">▶</button>
        <button class="dmw-btn" id="dmw-next" title="Next">⏭</button>
        <div class="dmw-vol-wrap">
          <span>🔊</span>
          <input type="range" id="dmw-vol" min="0" max="1" step="0.02" value="0.8" />
        </div>
      </div>
    `;
    document.body.appendChild(this.el);

    this.artEl = this.el.querySelector("#dmw-art");
    this.titleEl = this.el.querySelector("#dmw-title");
    this.artistEl = this.el.querySelector("#dmw-artist");
    this.seekEl = this.el.querySelector("#dmw-seek");
    this.curEl = this.el.querySelector("#dmw-cur");
    this.durEl = this.el.querySelector("#dmw-dur");
    this.playBtn = this.el.querySelector("#dmw-play");
    this.volEl = this.el.querySelector("#dmw-vol");
    this.manuallyHidden = false;

    this.el.querySelector("#dmw-play").addEventListener("click", () => this.audioService.togglePlay());
    this.el.querySelector("#dmw-prev").addEventListener("click", () => this.audioService.prev());
    this.el.querySelector("#dmw-next").addEventListener("click", () => this.audioService.next());
    this.el.querySelector("#dmw-close").addEventListener("click", () => {
      this.manuallyHidden = true;
      this.el.classList.add("hidden");
    });
    this.seekEl.addEventListener("input", (e) => {
      const st = this.audioService.getState();
      this.audioService.seek((Number(e.target.value) / 100) * (st.duration || 0));
    });
    this.volEl.addEventListener("input", (e) => this.audioService.setVolume(Number(e.target.value)));

    this.audioService.onChange((st) => this.update(st));
  }

  fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  toggle() {
    this.manuallyHidden = !this.el.classList.contains("hidden");
    this.el.classList.toggle("hidden", this.manuallyHidden);
  }

  update(st) {
    if (st.track && !this.manuallyHidden) {
      this.el.classList.remove("hidden");
    }
    if (!st.track) return;
    this.titleEl.textContent = st.track.title;
    this.artistEl.textContent = st.track.artist;
    if (st.track.artwork) this.artEl.src = st.track.artwork;
    this.playBtn.textContent = st.playing ? "⏸" : "▶";
    this.curEl.textContent = this.fmtTime(st.currentTime);
    this.durEl.textContent = this.fmtTime(st.duration);
    if (st.duration > 0) {
      this.seekEl.value = String(Math.round((st.currentTime / st.duration) * 100));
    }
    this.volEl.value = String(st.volume);
  }
}
