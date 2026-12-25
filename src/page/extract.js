/* Extract Image: pick an element, list every image source inside it (img, srcset,
 * picture, CSS background, inline SVG, canvas), then export the best one as PNG,
 * copy it, or open it in the crop editor. */
(() => {
  "use strict";
  if (window.__fidelioExtractActive && document.querySelector("[data-fidelio]")) return;
  window.__fidelioExtractActive = true;

  const api = globalThis.browser || globalThis.chrome;
  const boot = window.__fidelioBoot || {};
  const G = window.FidelioLib.geometry;
  const IM = window.FidelioLib.images;
  const SH = window.FidelioShadow;
  const H = window.FidelioHover;
  const h = SH.h;

  const CSS = `
    .card{position:fixed;width:330px;max-height:80vh;overflow:auto;display:flex;flex-direction:column;gap:10px;
      background:#16161a;color:#fff;padding:14px;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.5)}
    .card h2{margin:0;font-size:14px;font-weight:600}
    .list{display:flex;flex-direction:column;gap:4px}
    .list button{display:flex;justify-content:space-between;gap:8px;text-align:left;background:#24242b;padding:6px 8px}
    .list button span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.75;font-size:12px}
    .row{display:flex;gap:6px;flex-wrap:wrap}
    .row button{background:#24242b;flex:1 1 auto}
    .row button.primary{background:#2f7cf6}
    .status{min-height:1.4em;opacity:.9;font-size:12.5px}
    .hint{opacity:.6;font-size:12px}`;

  let card = null;
  let activeUi = null;
  let block = [];

  function send(msg) {
    return api.runtime.sendMessage(msg).then((res) => {
      if (res && res.error) throw new Error(res.error);
      return res;
    });
  }

  function abs(u) {
    try {
      return new URL(u, document.baseURI).href;
    } catch (e) {
      return u;
    }
  }

  function loadImage(url, cors) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (cors) img.crossOrigin = "anonymous";
      const timer = setTimeout(() => reject(new Error("The image took too long to load")), 8000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error("The image could not be loaded"));
      };
      img.src = url;
    });
  }

  function drawToPng(src, w, hgt) {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = hgt;
    cv.getContext("2d").drawImage(src, 0, 0, w, hgt);
    return cv.toDataURL("image/png"); // throws SecurityError if the image is cross-origin and CORS-less
  }

  // Renders the element's area from the page itself. Used when the image is cross-origin.
  async function renderElement(el, scale) {
    const r = el.getBoundingClientRect();
    const rect = { x: r.left + scrollX, y: r.top + scrollY, width: Math.max(1, r.width), height: Math.max(1, r.height) };
    if (activeUi) activeUi.host.style.display = "none";
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try {
      const res = await send({ type: "fidelio:render", rect, scale });
      return res.dataUrl;
    } finally {
      if (activeUi) activeUi.host.style.display = "";
    }
  }

  function collect(root) {
    const out = [];
    let svgCount = 0;
    const nodes = [root, ...root.querySelectorAll("*")].slice(0, 2500);
    for (const n of nodes) {
      const tag = n.tagName;
      if (tag === "IMG") {
        const url = abs(n.currentSrc || n.src || "");
        if (url) out.push({ url, kind: "img", width: n.naturalWidth, height: n.naturalHeight, el: n });
        for (const c of IM.parseSrcset(n.getAttribute("srcset"))) {
          out.push({ url: abs(c.url), kind: "srcset", width: c.width, height: 0, el: n });
        }
      } else if (tag === "SOURCE" && n.parentElement && n.parentElement.tagName === "PICTURE") {
        const pic = n.parentElement;
        const img = pic.querySelector("img") || pic;
        for (const c of IM.parseSrcset(n.getAttribute("srcset"))) {
          out.push({ url: abs(c.url), kind: "picture", width: c.width, height: 0, el: img });
        }
      } else if (n instanceof SVGSVGElement) {
        const r = n.getBoundingClientRect();
        out.push({ key: "svg-" + ++svgCount, kind: "svg", vector: true, width: r.width, height: r.height, el: n });
      } else if (tag === "CANVAS") {
        out.push({ key: "canvas-" + ++svgCount, kind: "canvas", width: n.width, height: n.height, el: n });
      }
      const bg = getComputedStyle(n).backgroundImage;
      if (bg && bg !== "none") {
        for (const u of IM.urlsInCss(bg)) out.push({ url: abs(u), kind: "background", width: 0, height: 0, el: n });
      }
    }
    return out;
  }

  async function measure(list) {
    await Promise.all(
      list.map(async (c) => {
        if (!c.url || c.width > 0) return;
        try {
          const img = await loadImage(c.url, false);
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
        } catch (e) {}
      })
    );
    return IM.rank(list);
  }

  async function svgToPng(svg) {
    const r = svg.getBoundingClientRect();
    const k = 4;
    const w = Math.max(1, Math.round(r.width * k));
    const hgt = Math.max(1, Math.round(r.height * k));
    const clone = svg.cloneNode(true);
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(w));
    clone.setAttribute("height", String(hgt));
    const xml = new XMLSerializer().serializeToString(clone);
    const img = await loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml), false);
    try {
      return drawToPng(img, w, hgt);
    } catch (e) {
      return renderElement(svg, k);
    }
  }

  // Native density: how many device pixels the image has per CSS pixel it occupies.
  function nativeScale(c) {
    const cssW = c.el.getBoundingClientRect().width || 1;
    const natW = c.width || cssW;
    return Math.min(8, Math.max(1, natW / cssW));
  }

  async function toPng(c) {
    if (c.kind === "svg") return svgToPng(c.el);
    if (c.kind === "canvas") {
      try {
        return c.el.toDataURL("image/png");
      } catch (e) {
        return renderElement(c.el, 1);
      }
    }
    try {
      const img = await loadImage(c.url, true);
      return drawToPng(img, img.naturalWidth, img.naturalHeight);
    } catch (e) {
      // Cross-origin without CORS: draw what the page shows, at the image's own density.
      return renderElement(c.el, nativeScale(c));
    }
  }

  function closeCard() {
    if (card) card.host.remove();
    card = null;
    activeUi = null;
    for (const [type, fn] of block) removeEventListener(type, fn, true);
    block = [];
    removeEventListener("keydown", onKey, true);
    window.__fidelioExtractActive = false;
  }

  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeCard();
    }
  }

  function blockPage(e) {
    if (!e.composedPath().includes(card.host)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
  }

  function placeCard(el, node) {
    const r = el.getBoundingClientRect();
    const width = 330;
    let left = r.right + 12;
    if (left + width > innerWidth - 8) left = Math.max(8, r.left - width - 12);
    node.style.left = left + "px";
    node.style.top = Math.max(8, Math.min(r.top, innerHeight - 320)) + "px";
  }

  function openCard(el) {
    closeCard();
    window.__fidelioExtractActive = true;
    const ui = SH.create(CSS);
    card = ui;
    activeUi = ui;
    const host = G.hostOf(location.href);
    const stamp = G.fileStamp(new Date());

    const list = h("div", { class: "list" });
    const status = h("div", { class: "status" }, ["Scanning the element…"]);
    const btnDownload = h("button", { class: "primary" }, ["Download PNG"]);
    const btnCopy = h("button", {}, ["Copy"]);
    const btnEditor = h("button", {}, ["Open in editor"]);
    const btnClose = h("button", {}, ["Close"]);
    const node = h("div", { class: "card" }, [
      h("h2", {}, ["Extract image"]),
      list,
      h("div", { class: "row" }, [btnDownload, btnCopy, btnEditor, btnClose]),
      status,
      h("div", { class: "hint" }, ["Highest resolution first. Cross-origin images that block CORS are rendered from the page at their native density."])
    ]);
    ui.root.append(node);
    placeCard(el, node);

    let candidates = IM.rank(collect(el));
    let selected = 0;

    function renderList() {
      list.replaceChildren(
        ...candidates.map((c, i) => {
          const dims = c.width && c.height ? `${Math.round(c.width)}×${Math.round(c.height)}` : c.width ? `${Math.round(c.width)}w` : "size unknown";
          const tail = c.url ? c.url.split(/[?#]/)[0].split("/").pop() || c.url : "inline";
          const b = h("button", { "aria-pressed": i === selected ? "true" : "false", title: c.url || c.kind }, [
            h("span", {}, [`${c.kind} · ${dims}${c.vector ? " · vector" : ""}`]),
            h("span", {}, [tail])
          ]);
          b.addEventListener("click", () => {
            selected = i;
            renderList();
          });
          return b;
        })
      );
      if (!candidates.length) status.textContent = "No image found inside this element. Try a smaller element.";
    }

    renderList();
    measure(candidates.slice(0, 16)).then((ranked) => {
      if (card !== ui) return;
      const keep = candidates[selected] ? candidates[selected].url || candidates[selected].key : null;
      candidates = ranked;
      selected = Math.max(0, candidates.findIndex((c) => (c.url || c.key) === keep));
      renderList();
      status.textContent = candidates.length ? "" : status.textContent;
    });

    function current() {
      return candidates[selected];
    }

    async function withPng(fn) {
      const c = current();
      if (!c) return;
      status.textContent = "Preparing the PNG…";
      try {
        const url = await toPng(c);
        status.textContent = "";
        return fn(url, c);
      } catch (e) {
        status.textContent = "Could not read this image: " + ((e && e.message) || e);
      }
    }

    btnDownload.addEventListener("click", () =>
      withPng(async (url, c) => {
        const label = `image-${Math.round(c.width || 0)}x${Math.round(c.height || 0)}`;
        const filename = G.outputPath(G.FOLDER, host, stamp, label, "png");
        try {
          await send({ type: "fidelio:save", dataUrl: url, filename });
          status.textContent = "Saved";
        } catch (e) {
          status.textContent = "Could not save: " + ((e && e.message) || e);
        }
      })
    );

    btnCopy.addEventListener("click", () => {
      const c = current();
      if (!c) return;
      // The promise-valued item keeps the click's user activation alive while the PNG is prepared.
      const blobPromise = toPng(c).then((url) => fetch(url).then((r) => r.blob()));
      status.textContent = "Copying…";
      navigator.clipboard
        .write([new ClipboardItem({ "image/png": blobPromise })])
        .then(() => (status.textContent = "Copied PNG to the clipboard"))
        .catch((e) => (status.textContent = "Copy failed: " + ((e && e.message) || e)));
    });

    btnEditor.addEventListener("click", () =>
      withPng((url, c) => {
        closeCard();
        if (window.FidelioEditor) window.FidelioEditor.open(url, { host, stamp, label: `image-${Math.round(c.width || 0)}x${Math.round(c.height || 0)}` });
      })
    );

    btnClose.addEventListener("click", closeCard);

    for (const type of ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "auxclick"]) {
      addEventListener(type, blockPage, true);
      block.push([type, blockPage]);
    }
    addEventListener("keydown", onKey, true);
  }

  function elementAt(rect) {
    const cx = rect.x + rect.width / 2 - scrollX;
    const cy = rect.y + rect.height / 2 - scrollY;
    return document.elementFromPoint(cx, cy);
  }

  if (boot.initialRect) {
    const el = elementAt(boot.initialRect);
    if (el) openCard(el);
    else H.start({ onPick: openCard, onCancel: closeCard });
  } else {
    H.start({
      onPick: openCard,
      onCancel: () => {
        window.__fidelioExtractActive = false;
      }
    });
  }
})();
