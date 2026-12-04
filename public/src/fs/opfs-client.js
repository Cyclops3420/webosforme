/**
 * OPFSClient: Unified Virtual Filesystem client.
 * Defaults to the OPFS Storage Daemon Worker, and supports hot-swapping
 * to a real folder on the user's machine via window.showDirectoryPicker().
 */
const BASE_DIRS = ["/Home", "/Desktop", "/Documents", "/Downloads", "/ArtCraft", "/Applications", "/tmp"];

export class OPFSClient {
  constructor(workerRegistry) {
    this.workerRegistry = workerRegistry;
    this.worker = null;
    this.pid = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    this.channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("opfs-events") : null;
    this.downloadsChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("os-downloads") : null;
    this.settingsChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("os-settings") : null;

    // Local machine folder state
    this.storageMode = "opfs"; // "opfs" | "local-folder"
    this.localRootHandle = null;

    if (this.downloadsChannel) {
      this.downloadsChannel.onmessage = async (e) => {
        const msg = e.data || {};
        if (msg.type === "save-download" && msg.filename && msg.buffer) {
          const folder = msg.folder || "Downloads";
          try {
            await this.write(`/${folder}/${msg.filename}`, new Uint8Array(msg.buffer));
            this.downloadsChannel.postMessage({ type: "save-download-ack", reqId: msg.reqId, ok: true });
          } catch (err) {
            this.downloadsChannel.postMessage({ type: "save-download-ack", reqId: msg.reqId, ok: false, error: err.message });
          }
        }
      };
    }
  }

  async init() {
    this.worker = new Worker("/src/fs/opfs-worker.js", { type: "module" });
    const proc = this.workerRegistry.register({
      name: "opfs-daemon",
      type: "daemon",
      memLimitMB: 32,
      worker: this.worker,
    });
    this.pid = proc.pid;

    this.worker.onmessage = (e) => {
      const { id, ok, result, error, event } = e.data || {};
      if (event) {
        this.emit(event);
        return;
      }
      const req = this.pending.get(id);
      if (!req) return;
      this.pending.delete(id);
      if (ok) req.resolve(result);
      else req.reject(new Error(error || "OPFS RPC error"));
    };

    if (this.channel) {
      this.channel.onmessage = (e) => {
        if (e.data) this.emit(e.data);
      };
    }

    await this.callWorker("init");
    await this.callWorker("watch", "main");
    return proc;
  }

