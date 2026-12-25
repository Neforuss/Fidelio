/* Shared crop box: edge and corner handles, drag to move, Shift keeps the aspect
 * ratio. Works in any coordinate space the owner supplies (document CSS px for
 * the picker, image pixels for the editor). Exposes FidelioCrop.attach. */
(() => {
  "use strict";
  if (window.FidelioCrop) return;

  function fromEdges(l, t, r, b) {
    return { x: Math.min(l, r), y: Math.min(t, b), width: Math.max(1, Math.abs(r - l)), height: Math.max(1, Math.abs(b - t)) };
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // opts: root (shadow root), box (element containing [data-h] handles),
  //       getSel() -> {x,y,width,height}, setSel(rect), toPoint(event) -> {x,y},
  //       getBounds() -> null | {w,h}
  function attach(opts) {
    let drag = null;

    function handleOf(e) {
      const el = e.target && e.target.closest ? e.target.closest("[data-h]") : null;
      return el ? el.dataset.h : null;
    }

    function onDown(e) {
      if (e.button !== 0) return;
      const hd = handleOf(e);
      if (!hd && e.target !== opts.box) return;
      e.preventDefault();
      const p = opts.toPoint(e);
      drag = { handle: hd || "move", px: p.x, py: p.y, start: Object.assign({}, opts.getSel()) };
      try { e.target.setPointerCapture(e.pointerId); } catch (err) {}
    }

    function apply(dx, dy, shift) {
      const s = drag.start;
      const bounds = opts.getBounds ? opts.getBounds() : null;
      const hd = drag.handle;
      let l = s.x, t = s.y, r = s.x + s.width, b = s.y + s.height;

      if (hd === "move") {
        l += dx; r += dx; t += dy; b += dy;
        if (bounds) {
          const w = r - l, hgt = b - t;
          l = clamp(l, 0, bounds.w - w);
          t = clamp(t, 0, bounds.h - hgt);
          r = l + w;
          b = t + hgt;
        }
      } else {
        if (hd.includes("w")) l += dx;
        if (hd.includes("e")) r += dx;
        if (hd.includes("n")) t += dy;
        if (hd.includes("s")) b += dy;
        if (shift && hd.length === 2) {
          const ratio = s.width / s.height;
          let w = r - l;
          let hgt = b - t;
          if (Math.abs(w) / ratio >= Math.abs(hgt)) hgt = Math.sign(hgt || 1) * Math.abs(w) / ratio;
          else w = Math.sign(w || 1) * Math.abs(hgt) * ratio;
          if (hd.includes("n")) t = b - hgt; else b = t + hgt;
          if (hd.includes("w")) l = r - w; else r = l + w;
        }
        if (bounds) {
          l = clamp(l, 0, bounds.w);
          r = clamp(r, 0, bounds.w);
          t = clamp(t, 0, bounds.h);
          b = clamp(b, 0, bounds.h);
        }
      }
      opts.setSel(fromEdges(l, t, r, b));
    }

    function onMove(e) {
      if (!drag) return;
      const p = opts.toPoint(e);
      apply(p.x - drag.px, p.y - drag.py, e.shiftKey);
    }

    function onUp() {
      drag = null;
    }

    opts.root.addEventListener("pointerdown", onDown);
    opts.root.addEventListener("pointermove", onMove);
    opts.root.addEventListener("pointerup", onUp);
    opts.root.addEventListener("pointercancel", onUp);

    return {
      destroy() {
        opts.root.removeEventListener("pointerdown", onDown);
        opts.root.removeEventListener("pointermove", onMove);
        opts.root.removeEventListener("pointerup", onUp);
        opts.root.removeEventListener("pointercancel", onUp);
      }
    };
  }

  const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  const HANDLE_CSS = `
    .box{position:absolute;box-sizing:border-box;border:1.5px solid #fff;outline:1px solid rgba(0,0,0,.55);
      box-shadow:0 0 0 100000px rgba(0,0,0,.45);pointer-events:auto;cursor:move}
    .h{position:absolute;width:12px;height:12px;box-sizing:border-box;background:#fff;border:1.5px solid #2f7cf6;
      border-radius:2px;pointer-events:auto}
    .h[data-h=nw]{left:-7px;top:-7px;cursor:nwse-resize}
    .h[data-h=n]{left:calc(50% - 6px);top:-7px;cursor:ns-resize}
    .h[data-h=ne]{right:-7px;top:-7px;cursor:nesw-resize}
    .h[data-h=e]{right:-7px;top:calc(50% - 6px);cursor:ew-resize}
    .h[data-h=se]{right:-7px;bottom:-7px;cursor:nwse-resize}
    .h[data-h=s]{left:calc(50% - 6px);bottom:-7px;cursor:ns-resize}
    .h[data-h=sw]{left:-7px;bottom:-7px;cursor:nesw-resize}
    .h[data-h=w]{left:-7px;top:calc(50% - 6px);cursor:ew-resize}`;

  // A box element with its eight handles already attached.
  function makeBox() {
    const box = document.createElement("div");
    box.className = "box";
    for (const d of HANDLES) {
      const hd = document.createElement("div");
      hd.className = "h";
      hd.setAttribute("data-h", d);
      box.appendChild(hd);
    }
    return box;
  }

  window.FidelioCrop = { attach, makeBox, HANDLE_CSS, fromEdges };
})();
