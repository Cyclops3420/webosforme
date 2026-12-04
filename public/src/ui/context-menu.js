/**
 * ContextMenu: Frosted-glass macOS-style contextual menu for Wallpaper,
 * Files, and Dock/Taskbar interactions (supports both left-click actions
 * and right-click context menus).
 */
let activeMenuEl = null;

export function closeContextMenu() {
  if (activeMenuEl) {
    activeMenuEl.remove();
    activeMenuEl = null;
  }
}

export function showContextMenu(x, y, items = []) {
  closeContextMenu();
  if (!items || items.length === 0) return;

  const menu = document.createElement("div");
  menu.className = "os-context-menu";

  for (const item of items) {
    if (item.separator) {
      const sep = document.createElement("div");
      sep.className = "os-ctx-sep";
      menu.appendChild(sep);
      continue;
    }
    const btn = document.createElement("button");
    btn.className = `os-ctx-item${item.danger ? " danger" : ""}`;
    btn.disabled = Boolean(item.disabled);
    btn.innerHTML = `<span>${item.label}</span>${item.shortcut ? `<kbd>${item.shortcut}</kbd>` : ""}`;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeContextMenu();
      item.action?.();
    });
    menu.appendChild(btn);
  }

  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - rect.width - 10);
  const top = Math.min(y, window.innerHeight - rect.height - 10);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(32, top)}px`;
  activeMenuEl = menu;
}

window.addEventListener("pointerdown", (e) => {
  if (activeMenuEl && !activeMenuEl.contains(e.target)) {
    closeContextMenu();
  }
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeContextMenu();
});
