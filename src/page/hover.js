/* Element and area picker. Hover to highlight, click to pick, drag to draw an
 * area, the wheel or the arrow keys walk up (parent) and down (child), Enter picks
 * the highlighted element, Esc cancels. Every highlight is a static box. */
(() => {
  "use strict";
  if (window.FidelioHover) return;

  const SH = window.FidelioShadow;

  const CSS = `
    .box{position:fixed;display:none;box-sizing:border-box;border:2px solid #2f7cf6;background:rgba(47,124,246,.15);pointer-events:none}
    .tag{position:fixed;display:none;font:12px/1.4 system-ui,sans-serif;color:#fff;background:#1b4fa8;padding:3px 7px;
      border-radius:4px;white-space:nowrap;max-width:90vw;overflow:hidden;text-overflow:ellipsis}
    .hint{position:fixed;left:50%;top:12px;transform:translateX(-50%);font:12.5px/1.4 system-ui,sans-serif;color:#fff;
      background:rgba(22,22,26,.9);padding:6px 14px;border-radius:999px;white-space:nowrap;max-width:94vw;
      overflow:hidden;text-overflow:ellipsis;pointer-events:none}
    kbd{font:inherit;background:rgba(255,255,255,.18);border-radius:3px;padding:0 4px}`;

  // Hint parts: plain strings are text, one-item arrays are shown as keys.
  const DEFAULT_HINT = [
    "Click an element · or drag to draw an area · ", ["↑"], " parent · ", ["↓"], " child · ", ["Esc"], " cancel"
  ];

  const BLOCKED = ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "auxclick"];

  function fromEdges(x0, y0, x1, y1) {
    return {
      x: Math.round(Math.min(x0, x1)),
      y: Math.round(Math.min(y0, y1)),
      width: Math.max(1, Math.round(Math.abs(x1 - x0))),
      height: Math.max(1, Math.round(Math.abs(y1 - y0)))
    };
  }

  function elRect(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
  }

  function describe(el) {
    let s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    else if (el.classList.length) s += "." + [...el.classList].slice(0, 2).join(".");
    return s;
  }

  // opts: hint (parts), sizeLabel(w,h) -> string, keepOpen, onPick(el), onArea(rect), onCancel()
  function start(opts) {
    const o = Object.assign({ hint: DEFAULT_HINT, sizeLabel: null, keepOpen: false, onPick: null, onArea: null, onCancel: null }, opts || {});
    const ui = SH.create(CSS);
    const h = SH.h;
    const box = h("div", { class: "box" });
    const tag = h("div", { class: "tag" });
    const hint = h("div", { class: "hint" });
    hint.replaceChildren(...o.hint.map((p) => (typeof p === "string" ? p : h("kbd", {}, [p[0]]))));
    ui.root.append(box, tag, hint);

    let hovered = null;
    let history = [];
    let drag = null; // { kind: "pending" | "draw", px, py, rect }
    let stopped = false;
    const listeners = [];

    const isOurs = (e) => e.composedPath().includes(ui.host);
    const docPoint = (e) => ({ x: e.clientX + scrollX, y: e.clientY + scrollY });

    function on(type, fn, opts2) {
      addEventListener(type, fn, opts2 || true);
      listeners.push([type, fn, opts2 || true]);
    }

    function render() {
      let r = null;
      if (drag && drag.kind === "draw") r = drag.rect;
      else if (hovered && hovered.isConnected) r = elRect(hovered);
      if (!r) {
        box.style.display = "none";
        tag.style.display = "none";
        return;
      }
      const left = r.x - scrollX;
      const top = r.y - scrollY;
      Object.assign(box.style, {
        display: "block",
        left: left + "px",
        top: top + "px",
        width: r.width + "px",
        height: r.height + "px"
      });
      const w = Math.round(r.width);
      const hgt = Math.round(r.height);
      const label = o.sizeLabel ? o.sizeLabel(w, hgt) : `${w}×${hgt} px`;
      const name = drag && drag.kind === "draw" ? "area" : hovered ? describe(hovered) : "";
      tag.textContent = `${name}  ${label}`;
      tag.style.display = "block";
      const ty = top > 26 ? top - 24 : Math.min(top + r.height + 4, innerHeight - 24);
      tag.style.top = Math.max(2, ty) + "px";
      tag.style.left = Math.max(2, Math.min(left, innerWidth - 220)) + "px";
    }

    function stop() {
      if (stopped) return;
      stopped = true;
      for (const [type, fn, opts2] of listeners) removeEventListener(type, fn, opts2);
      ui.host.remove();
    }

    function finish(callback) {
      if (!o.keepOpen) stop();
      callback();
      if (!stopped) render();
    }

    function block(e) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }

    function onPointerDown(e) {
      if (isOurs(e)) return;
      block(e);
      if (e.button !== 0) return;
      const p = docPoint(e);
      drag = { kind: "pending", px: p.x, py: p.y, rect: null };
    }

    function onPointerMove(e) {
      if (drag) {
        const p = docPoint(e);
        if (drag.kind === "pending") {
          if (Math.hypot(p.x - drag.px, p.y - drag.py) < 5) return;
          drag.kind = "draw";
        }
        drag.rect = fromEdges(drag.px, drag.py, p.x, p.y);
        render();
        return;
      }
      if (isOurs(e)) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (el && el !== ui.host && el !== hovered) {
        hovered = el;
        history = [];
        render();
      }
    }

    function onPointerUp(e) {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!isOurs(e)) block(e);
      if (d.kind === "draw" && d.rect) {
        const rect = d.rect;
        if (o.onArea) return finish(() => o.onArea(rect));
        return render();
      }
      if (d.kind === "pending" && hovered) {
        const el = hovered;
        if (o.onPick) return finish(() => o.onPick(el));
      }
      render();
    }

    function onKey(e) {
      if (isOurs(e) && e.key !== "Escape") return;
      if (e.key === "Escape") {
        block(e);
        stop();
        if (o.onCancel) o.onCancel();
        return;
      }
      if (e.key === "ArrowUp") {
        block(e);
        if (hovered && hovered.parentElement) {
          history.push(hovered);
          hovered = hovered.parentElement;
          render();
        }
      } else if (e.key === "ArrowDown") {
        block(e);
        if (history.length) {
          hovered = history.pop();
          render();
        }
      } else if (e.key === "Enter") {
        block(e);
        if (hovered && o.onPick) {
          const el = hovered;
          finish(() => o.onPick(el));
        }
      }
    }

    // Wheel walks the tree. Shift+wheel still scrolls the page normally.
    function onWheel(e) {
      if (e.shiftKey || !hovered || e.deltaY === 0) return;
      e.preventDefault();
      if (e.deltaY < 0 && hovered.parentElement) {
        history.push(hovered);
        hovered = hovered.parentElement;
        render();
      } else if (e.deltaY > 0 && history.length) {
        hovered = history.pop();
        render();
      }
    }

    function blockPage(e) {
      if (!isOurs(e)) block(e);
    }

    on("pointerdown", onPointerDown);
    on("pointermove", onPointerMove);
    on("pointerup", onPointerUp);
    on("keydown", onKey);
    on("wheel", onWheel, { capture: true, passive: false });
    on("scroll", render);
    on("resize", render);
    for (const t of BLOCKED) on(t, blockPage);

    render();
    return { stop, render };
  }

  window.FidelioHover = { start, fromEdges, elRect, DEFAULT_HINT };
})();
