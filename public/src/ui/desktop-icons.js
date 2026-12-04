import { showContextMenu } from "./context-menu.js";
import { osPrompt, osConfirm } from "./modal.js";

/**
 * DesktopIcons: Renders files and folders located in `/Desktop` directly
 * on the desktop wallpaper, with double-click launch and right-click menus.
 */
export class DesktopIcons {
  constructor(desktopEl, opfs, onLaunch) {
    this.desktopEl = desktopEl;
    this.opfs = opfs;
    this.onLaunch = onLaunch;
    this.selectedPath = null;

    this.layer = document.createElement("div");
    this.layer.className = "desktop-icons-layer";
    this.desktopEl.prepend(this.layer);

    this.opfs.onEvent((ev) => {
      if (
        !ev.path ||
        ev.path.startsWith("/Desktop") ||
        ev.type === "storage-mode-change"
      ) {
        this.refresh();
      }
    });

    this.refresh();
  }

  iconFor(entry) {
    if (entry.kind === "directory") return "📁";
    if (entry.name.endsWith(".sh")) return "⚙️";
    if (entry.name.endsWith(".md") || entry.name.endsWith(".txt")) return "📝";
    if (/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(entry.name)) return "🖼️";
    if (entry.name.endsWith(".zip")) return "🗜️";
    return "📄";
  }

  async refresh() {
    try {
      const entries = await this.opfs.readdir("/Desktop");
      this.render(entries);
    } catch {
      this.render([]);
    }
  }

  render(entries) {
    this.layer.innerHTML = "";
    for (const entry of entries) {
      const item = document.createElement("button");
      item.className = `desktop-icon-tile${this.selectedPath === entry.path ? " selected" : ""}`;
      item.innerHTML = `
        <div class="desktop-icon-glyph">${this.iconFor(entry)}</div>
        <div class="desktop-icon-label">${entry.name}</div>
      `;

      item.addEventListener("click", (e) => {
        e.stopPropagation();
        this.selectedPath = entry.path;
        this.render(entries);
      });

      item.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        if (entry.kind === "directory") {
          this.onLaunch("files", { path: entry.path });
        } else if (entry.name.endsWith(".apk")) {
          this.onLaunch("android-apk-file", { path: entry.path, name: entry.name });
        } else if (/\.(deb|appimage)$/i.test(entry.name)) {
          this.onLaunch("linux-pkg-file", { path: entry.path, name: entry.name });
        } else if (entry.name.endsWith(".sh")) {
          this.onLaunch("terminal", { autoCmd: `sh ${entry.path}` });
        } else {
          this.onLaunch("preview", { path: entry.path });
        }
      });

      item.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        showContextMenu(e.clientX, e.clientY, [
          {
            label: "Open",
            action: () =>
              entry.kind === "directory"
                ? this.onLaunch("files", { path: entry.path })
                : this.onLaunch("preview", { path: entry.path }),
          },
          {
            label: "Rename…",
            action: async () => {
              const next = await osPrompt({ title: "Rename", defaultValue: entry.name });
              if (next && next.trim() !== entry.name) {
                await this.opfs.rename(entry.path, `/Desktop/${next.trim()}`);
              }
            },
          },
          { separator: true },
          {
            label: "Delete",
            danger: true,
            action: async () => {
              const ok = await osConfirm({
                title: "Delete Item",
                message: `Move "${entry.name}" to trash?`,
                confirmLabel: "Delete",
                danger: true,
              });
              if (ok) await this.opfs.unlink(entry.path);
            },
          },
        ]);
      });

      this.layer.appendChild(item);
    }
  }
}
