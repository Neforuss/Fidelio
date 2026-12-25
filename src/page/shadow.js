/* Shared overlay host. Every Fidelio overlay lives in a closed shadow root so the
 * page's CSS cannot restyle it. No transitions, no animations: everything is static. */
(() => {
  "use strict";
  if (window.FidelioShadow) return;

  const BASE_CSS = `
    *{box-sizing:border-box}
    .panel{position:fixed;font:13px/1.4 system-ui,sans-serif;color:#fff;background:rgba(22,22,26,.96);
      border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.4);padding:8px;pointer-events:auto}
    button{font:inherit;color:#fff;background:transparent;border:0;border-radius:5px;padding:7px 10px;cursor:pointer}
    button:hover{background:rgba(255,255,255,.14)}
    button:focus-visible{outline:2px solid #fff;outline-offset:1px}
    button.primary{background:#2f7cf6;font-weight:600}
    button.primary:hover{background:#4a8ff8}
    button[aria-pressed=true]{background:#2f7cf6}
    button:disabled{opacity:.4;cursor:default}
    input,select{font:inherit;color:#fff;background:rgba(255,255,255,.13);border:0;border-radius:5px;padding:5px 6px}
    kbd{font:inherit;background:rgba(255,255,255,.18);border-radius:3px;padding:0 4px}
    .toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);font:13px/1.4 system-ui,sans-serif;
      color:#fff;background:rgba(22,22,26,.96);padding:8px 14px;border-radius:8px;max-width:90vw;pointer-events:none}`;

  // Creates a full-viewport host that ignores pointer events except where a child opts back in.
  function create(css) {
    const host = document.createElement("div");
    host.setAttribute("data-fidelio", "");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = BASE_CSS + (css || "");
    root.append(style);
    (document.body || document.documentElement).appendChild(host);
    return { host, root, $: (sel) => root.querySelector(sel) };
  }

  // Element factory. Children are strings, Nodes, or arrays of them.
  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    for (const c of children || []) el.append(c);
    return el;
  }

  // Short status message that removes itself. Static: appears and disappears at once.
  function toast(text, ms) {
    const ui = create("");
    const box = h("div", { class: "toast" }, [text]);
    ui.root.append(box);
    setTimeout(() => ui.host.remove(), ms || 2500);
    return ui;
  }

  window.FidelioShadow = { create, h, toast };
})();