  callWorker(method, ...args) {
    if (!this.worker) return Promise.reject(new Error("OPFS daemon not initialized"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, method, args });
    });
  }

  async useLocalDirectory() {
    if (typeof window.showDirectoryPicker !== "function") {
      throw new Error("File System Access API (showDirectoryPicker) is not supported in this browser.");
    }
    const handle = await window.showDirectoryPicker({ mode: "readwrite" });
    for (const d of BASE_DIRS) {
      await handle.getDirectoryHandle(d.slice(1), { create: true });
    }
    this.localRootHandle = handle;
    this.storageMode = "local-folder";
    this.settingsChannel?.postMessage({ storageMode: "local-folder" });
    this.emit({ type: "storage-mode-change", mode: "local-folder", name: handle.name });
    return handle.name;
  }

  useOPFS() {
    this.localRootHandle = null;
    this.storageMode = "opfs";
    this.settingsChannel?.postMessage({ storageMode: "opfs" });
    this.emit({ type: "storage-mode-change", mode: "opfs", name: "Browser OPFS" });
  }

  getStorageInfo() {
    return {
      mode: this.storageMode,
      name: this.storageMode === "local-folder" ? this.localRootHandle?.name || "Local Folder" : "Browser OPFS",
      supportedLocalPicker: typeof window.showDirectoryPicker === "function",
    };
  }

  // --- Local Directory Helpers ---
  splitPath(p) {
    return String(p || "/").replace(/\\/g, "/").replace(/\/+/g, "/").split("/").filter(Boolean);
  }
  normPath(p) {
    return "/" + this.splitPath(p).join("/");
  }
  async resolveLocalDir(parts, create = false) {
    let dir = this.localRootHandle;
    for (const part of parts) {
      dir = await dir.getDirectoryHandle(part, { create });
    }
    return dir;
  }

  async call(method, ...args) {
    if (this.storageMode !== "local-folder" || !this.localRootHandle) {
      return this.callWorker(method, ...args);
    }
    switch (method) {
      case "readdir": {
        const norm = this.normPath(args[0] || "/");
        const dir = await this.resolveLocalDir(this.splitPath(norm), false);
        const out = [];
        for await (const [name, handle] of dir.entries()) {
          const childPath = norm === "/" ? `/${name}` : `${norm}/${name}`;
          if (handle.kind === "file") {
            const f = await handle.getFile();
            out.push({ name, path: childPath, kind: "file", size: f.size, type: f.type || "application/octet-stream", lastModified: f.lastModified });
          } else {
            out.push({ name, path: childPath, kind: "directory", size: 0, lastModified: Date.now() });
          }
        }
        out.sort((a, b) => (a.kind !== b.kind ? (a.kind === "directory" ? -1 : 1) : a.name.localeCompare(b.name)));
        return out;
      }
      case "read": {
        const norm = this.normPath(args[0]);
        const parts = this.splitPath(norm);
        const parent = await this.resolveLocalDir(parts.slice(0, -1), false);
        const fh = await parent.getFileHandle(parts[parts.length - 1], { create: false });
        const f = await fh.getFile();
        return new Uint8Array(await f.arrayBuffer());
      }
      case "write": {
        const norm = this.normPath(args[0]);
        const parts = this.splitPath(norm);
        const parent = await this.resolveLocalDir(parts.slice(0, -1), true);
        const fh = await parent.getFileHandle(parts[parts.length - 1], { create: true });
        const w = await fh.createWritable();
        const bytes = args[1] instanceof Uint8Array ? args[1] : new Uint8Array(args[1]);
        await w.write(bytes);
        await w.close();
        this.emit({ type: "opfs-change", op: "write", path: norm, timestamp: Date.now() });
        return { path: norm, size: bytes.byteLength };
      }
      case "mkdir": {
        const norm = this.normPath(args[0]);
        await this.resolveLocalDir(this.splitPath(norm), true);
        this.emit({ type: "opfs-change", op: "mkdir", path: norm, timestamp: Date.now() });
        return { path: norm };
      }
      case "unlink": {
        const norm = this.normPath(args[0]);
        const parts = this.splitPath(norm);
        const parent = await this.resolveLocalDir(parts.slice(0, -1), false);
        await parent.removeEntry(parts[parts.length - 1], { recursive: true });
        this.emit({ type: "opfs-change", op: "unlink", path: norm, timestamp: Date.now() });
        return { path: norm };
      }
      case "stat": {
        const norm = this.normPath(args[0]);
        const parts = this.splitPath(norm);
        if (parts.length === 0) return { path: "/", name: "/", kind: "directory", size: 0, lastModified: Date.now() };
        const parent = await this.resolveLocalDir(parts.slice(0, -1), false);
        const name = parts[parts.length - 1];
        try {
          const fh = await parent.getFileHandle(name, { create: false });
          const f = await fh.getFile();
          return { path: norm, name, kind: "file", size: f.size, type: f.type || "application/octet-stream", lastModified: f.lastModified };
        } catch {
          await parent.getDirectoryHandle(name, { create: false });
          return { path: norm, name, kind: "directory", size: 0, lastModified: Date.now() };
        }
      }
      case "rename": {
        const src = this.normPath(args[0]);
        const dst = this.normPath(args[1]);
        const st = await this.call("stat", src);
        if (st.kind === "file") {
          const bytes = await this.call("read", src);
          await this.call("write", dst, bytes);
          await this.call("unlink", src);
        } else {
          await this.call("mkdir", dst);
          const items = await this.call("readdir", src);
          for (const item of items) await this.call("rename", item.path, `${dst}/${item.name}`);
          await this.call("unlink", src);
        }
        return { oldPath: src, newPath: dst };
      }
      default:
        return this.callWorker(method, ...args);
    }
  }

  read(path) { return this.call("read", path); }
  async readText(path) { return new TextDecoder().decode(await this.read(path)); }
  write(path, data) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    return this.call("write", path, bytes);
  }
  readdir(path = "/") { return this.call("readdir", path); }
  mkdir(path) { return this.call("mkdir", path); }
  stat(path) { return this.call("stat", path); }
  rename(oldPath, newPath) { return this.call("rename", oldPath, newPath); }
  unlink(path) { return this.call("unlink", path); }

  async search(query, root = "/") {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results = [];
    const walk = async (dir) => {
      const entries = await this.readdir(dir);
      for (const entry of entries) {
        if (entry.name.toLowerCase().includes(q)) results.push(entry);
        if (entry.kind === "directory" && results.length < 40) await walk(entry.path);
      }
    };
    await walk(root);
    return results.slice(0, 40);
  }

  onEvent(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit(event) {
    for (const cb of this.listeners) cb(event);
  }
}
