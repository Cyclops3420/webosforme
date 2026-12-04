/**
 * OS-Wide Native Audio Service
 * Powers Spotify, local OPFS audio playback, and the Desktop Media Widget.
 */
export class AudioService {
  constructor() {
    this.audio = new Audio();
    this.audio.crossOrigin = "anonymous";
    this.audio.volume = 0.8;
    this.queue = [];
    this.currentIndex = -1;
    this.listeners = new Set();

    for (const ev of ["play", "pause", "ended", "timeupdate", "loadedmetadata", "volumechange", "error"]) {
      this.audio.addEventListener(ev, () => {
        if (ev === "ended") this.next();
        this.emit();
      });
    }
  }

  get currentTrack() {
    return this.currentIndex >= 0 ? this.queue[this.currentIndex] || null : null;
  }

  getState() {
    return {
      track: this.currentTrack,
      playing: !this.audio.paused && Boolean(this.currentTrack),
      currentTime: this.audio.currentTime || 0,
      duration: Number.isFinite(this.audio.duration) ? this.audio.duration : this.currentTrack?.duration || 0,
      volume: this.audio.volume,
    };
  }

  playTrack(track, queue = null) {
    if (queue) {
      this.queue = queue;
      this.currentIndex = queue.findIndex((t) => t.id === track.id);
      if (this.currentIndex === -1) {
        this.queue = [track, ...queue];
        this.currentIndex = 0;
      }
    } else {
      const idx = this.queue.findIndex((t) => t.id === track.id);
      if (idx === -1) {
        this.queue.unshift(track);
        this.currentIndex = 0;
      } else {
        this.currentIndex = idx;
      }
    }

    this.audio.src = track.streamUrl;
    this.audio.play().catch(() => {});
    this.emit();
  }

  togglePlay() {
    if (!this.currentTrack) return;
    if (this.audio.paused) this.audio.play().catch(() => {});
    else this.audio.pause();
    this.emit();
  }

  next() {
    if (this.queue.length === 0) return;
    this.currentIndex = (this.currentIndex + 1) % this.queue.length;
    this.playTrack(this.queue[this.currentIndex]);
  }

  prev() {
    if (this.queue.length === 0) return;
    this.currentIndex = (this.currentIndex - 1 + this.queue.length) % this.queue.length;
    this.playTrack(this.queue[this.currentIndex]);
  }

  seek(seconds) {
    if (!this.currentTrack) return;
    this.audio.currentTime = Math.max(0, seconds);
    this.emit();
  }

  setVolume(v) {
    this.audio.volume = Math.max(0, Math.min(1, v));
    this.emit();
  }

  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit() {
    const st = this.getState();
    for (const cb of this.listeners) cb(st);
  }
}
