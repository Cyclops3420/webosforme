/**
 * Built-in macOS-style Frosted Glass Modals (replaces browser prompt/alert/confirm).
 */

function createModal({ title, message = "", bodyHtml = "", buttons = [] }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "os-modal-backdrop";
    backdrop.dataset.agentIgnore = "true";

    const card = document.createElement("div");
    card.className = "os-modal-card";
    card.innerHTML = `
      <div class="os-modal-title">${title}</div>
      ${message ? `<div class="os-modal-msg">${message}</div>` : ""}
      ${bodyHtml}
      <div class="os-modal-actions"></div>
    `;

    const actionsEl = card.querySelector(".os-modal-actions");
    const close = (val) => {
      backdrop.remove();
      resolve(val);
    };

    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.className = `os-modal-btn${b.primary ? " primary" : ""}${b.danger ? " danger" : ""}`;
      btn.textContent = b.label;
      btn.addEventListener("click", () => close(b.value(card)));
      actionsEl.appendChild(btn);
    }

    backdrop.addEventListener("pointerdown", (e) => {
      if (e.target === backdrop) close(null);
    });

    backdrop.appendChild(card);
    document.body.appendChild(backdrop);

    const input = card.querySelector("input");
    if (input) {
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const primary = buttons.find((b) => b.primary);
          if (primary) close(primary.value(card));
        } else if (e.key === "Escape") {
          close(null);
        }
      });
    }
  });
}

export function osPrompt({ title = "Input", message = "", defaultValue = "", placeholder = "" }) {
  const safeVal = String(defaultValue).replace(/"/g, "&quot;");
  const safePh = String(placeholder).replace(/"/g, "&quot;");
  return createModal({
    title,
    message,
    bodyHtml: `<input type="text" class="os-modal-input" value="${safeVal}" placeholder="${safePh}" />`,
    buttons: [
      { label: "Cancel", value: () => null },
      { label: "OK", primary: true, value: (card) => card.querySelector("input").value },
    ],
  });
}

export function osAlert({ title = "Notice", message = "" }) {
  return createModal({
    title,
    message,
    buttons: [{ label: "OK", primary: true, value: () => true }],
  });
}

export function osConfirm({ title = "Confirm", message = "", confirmLabel = "Confirm", danger = false }) {
  return createModal({
    title,
    message,
    buttons: [
      { label: "Cancel", value: () => false },
      { label: confirmLabel, primary: !danger, danger, value: () => true },
    ],
  });
}
