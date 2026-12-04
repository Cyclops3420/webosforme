/**
 * OPFS Storage Daemon Worker
 * Manages the Origin Private File System (/Home, /Desktop, /Documents,
 * /Downloads, /Applications, /tmp) with a message-passing RPC API:
 * read, write, readdir, mkdir, stat, rename, unlink, watch.
 */

const BASE_DIRS = ["/Home", "/Desktop", "/Documents", "/Downloads", "/ArtCraft", "/Applications", "/tmp"];
const eventsChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("opfs-events") : null;
const watchers = new Set();

let rootHandle = null;

async function getRoot() {
  if (!rootHandle) {
    rootHandle = await navigator.storage.getDirectory();
  }
  return rootHandle;
}

function splitPath(p) {
  const clean = String(p || "/").replace(/\\/g, "/").replace(/\/+/g, "/");
  const parts = clean.split("/").filter(Boolean);
  return parts;
}

function normalizePath(p) {
  return "/" + splitPath(p).join("/");
}

async function resolveDir(parts, create = false) {
  let dir = await getRoot();
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create });
  }
  return dir;
}

async function ensureBootLayout() {
  for (const d of BASE_DIRS) {
    await resolveDir(splitPath(d), true);
  }

  // Seed starter files if /Documents/Welcome.md does not exist
  try {
    const docsDir = await resolveDir(["Documents"], true);
    await docsDir.getFileHandle("Welcome.md", { create: false });
  } catch {
    await writeFile("/Documents/Welcome.md", new TextEncoder().encode(
`# Welcome to WebOS

This desktop environment runs inside your browser with:
- **Custom Wasm Microkernel** (\`kernel.wasm\`) managing PIDs & 35% memory budgets
- **Origin Private File System (OPFS)** persistent local disk
- **Files** explorer with WebGL acceleration + DOM fallback, drag-and-drop uploads, and ZIP extraction
- **Scramjet + Wisp** sandboxed web app embedding with OPFS download hijacking
- **RAM-Capped Linux Worker** with \`xterm.js\` TTY & X11 canvas compositor

Try pressing **Alt+Space** (or **Cmd+Space**) to open Spotlight!
`));

    await writeFile("/Home/hello.sh", new TextEncoder().encode(
`#!/bin/sh
echo "Hello from WebOS OPFS /Home!"
uname -a
free -m
`
    ));

    await writeFile("/Applications/README.txt", new TextEncoder().encode(
      "Registered WebOS Applications:\n- Files\n- Terminal (Linux Wasm)\n- Browser\n- App Store\n- Settings\n- Activity Monitor\n- Preview\n"
    ));
  }
}

async function statPath(targetPath) {
  const norm = normalizePath(targetPath);
  const parts = splitPath(norm);
  if (parts.length === 0) {
    return { path: "/", name: "/", kind: "directory", size: 0, lastModified: Date.now() };
  }
  const parent = await resolveDir(parts.slice(0, -1), false);
  const name = parts[parts.length - 1];

  try {
    const fh = await parent.getFileHandle(name, { create: false });
    const file = await fh.getFile();
    return {
      path: norm,
      name,
      kind: "file",
      size: file.size,
      type: file.type || "application/octet-stream",
      lastModified: file.lastModified,
    };
  } catch {
    await parent.getDirectoryHandle(name, { create: false });
    return {
      path: norm,
      name,
      kind: "directory",
      size: 0,
      lastModified: Date.now(),
    };
  }
}

async function readDir(targetPath) {
  const norm = normalizePath(targetPath);
  const dir = await resolveDir(splitPath(norm), false);
  const entries = [];
  for await (const [name, handle] of dir.entries()) {
    const childPath = norm === "/" ? `/${name}` : `${norm}/${name}`;
    if (handle.kind === "file") {
      const file = await handle.getFile();
      entries.push({
        name,
        path: childPath,
        kind: "file",
        size: file.size,
        type: file.type || "application/octet-stream",
        lastModified: file.lastModified,
      });
    } else {
      entries.push({
        name,
        path: childPath,
        kind: "directory",
        size: 0,
        lastModified: Date.now(),
      });
    }
  }
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return entries;
}

async function readFile(targetPath) {
  const norm = normalizePath(targetPath);
  const parts = splitPath(norm);
  if (parts.length === 0) throw new Error("Cannot read root directory as file");
  const parent = await resolveDir(parts.slice(0, -1), false);
  const fh = await parent.getFileHandle(parts[parts.length - 1], { create: false });
  const file = await fh.getFile();
  return new Uint8Array(await file.arrayBuffer());
}

async function writeFile(targetPath, data) {
  const norm = normalizePath(targetPath);
  const parts = splitPath(norm);
  if (parts.length === 0) throw new Error("Invalid file path");
  const parent = await resolveDir(parts.slice(0, -1), true);
  const fh = await parent.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fh.createWritable();
  await writable.write(data instanceof Uint8Array ? data : new Uint8Array(data));
  await writable.close();
  emitWatch("write", norm);
  return { path: norm, size: data.byteLength ?? data.length ?? 0 };
}

async function makeDir(targetPath) {
  const norm = normalizePath(targetPath);
  await resolveDir(splitPath(norm), true);
  emitWatch("mkdir", norm);
  return { path: norm };
}

async function unlinkPath(targetPath) {
  const norm = normalizePath(targetPath);
  const parts = splitPath(norm);
  if (parts.length === 0) throw new Error("Cannot unlink root");
  const parent = await resolveDir(parts.slice(0, -1), false);
  await parent.removeEntry(parts[parts.length - 1], { recursive: true });
  emitWatch("unlink", norm);
  return { path: norm };
}

async function renamePath(oldPath, newPath) {
  const src = normalizePath(oldPath);
  const dst = normalizePath(newPath);
  const info = await statPath(src);
  if (info.kind === "file") {
    const bytes = await readFile(src);
    await writeFile(dst, bytes);
    await unlinkPath(src);
  } else {
    await makeDir(dst);
    const items = await readDir(src);
    for (const item of items) {
      await renamePath(item.path, `${dst}/${item.name}`);
    }
    await unlinkPath(src);
  }
  emitWatch("rename", dst, { oldPath: src });
  return { oldPath: src, newPath: dst };
}

function emitWatch(op, targetPath, extra = {}) {
  const event = { type: "opfs-change", op, path: targetPath, timestamp: Date.now(), ...extra };
  for (const w of watchers) {
    self.postMessage({ watchId: w, event });
  }
  if (eventsChannel) {
    eventsChannel.postMessage(event);
  }
}

self.onmessage = async (e) => {
  const { id, method, args = [] } = e.data || {};
  try {
    let result;
    switch (method) {
      case "init":
        await ensureBootLayout();
        result = { ok: true, dirs: BASE_DIRS };
        break;
      case "read":
        result = await readFile(args[0]);
        break;
      case "write":
        result = await writeFile(args[0], args[1]);
        break;
      case "readdir":
        result = await readDir(args[0] || "/");
        break;
      case "mkdir":
        result = await makeDir(args[0]);
        break;
      case "stat":
        result = await statPath(args[0]);
        break;
      case "rename":
        result = await renamePath(args[0], args[1]);
        break;
      case "unlink":
        result = await unlinkPath(args[0]);
        break;
      case "watch":
        watchers.add(args[0] || "default");
        result = { watching: true };
        break;
      default:
        throw new Error(`Unknown OPFS RPC method: ${method}`);
    }
    if (result instanceof Uint8Array) {
      self.postMessage({ id, ok: true, result }, [result.buffer]);
    } else {
      self.postMessage({ id, ok: true, result });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
};
