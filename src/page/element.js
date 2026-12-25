/* Capture Element (Hi-Res): pick an element or draw an area, then either hand it
 * to the crop editor (default) or adjust the crop here first (when the editor is off). */
(() => {
  "use strict";
  // A flag left behind by an aborted run is ignored once no Fidelio overlay is on the page.
  if (window.__fidelioPickerActive && document.querySelector("[data-fidelio]")) return;
  window.__fidelioPickerActive = true;

  const api = globalThis.browser || globalThis.chrome;
  const boot = window.__fidelioBoot || {};
  const settings = boot.settings || {};
  const G = window.FidelioLib.geometry;
  const SH = window.FidelioShadow;
  const H = window.FidelioHover;
  const CROP = window.FidelioCrop;
  const h = SH.h;
  const outScale = G.effectiveScale(settings, devicePixelRatio);

  const CSS = `
    ${CROP.HANDLE_CSS}
    .box{pointer-events:auto}
    .bar{position:fixed;display:flex;align-items:center;gap:2px;font:12.5px/1 system-ui,sans-serif;color:#fff;
      background:rgba(22,22,26,.95);border-radius:8px;padding:4px;box-shadow:0 4px 18px rgba(0,0,0,.4);
      white-space:nowrap;pointer-events:auto}
    .bar label{display:flex;align-items:center;gap:5px;padding:0 6px}
    .bar input{width:44px;text-align:right}
    .size{padding:0 8px;opacity:.85;font-variant-numeric:tabular-nums}
    .sep{width:1px;align-self:stretch;background:rgba(255,255,255,.18);margin:3px}`;

  let ui = null;
  let sel = null;
  let base = null;
  let crop = null;
  let padInput = null;
  let picker = null;
  let blockers = [];

  function send(msg) {
    try {
      const p = api.runtime.sendMessage(msg);
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }

  function teardown() {
    if (crop) crop.destroy();
    crop = null;
    if (ui) ui.host.remove();
    ui = null;
    for (const [type, fn] of blockers) removeEventListener(type, fn, true);
    blockers = [];
    if (picker) picker.stop();
    picker = null;
    sel = null;
    base = null;
    window.__fidelioPickerActive = false;
  }

  // Sends the rect to the background. Waits two frames so the overlay is gone from the page first.
  function capture(rect) {
    const x = Math.max(0, rect.x);
    const y = Math.max(0, rect.y);
    const payload = {
      x,
      y,
      width: Math.max(1, Math.round(rect.width - (x - rect.x))),
      height: Math.max(1, Math.round(rect.height - (y - rect.y)))
    };
    teardown();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => send({ type: "fidelio:capture", rect: payload, dpr: devicePixelRatio }))
    );
  }

  function route(rect) {
    if (settings.editor === false && settings.adjust !== false) return adjustRect(rect);
    return capture(rect);
  }

  function startPick() {
    picker = H.start({
      sizeLabel: (w, hgt) => `${w}×${hgt} → ${Math.round(w * outScale)}×${Math.round(hgt * outScale)} px`,
      onPick: (el) => {
        picker = null;
        route(H.elRect(el));
      },
      onArea: (rect) => {
        picker = null;
        route(rect);
      },
      onCancel: () => {
        picker = null;
        teardown();
      }
    });
  }

  /* ---------- Pre-capture crop (editor off) ---------- */

  function layoutBar() {
    const bar = ui.root.querySelector(".bar");
    const left = sel.x - scrollX;
    const top = sel.y - scrollY;
    const bw = bar.offsetWidth || 420;
    const bh = bar.offsetHeight || 36;
    let by = top + sel.height + 10;
    if (by + bh > innerHeight - 8) by = top - bh - 10;
    if (by < 8) by = innerHeight - bh - 14;
    let bx = left + sel.width - bw;
    bx = Math.max(8, Math.min(bx, innerWidth - bw - 8));
    bar.style.left = bx + "px";
    bar.style.top = by + "px";
  }

  function render() {
    if (!ui || !sel) return;
    const box = ui.root.querySelector(".box");
    Object.assign(box.style, {
      display: "block",
      left: sel.x - scrollX + "px",
      top: sel.y - scrollY + "px",
      width: sel.width + "px",
      height: sel.height + "px"
    });
    const w = Math.round(sel.width);
    const hgt = Math.round(sel.height);
    ui.root.querySelector(".size").textContent = `${w}×${hgt} → ${Math.round(w * outScale)}×${Math.round(hgt * outScale)} px`;
    layoutBar();
  }

  function applyPadding() {
    const p = G.clampPadding(padInput.value);
    sel = { x: base.x - p, y: base.y - p, width: base.width + 2 * p, height: base.height + 2 * p };
    render();
  }

  function blockPage(e) {
    if (!e.composedPath().includes(ui.host)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
  }

  function onAdjustKey(e) {
    if (!ui) return;
    const ours = e.composedPath().includes(ui.host);
    if (ours && e.key !== "Escape" && e.key !== "Enter") return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      teardown();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopImmediatePropagation();
      capture(sel);
      return;
    }
    if (e.key === "Backspace") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (ui) ui.host.remove();
      ui = null;
      if (crop) crop.destroy();
      crop = null;
      sel = null;
      for (const [type, fn] of blockers) removeEventListener(type, fn, true);
      blockers = [];
      window.__fidelioPickerActive = true;
      startPick();
      return;
    }
    const step = e.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const [dx, dy] = moves[e.key];
      if (e.altKey) sel = { ...sel, width: Math.max(1, sel.width + dx), height: Math.max(1, sel.height + dy) };
      else sel = { ...sel, x: sel.x + dx, y: sel.y + dy };
      render();
    }
  }

  function adjustRect(rect) {
    base = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    sel = { ...base };
    ui = SH.create(CSS);
    const box = CROP.makeBox();
    padInput = h("input", { class: "pad", type: "number", min: "0", max: "128", value: "0", title: "Extra space around the element" });
    const bar = h("div", { class: "bar" }, [
      h("span", { class: "size" }),
      h("span", { class: "sep" }),
      h("label", {}, ["Padding ", padInput, " px"]),
      h("button", { class: "reset", title: "Back to the original edges" }, ["Reset"]),
      h("button", { class: "back", title: "Pick something else (Backspace)" }, ["Re-pick"]),
      h("span", { class: "sep" }),
      h("button", { class: "cancel", title: "Esc" }, ["Cancel"]),
      h("button", { class: "go primary", title: "Enter" }, ["Capture"])
    ]);
    ui.root.append(box, bar);

    crop = CROP.attach({
      root: ui.root,
      box,
      getSel: () => sel,
      setSel: (r) => {
        sel = r;
        render();
      },
      toPoint: (e) => ({ x: e.clientX + scrollX, y: e.clientY + scrollY }),
      getBounds: null
    });

    bar.querySelector(".go").addEventListener("click", () => capture(sel));
    bar.querySelector(".cancel").addEventListener("click", teardown);
    bar.querySelector(".back").addEventListener("click", () => {
      if (ui) ui.host.remove();
      ui = null;
      if (crop) crop.destroy();
      crop = null;
      for (const [type, fn] of blockers) removeEventListener(type, fn, true);
      blockers = [];
      sel = null;
      startPick();
    });
    bar.querySelector(".reset").addEventListener("click", () => {
      padInput.value = 0;
      applyPadding();
    });
    padInput.addEventListener("input", applyPadding);

    for (const type of ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "auxclick"]) {
      addEventListener(type, blockPage, true);
      blockers.push([type, blockPage]);
    }
    addEventListener("keydown", onAdjustKey, true);
    blockers.push(["keydown", onAdjustKey]);
    addEventListener("scroll", render, true);
    addEventListener("resize", render, true);
    blockers.push(["scroll", render], ["resize", render]);
    render();
  }

  if (boot.initialRect) route(boot.initialRect);
  else startPick();
})();
