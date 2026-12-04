import { SystemProfiler } from "./kernel/system-profiler.js";
import { Microkernel } from "./kernel/microkernel.js";
import { WorkerRegistry } from "./kernel/worker-registry.js";
import { AppRegistry } from "./kernel/app-registry.js";
import { AudioService } from "./kernel/audio-service.js";
import { OPFSClient } from "./fs/opfs-client.js";
import { WindowManager } from "./ui/window-manager.js";
import { MenuBar } from "./ui/menu-bar.js";
import { Dock } from "./ui/dock.js";
import { Spotlight } from "./ui/spotlight.js";
import { AppDrawer } from "./ui/app-drawer.js";
import { DesktopIcons } from "./ui/desktop-icons.js";
import { DesktopMediaWidget } from "./ui/media-widget.js";
import { showContextMenu } from "./ui/context-menu.js";
import { osPrompt, osAlert } from "./ui/modal.js";
import { ProceduralWallpaper } from "./ui/wallpaper.js";
import { openFiles } from "./apps/files.js";
import { openScramjetBrowser } from "./apps/browser.js";
import { openLinuxTerminal } from "./apps/terminal.js";
import { openActivityMonitor } from "./apps/activity-monitor.js";
import { openPreview } from "./apps/preview.js";
import { openSettings } from "./apps/settings.js";
import { openAppStore, openMiniWasmOrAndroidApp } from "./apps/app-store.js";
import { openYouTubeInvidious } from "./apps/youtube.js";
import { openSpotify } from "./apps/spotify.js";
import { openAssistant } from "./apps/assistant.js";
import { openAndroidApp } from "./apps/android-runtime.js";
import { openLinuxPackageRecompiler } from "./apps/package-runtime.js";
import { open2048, openStudioPaint, openCalculator, openNotes } from "./apps/native-apps.js";

async function registerScramjetSW() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch (err) {
    console.warn("[webosforme] Service Worker registration warning:", err);
  }
}

