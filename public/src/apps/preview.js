import { osAlert } from "../ui/modal.js";

/**
 * Preview & File Editor:
 * - Supports live editing and saving (Ctrl+S / Save button) for text, Markdown,
 *   code, shell scripts, JSON, HTML, and CSS files in OPFS or Local Folder.
 * - Supports Markdown Edit / Rendered Preview toggle.
 * - Supports Image and PDF previews.
 */
export async function openPreview({ windowManager, opfs, path = "/Documents/Welcome.md" }) {
  const fileName = path.split("/").pop() || "File";
  const win = windowManager.createWindow({
    appId: "preview",
    title: `Editor — ${fileName}`,
    width: 720,
    height: 520,
  });

  win.bodyEl.innerHTML = `<div class="preview-root"><div class="preview-loading">Loading ${path}…</div></div>`;
  const container = win.bodyEl.querySelector(".preview-root");

  let objectUrl = null;
  win.onClose = () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };

  try {
    const bytes = await opfs.read(path);
    const lower = path.toLowerCase();

    if (/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(lower)) {
      const mime = lower.endsWith(".svg") ? "image/svg+xml" : "image/png";
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      container.innerHTML = `<img class="preview-img" src="${objectUrl}" alt="${path}" />`;
      return win;
    }

    if (lower.endsWith(".pdf")) {
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      container.innerHTML = `<iframe class="preview-pdf" src="${objectUrl}"></iframe>`;
      return win;
    }

    // Safe Binary / Large File Guard (prevents tab crashes on .apk, .deb, .wasm, etc.)
    const sample = bytes.subarray(0, Math.min(4096, bytes.byteLength));
    let hasNull = false;
    for (let i = 0; i < sample.length; i++) {
      if (sample[i] === 0) {
        hasNull = true;
        break;
      }
    }
    const isBinaryExt = /\.(apk|deb|wasm|exe|bin|so|dll|tar|gz|xz|7z|dmg|iso)$/i.test(lower);
    if (isBinaryExt || hasNull || bytes.byteLength > 2 * 1024 * 1024) {
      const hexPreview = Array.from(bytes.subarray(0, 128))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");
      const magic = new TextDecoder("latin1").decode(bytes.subarray(0, 8)).replace(/[^\x20-\x7e]/g, ".");
      container.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:12px">
          <h3 style="margin:0">Binary / Package Inspector</h3>
          <div class="set-section">
            <div class="set-row"><span>File</span><strong>${path}</strong></div>
            <div class="set-row"><span>Size</span><strong>${(bytes.byteLength / 1024).toFixed(1)} KB</strong></div>
            <div class="set-row"><span>Magic Header</span><code>${magic}</code></div>
          </div>
          <pre class="preview-code" style="background:rgba(0,0,0,.35);padding:12px;border-radius:8px;max-height:220px;overflow:auto">${hexPreview}</pre>
        </div>
      `;
      return win;
    }

    // Editable text/code/Markdown file
    let text = new TextDecoder().decode(bytes);
    const isMd = lower.endsWith(".md");
    let previewMode = false;
    let dirty = false;

    container.style.padding = "0";
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.innerHTML = `
      <div class="ed-toolbar">
        <span class="ed-path" title="${path}">${path} <span id="ed-dirty" class="hidden">• Modified</span></span>
        <div style="display:flex;gap:6px">
          ${isMd ? `<button class="rf-btn" id="ed-toggle-md">Preview</button>` : ""}
          <button class="rf-btn ed-save-btn" id="ed-save">Save (Ctrl+S)</button>
        </div>
      </div>
      <textarea class="ed-textarea" id="ed-textarea" spellcheck="false"></textarea>
      <div class="preview-md ed-md-view hidden" id="ed-md-view"></div>
    `;

    const textarea = container.querySelector("#ed-textarea");
    const mdView = container.querySelector("#ed-md-view");
    const dirtyEl = container.querySelector("#ed-dirty");
    const saveBtn = container.querySelector("#ed-save");
    const mdToggle = container.querySelector("#ed-toggle-md");

    textarea.value = text;

    const saveFile = async () => {
      await opfs.write(path, textarea.value);
      dirty = false;
      dirtyEl.classList.add("hidden");
      saveBtn.textContent = "Saved ✓";
      setTimeout(() => { saveBtn.textContent = "Save (Ctrl+S)"; }, 1200);
    };

    textarea.addEventListener("input", () => {
      dirty = true;
      dirtyEl.classList.remove("hidden");
    });

    textarea.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveFile();
      }
    });

    saveBtn.addEventListener("click", saveFile);

    if (mdToggle) {
      mdToggle.addEventListener("click", () => {
        previewMode = !previewMode;
        mdToggle.textContent = previewMode ? "Edit" : "Preview";
        textarea.classList.toggle("hidden", previewMode);
        mdView.classList.toggle("hidden", !previewMode);
        if (previewMode) {
          mdView.innerHTML = renderBasicMarkdown(textarea.value);
        }
      });
    }
  } catch (err) {
    container.innerHTML = `<div class="preview-error">Cannot open ${path}: ${err.message}</div>`;
    osAlert({ title: "Editor Error", message: err.message });
  }

  return win;
}

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderBasicMarkdown(md) {
  return escapeHtml(md)
    .replace(/^### (.*)$/gm, "<h3>$1</h3>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/^# (.*)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/^- (.*)$/gm, "<li>$1</li>")
    .replace(/\n\n/g, "<br><br>");
}
