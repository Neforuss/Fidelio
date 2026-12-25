/* Blur / Remove Elements: before a capture, click elements to blur them (keeps the
 * layout) or remove them (display:none). Undo, Restore all, Capture now, Done, Cancel.
 * Every change is recorded so it can be reverted exactly. */
(() => {
  "use strict";
  if (window.__fidelioBlurActive && document.querySelector("[data-fidelio]")) return;
  window.__fidelioBlurActive = true;

  const api = globalThis.browser || globalThis.chrome;
  const SH = window.FidelioShadow;
  const H = window.FidelioHover;
  const h = SH.h;

  const BLUR_PX = 8;

  const CSS = `
    .panel{left:50%;bottom:16px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;flex-wrap:wrap;justify-content:center}
    .panel .sep{width:1px;align-self:stretch;background:rgba(255,255,255,.18);margin:3px}
    .panel .status{padding:0 8px;opacity:.85;font-size:12px}`;

  let ui = null;
  let mode = "blur";
  let picker = null;
  const undo = []; // [{ el, prop, value, priority }]

  function apply(el) {
    if (!el || el === document.documentElement || el === document.body) return;
    const prop = mode === "blur" ? "filter" : "display";
    undo.push({
      el,
      prop,
      value: el.style.getPropertyValue(prop),
      priority: el.style.getPropertyPriority(prop)
    });
    if (mode === "blur") el.style.setProperty("filter", `blur(${BLUR_PX}px)`, "important");
    else el.style.setProperty("display", "none", "important");
    refresh();
  }

  function revertLast() {
    const entry = undo.pop();
    if (!entry) return;
    entry.el.style.setProperty(entry.prop, entry.value, entry.priority);
    if (!entry.value) entry.el.style.removeProperty(entry.prop);
    refresh();
  }

  function restoreAll() {
    while (undo.length) revertLast();
  }

  function refresh() {
    if (!ui) return;
    ui.root.querySelector(".count").textContent = `${undo.length} change${undo.length === 1 ? "" : "s"}`;
    ui.root.querySelector(".mode-blur").setAttribute("aria-pressed", String(mode === "blur"));
    ui.root.querySelector(".mode-remove").setAttribute("aria-pressed", String(mode === "remove"));
    ui.root.querySelector(".undo").disabled = undo.length === 0;
  }

  function closeUi() {
    if (ui) ui.host.remove();
    ui = null;
  }

  function finish(keepChanges) {
    if (picker) picker.stop();
    picker = null;
    closeUi();
    removeEventListener("keydown", onKey, true);
    if (!keepChanges) restoreAll();
    window.__fidelioBlurActive = false;
  }

  function sendCapture() {
    return api.runtime.sendMessage({ type: "fidelio:capture-viewport" });
  }

  function openPanel() {
    ui = SH.create(CSS);
    const status = h("span", { class: "status" }, ["Click elements on the page"]);
    const count = h("span", { class: "count" }, ["0 changes"]);
    const blurBtn = h("button", { class: "mode-blur", "aria-pressed": "true", title: "Blur the element" }, ["Blur"]);
    const removeBtn = h("button", { class: "mode-remove", "aria-pressed": "false", title: "Hide the element" }, ["Remove"]);
    const undoBtn = h("button", { class: "undo", title: "Undo the last change" }, ["Undo"]);
    const restoreBtn = h("button", { title: "Put everything back" }, ["Restore all"]);
    const captureBtn = h("button", { class: "primary", title: "Capture the visible area with these changes" }, ["Capture now"]);
    const doneBtn = h("button", { title: "Keep the changes and stop picking" }, ["Done"]);
    const cancelBtn = h("button", { title: "Esc: restore everything and close" }, ["Cancel"]);

    const panel = h("div", { class: "panel" }, [
      blurBtn, removeBtn, h("span", { class: "sep" }), undoBtn, restoreBtn, count,
      h("span", { class: "sep" }), captureBtn, doneBtn, cancelBtn, status
    ]);
    ui.root.append(panel);

    blurBtn.addEventListener("click", () => {
      mode = "blur";
      refresh();
    });
    removeBtn.addEventListener("click", () => {
      mode = "remove";
      refresh();
    });
    undoBtn.addEventListener("click", () => {
      revertLast();
    });
    restoreBtn.addEventListener("click", () => {
      restoreAll();
    });
    doneBtn.addEventListener("click", () => finish(true));
    cancelBtn.addEventListener("click", () => finish(false));
    captureBtn.addEventListener("click", async () => {
      // Keep the changes on screen until the capture has read the page, then restore them.
      status.textContent = "Capturing…";
      captureBtn.disabled = true;
      if (picker) picker.stop();
      picker = null;
      try {
        await sendCapture();
      } catch (e) {
        status.textContent = "Capture failed: " + ((e && e.message) || e);
        captureBtn.disabled = false;
        return;
      }
      restoreAll();
      status.textContent = "Captured. Changes restored.";
      captureBtn.disabled = false;
    });

    refresh();
  }

  function onKey(e) {
    if (e.key === "Escape") finish(false);
  }

  picker = H.start({
    keepOpen: true,
    hint: [
      "Click an element to ", ["blur"], " or ", ["remove"], " it · ", ["Undo"], " · ", ["Esc"], " restores and closes"
    ],
    onPick: (el) => {
      apply(el);
    },
    onCancel: () => finish(false)
  });
  openPanel();
  addEventListener("keydown", onKey, true);
})();