async function boot() {
  const profiler = new SystemProfiler();
  const microkernel = new Microkernel(profiler);
  await microkernel.boot();

  const workerRegistry = new WorkerRegistry(microkernel);
  const appRegistry = new AppRegistry();
  const audioService = new AudioService();
  const mediaWidget = new DesktopMediaWidget(audioService);
  const opfs = new OPFSClient(workerRegistry);
  await opfs.init();

  registerScramjetSW();

  const wallpaperCanvas = document.getElementById("os-wallpaper");
  const wallpaper = new ProceduralWallpaper(wallpaperCanvas, profiler);
  profiler.onChange(() => wallpaper.resize());

  const desktopEl = document.getElementById("os-desktop");
  const windowManager = new WindowManager(desktopEl, profiler);

  let appDrawer = null;

  const launchApp = (appId, args = {}) => {
    switch (appId) {
      case "drawer":
        appDrawer?.toggle();
        return null;
      case "files":
        return openFiles({
          windowManager,
          opfs,
          profiler,
          onLaunch: launchApp,
          initialPath: args.path || "/Home",
        });
      case "browser":
        return openScramjetBrowser({
          windowManager,
          opfs,
          appRegistry,
          onLaunch: launchApp,
          initialUrl: args.url || null,
        });
      case "terminal":
        return openLinuxTerminal({
          windowManager,
          workerRegistry,
          microkernel,
          opfs,
          profiler,
          appRegistry,
          autoCmd: args.autoCmd || null,
        });
      case "activity":
        return openActivityMonitor({
          windowManager,
          microkernel,
          workerRegistry,
          profiler,
        });
      case "preview":
        return openPreview({
          windowManager,
          opfs,
          path: args.path || "/Documents/Welcome.md",
        });
      case "settings":
        return openSettings({
          windowManager,
          profiler,
          wallpaper,
          opfs,
          microkernel,
          initialTab: args.tab || "appearance",
        });
      case "appstore":
        return openAppStore({
          windowManager,
          appRegistry,
          opfs,
          onLaunch: launchApp,
        });
      case "assistant":
        return openAssistant({
          windowManager,
          opfs,
          appRegistry,
          workerRegistry,
          onLaunch: launchApp,
        });
      case "wasm-youtube":
        return openYouTubeInvidious({ windowManager });
      case "wasm-spotify":
        return openSpotify({ windowManager, audioService });
      case "wasm-2048":
        return open2048({ windowManager });
      case "wasm-paint":
        return openStudioPaint({ windowManager, opfs });
      case "wasm-calc":
        return openCalculator({ windowManager });
      case "wasm-notes":
        return openNotes({ windowManager, opfs });
      case "linux-pkg-file":
        return openLinuxPackageRecompiler({
          windowManager,
          opfs,
          appRegistry,
          onLaunch: launchApp,
          path: args.path,
          name: args.name,
        });
      case "android-apk-file":
        return openAndroidApp({
          windowManager,
          app: {
            id: `apk-${args.name}`,
            name: args.name.replace(/\.apk$/i, ""),
            pkg: args.name.replace(/\.apk$/i, ""),
            color: "#10b981",
          },
          opfs,
          onLaunch: launchApp,
          apkPath: args.path,
        });
      default: {
        const custom = appRegistry.getApp(appId);
        if (!custom) return null;
        if (custom.kind === "webapp" || custom.kind === "github-wasm") {
          return openScramjetBrowser({
            windowManager,
            opfs,
            appRegistry,
            onLaunch: launchApp,
            standaloneApp: custom,
          });
        }
        if (custom.kind === "linux") {
          return openLinuxTerminal({
            windowManager,
            workerRegistry,
            microkernel,
            opfs,
            profiler,
            appRegistry,
            autoCmd: custom.cmd,
          });
        }
        if (custom.kind === "android") {
          return openAndroidApp({
            windowManager,
            app: custom,
            opfs,
            onLaunch: launchApp,
          });
        }
        if (custom.kind === "artcraft-web") {
          const w = windowManager.createWindow({
            appId: custom.id,
            title: custom.name,
            width: 1080,
            height: 700,
          });
          const url = custom.entryUrl || `/artcraft-web/${custom.repo}/index.html`;
          const iframe = document.createElement("iframe");
          iframe.src = url;
          iframe.style.cssText = "width:100%;height:100%;border:none;background:#262626";
          iframe.addEventListener("load", () => {
            try {
              const cw = iframe.contentWindow;
              const cd = iframe.contentDocument;
              if (!cw || !cd) return;
              // Keep all links inside WebOS Browser (never open host browser tab)
              cw.open = (u) => {
                if (u) launchApp("browser", { url: String(u) });
                return cw;
              };
              cd.addEventListener(
                "click",
                (ev) => {
                  const a = ev.target?.closest?.("a[href]");
                  if (!a) return;
                  if (a.hasAttribute("download")) {
                    ev.preventDefault();
                    const fname = a.getAttribute("download") || `artcraft-${Date.now()}.bin`;
                    fetch(a.href)
                      .then((r) => r.arrayBuffer())
                      .then((buf) => opfs.write(`/ArtCraft/${fname}`, new Uint8Array(buf)))
                      .then(() => osAlert({ title: "Saved to /ArtCraft", message: `${fname} saved to /ArtCraft.` }))
                      .catch(() => {});
                    return;
                  }
                  if (a.getAttribute("target") === "_blank") {
                    ev.preventDefault();
                    launchApp("browser", { url: a.href });
                  }
                },
                true
              );
              const origAnchorClick = cw.HTMLAnchorElement.prototype.click;
              cw.HTMLAnchorElement.prototype.click = function () {
                if (this.hasAttribute("download") && this.href) {
                  const fname = this.getAttribute("download") || `artcraft-${Date.now()}.bin`;
                  fetch(this.href)
                    .then((r) => r.arrayBuffer())
                    .then((buf) => opfs.write(`/ArtCraft/${fname}`, new Uint8Array(buf)))
                    .then(() => osAlert({ title: "Saved to /ArtCraft", message: `${fname} saved to /ArtCraft.` }))
                    .catch(() => {});
                  return;
                }
                return origAnchorClick.apply(this, arguments);
              };
            } catch {
              // ignore cross-origin
            }
          });
          w.bodyEl.appendChild(iframe);
          return w;
        }
        if (custom.kind === "artcraft-pkg" && custom.pkgFile) {
          return openLinuxPackageRecompiler({
            windowManager,
            opfs,
            appRegistry,
            onLaunch: launchApp,
            path: `/Applications/${custom.pkgFile}`,
            name: custom.pkgFile,
          });
        }
        return openMiniWasmOrAndroidApp({ windowManager, app: custom });
      }
    }
  };

  document.addEventListener("os:launch", (e) => {
    if (e.detail?.appId) launchApp(e.detail.appId, e.detail.args || {});
  });

  // Prevent any window.open or Scramjet target="_blank" from opening external host browser tabs
  window.open = (u) => {
    if (u && !String(u).startsWith("blob:")) {
      launchApp("browser", { url: String(u) });
    }
    return null;
  };
  window.addEventListener("message", (e) => {
    if (e.data?.type === "webos:open-tab" && e.data?.url) {
      launchApp("browser", { url: e.data.url });
    }
  });

  const spotlight = new Spotlight(document.getElementById("os-spotlight"), opfs, launchApp);
  appDrawer = new AppDrawer(document.getElementById("os-drawer"), appRegistry, launchApp);
  new MenuBar(document.getElementById("os-menubar"), windowManager, profiler, () => spotlight.toggle(), launchApp, () => mediaWidget.toggle());
  const dock = new Dock(document.getElementById("os-dock"), windowManager, appRegistry, launchApp);
  new DesktopIcons(desktopEl, opfs, launchApp);

  // Desktop Wallpaper interaction (both left-click on empty desktop & right-click)
  const openDesktopMenu = (e) => {
    if (e.target !== desktopEl && !e.target.classList.contains("desktop-icons-layer")) return;
    e.preventDefault();
    showContextMenu(e.clientX, e.clientY, [
      { label: "Change Wallpaper…", action: () => launchApp("settings", { tab: "appearance" }) },
      { label: "System Settings…", action: () => launchApp("settings") },
      { separator: true },
      {
        label: "New Folder on Desktop",
        action: async () => {
          const name = await osPrompt({ title: "New Desktop Folder", message: "Folder name:", defaultValue: "New Folder" });
          if (name && name.trim()) await opfs.mkdir(`/Desktop/${name.trim()}`);
        },
      },
      { label: "Open Files", action: () => launchApp("files", { path: "/Desktop" }) },
      { label: "Open Terminal", action: () => launchApp("terminal") },
      { separator: true },
      { label: "Open App Drawer", action: () => launchApp("drawer") },
    ]);
  };
  desktopEl.addEventListener("contextmenu", openDesktopMenu);
  desktopEl.addEventListener("click", openDesktopMenu);

  opfs.onEvent((ev) => {
    if (ev.type === "download-complete") dock.bounceDownloads();
  });

  window.addEventListener("beforeunload", () => workerRegistry.terminateAll());

  launchApp("files", { path: "/Home" });
  launchApp("preview", { path: "/Documents/Welcome.md" });
}

boot().catch((err) => {
  console.error("[webosforme] Boot failure:", err);
  document.body.innerHTML = `<pre style="color:#f87171;padding:24px;font-family:monospace">Boot failed: ${err.stack || err.message}</pre>`;
});
