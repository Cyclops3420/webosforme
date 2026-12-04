/**
 * AppRegistry: Manages built-in OS apps, installed Web Apps (fullscreen + Dock),
 * Linux Apps (taskbar/Dock + uninstallable), and App Store apps (Wasm + Aurora Android).
 */

const STORAGE_CUSTOM_KEY = "webos_custom_apps_v1";
const STORAGE_PINNED_KEY = "webos_pinned_dock_v2";

export const BUILTIN_APPS = [
  { id: "drawer", name: "App Drawer", category: "System", builtin: true, icon: "drawer", color: "#6366f1" },
  { id: "files", name: "Files", category: "System", builtin: true, icon: "files", color: "#3b82f6" },
  { id: "browser", name: "Browser", category: "Internet", builtin: true, icon: "browser", color: "#0ea5e9" },
  { id: "assistant", name: "Assistant", category: "AI", builtin: true, icon: "assistant", color: "#8b5cf6" },
  { id: "terminal", name: "Terminal", category: "Utilities", builtin: true, icon: "terminal", color: "#1e293b" },
  { id: "appstore", name: "App Store", category: "System", builtin: true, icon: "appstore", color: "#2563eb" },
  { id: "activity", name: "Activity Monitor", category: "Utilities", builtin: true, icon: "activity", color: "#10b981" },
  { id: "preview", name: "Preview", category: "Utilities", builtin: true, icon: "preview", color: "#f59e0b" },
  { id: "settings", name: "Settings", category: "System", builtin: true, icon: "settings", color: "#64748b" },
];

export const DEFAULT_PINNED = ["drawer", "files", "browser", "assistant", "terminal", "appstore", "settings"];

export class AppRegistry {
  constructor() {
    this.customApps = this.loadCustomApps();
    this.pinnedIds = this.loadPinnedIds();
    this.runningLinuxApps = new Map(); // appId -> { name, cmd, windowId }
    this.listeners = new Set();
  }

  loadCustomApps() {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  saveCustomApps() {
    localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(this.customApps));
    this.emit();
  }

  loadPinnedIds() {
    try {
      const raw = localStorage.getItem(STORAGE_PINNED_KEY);
      return raw ? JSON.parse(raw) : [...DEFAULT_PINNED];
    } catch {
      return [...DEFAULT_PINNED];
    }
  }

  savePinnedIds() {
    localStorage.setItem(STORAGE_PINNED_KEY, JSON.stringify(this.pinnedIds));
    this.emit();
  }

  getAllApps() {
    return [...BUILTIN_APPS, ...this.customApps];
  }

  getApp(id) {
    return this.getAllApps().find((a) => a.id === id) || null;
  }

  isPinned(id) {
    return this.pinnedIds.includes(id);
  }

  pinApp(id) {
    if (!this.pinnedIds.includes(id)) {
      this.pinnedIds.push(id);
      this.savePinnedIds();
    }
  }

  unpinApp(id) {
    this.pinnedIds = this.pinnedIds.filter((x) => x !== id);
    this.savePinnedIds();
  }

  installApp(appDef, { pin = false } = {}) {
    const existing = this.customApps.find((a) => a.id === appDef.id);
    if (!existing) {
      this.customApps.push({ ...appDef, builtin: false, installedAt: Date.now() });
      this.saveCustomApps();
    }
    if (pin) this.pinApp(appDef.id);
    return this.getApp(appDef.id);
  }

  uninstallApp(id) {
    const app = this.getApp(id);
    if (!app || app.builtin) return false;
    this.customApps = this.customApps.filter((a) => a.id !== id);
    this.pinnedIds = this.pinnedIds.filter((x) => x !== id);
    this.saveCustomApps();
    this.savePinnedIds();
    return true;
  }

  registerRunningLinuxApp(cmd, windowId) {
    const id = `linux-${cmd.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    if (!this.getApp(id)) {
      this.installApp({
        id,
        name: cmd,
        category: "Linux",
        kind: "linux",
        cmd,
        icon: "linux",
        color: "#ea580c",
      });
    }
    this.runningLinuxApps.set(id, { id, name: cmd, cmd, windowId });
    this.emit();
    return id;
  }

  unregisterRunningLinuxApp(id) {
    this.runningLinuxApps.delete(id);
    this.emit();
  }

  onChange(cb) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit() {
    for (const cb of this.listeners) cb();
  }
}
