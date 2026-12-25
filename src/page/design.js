/* Inspect Design: pick an element to see its fonts and colours on a static card.
 * Colours come from computed styles (text, background, border, gradient stops,
 * shadows) plus a palette sampled from the element's rendered pixels. Swatches can
 * be removed, extended with the eyedropper, and the whole card exports as one PNG. */
(() => {
  "use strict";
  if (window.__fidelioDesignActive && document.querySelector("[data-fidelio]")) return;
  window.__fidelioDesignActive = true;

  const api = globalThis.browser || globalThis.chrome;
  const boot = window.__fidelioBoot || {};
  const settings = boot.settings || {};
  const G = window.FidelioLib.geometry;
  const C = window.FidelioLib.color;
  const IM = window.FidelioLib.images;
  const SH = window.FidelioShadow;
  const H = window.FidelioHover;
  const h = SH.h;

  const CSS = `
    .card{position:fixed;width:340px;max-height:82vh;overflow:auto;display:flex;flex-direction:column;gap:10px;
      background:#16161a;color:#fff;padding:14px;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.5)}
    .card h2{margin:0;font-size:14px;font-weight:600}
    .card h3{margin:6px 0 2px;font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;opacity:.6}
    .kv{display:grid;grid-template-columns:90px 1fr;gap:3px 8px;font-size:12.5px}
    .kv b{font-weight:500;opacity:.7}
    .val{cursor:copy;font-variant-numeric:tabular-nums;border-radius:3px;padding:0 3px}
    .val:hover{background:rgba(255,255,255,.14)}
    .sw{display:flex;align-items:center;gap:8px;font-size:12.5px;padding:2px 0}
    .chip{width:18px;height:18px;border-radius:4px;border:1px solid rgba(255,255,255,.35);flex:none}
    .sw .x{margin-left:auto;padding:0 6px;background:#24242b}
    .palette{display:flex;flex-wrap:wrap;gap:4px}
    .palette .chip{width:26px;height:26px;cursor:copy}
    .row{display:flex;gap:6px;flex-wrap:wrap}
    .row button{background:#24242b;flex:1 1 auto}
    .row button.primary{background:#2f7cf6}
    .status{min-height:1.4em;opacity:.9;font-size:12.5px}
    .pixels{width:100%;cursor:crosshair;image-rendering:pixelated;display:none;border-radius:4px}
    .pixels.on{display:block}`;

  let ui = null;
  let el = null;
  let colors = [];   // [{ label, hex }], user-editable
  let palette = [];  // [{ hex, share }] sampled from pixels
  let sample = null; // HTMLCanvasElement with the element's pixels (for the pixel picker)
  let pickingPixel = false;
  let block = [];
  let fontInfo = null;

  function send(msg) {
    return api.runtime.sendMessage(msg).then((res) => {
      if (res && res.error) throw new Error(res.error);
      return res;
    });
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("The sample could not be decoded"));
      img.src = url;
    });
  }

  function docRect(node) {
    const r = node.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, width: Math.max(1, r.width), height: Math.max(1, r.height) };
  }

  async function renderElement(scale) {
    if (ui) ui.host.style.display = "none";
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    try {
      const res = await send({ type: "fidelio:render", rect: docRect(el), scale });
      return res.dataUrl;
    } finally {
      if (ui) ui.host.style.display = "";
    }
  }

  function fontSource(family) {
    if (/^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|emoji|math)$/i.test(family)) {
      return "System generic family";
    }
    const loaded = [...document.fonts].some(
      (f) => f.status === "loaded" && f.family.replace(/['"]/g, "").toLowerCase() === family.toLowerCase()
    );
    return loaded ? "Webfont (@font-face)" : "Local (installed on this device)";
  }

  function readStyles(node) {
    const cs = getComputedStyle(node);
    const family = cs.fontFamily.split(",")[0].trim().replace(/['"]/g, "");
    fontInfo = {
      family: cs.fontFamily,
      primary: family,
      weight: cs.fontWeight,
      size: cs.fontSize,
      lineHeight: cs.lineHeight,
      style: cs.fontStyle,
      source: fontSource(family)
    };
    const list = [];
    const add = (label, value) => {
      const parsed = C.parseColor(value);
      if (!parsed || parsed[3] === 0) return;
      list.push({ label, hex: C.toHex(parsed) });
    };
    add("Text", cs.color);
    add("Background", cs.backgroundColor);
    if (parseFloat(cs.borderTopWidth) > 0) add("Border", cs.borderTopColor);
    for (const hex of C.colorsInCss(cs.backgroundImage)) list.push({ label: "Gradient stop", hex });
    for (const hex of C.colorsInCss(cs.boxShadow)) list.push({ label: "Box shadow", hex });
    for (const hex of C.colorsInCss(cs.textShadow)) list.push({ label: "Text shadow", hex });
    const seen = new Set();
    return list.filter((c) => {
      const key = c.label + c.hex;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function pixelAt(canvas, x, y) {
    const data = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
    return C.toHex([data[0], data[1], data[2], data[3] / 255]);
  }

  async function samplePixels() {
    const url = await renderElement(1);
    const img = await loadImage(url);
    const cv = document.createElement("canvas");
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    cv.getContext("2d").drawImage(img, 0, 0);
    sample = cv;
    const data = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height);
    palette = C.palette(data.data, cv.width, cv.height, 6);
  }

  function copyText(text, status) {
    navigator.clipboard.writeText(text).then(
      () => (status.textContent = `Copied ${text}`),
      (e) => (status.textContent = "Copy failed: " + ((e && e.message) || e))
    );
  }

  function closeCard() {
    if (ui) ui.host.remove();
    ui = null;
    el = null;
    colors = [];
    palette = [];
    sample = null;
    pickingPixel = false;
    for (const [type, fn] of block) removeEventListener(type, fn, true);
    block = [];
    removeEventListener("keydown", onKey, true);
    window.__fidelioDesignActive = false;
  }

  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeCard();
    }
  }

  function blockPage(e) {
    if (ui && !e.composedPath().includes(ui.host)) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }
  }

  // Draws the element image and the design card onto one canvas.
  async function exportSheet(status) {
    const scale = Math.min(8, Math.max(1, G.effectiveScale(settings, devicePixelRatio)));
    status.textContent = "Rendering the export…";
    const url = await renderElement(scale);
    const img = await loadImage(url);
    const W = Math.max(img.naturalWidth, 560);
    const lines = [
      ["Fonts", ""],
      ["Family", fontInfo.primary],
      ["Size", `${fontInfo.size} · weight ${fontInfo.weight} · line height ${fontInfo.lineHeight}`],
      ["Source", fontInfo.source],
      ["Colours", ""]
    ];
    const pad = 20;
    const rowH = 22;
    const swatchRows = Math.ceil(palette.length / 8);
    const H2 = img.naturalHeight + pad * 2 + lines.length * rowH + colors.length * rowH + 40 + rowH + swatchRows * 34 + 20;
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H2;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H2);
    ctx.drawImage(img, Math.round((W - img.naturalWidth) / 2), pad);
    let y = img.naturalHeight + pad * 2;
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillStyle = "#111111";
    for (const [k, v] of lines) {
      if (v === "" && k !== "Colours") {
        ctx.font = "bold 13px system-ui, sans-serif";
        ctx.fillText(k, pad, y);
        ctx.font = "13px system-ui, sans-serif";
      } else if (k === "Colours") {
        ctx.font = "bold 13px system-ui, sans-serif";
        ctx.fillText(k, pad, y);
        ctx.font = "13px system-ui, sans-serif";
      } else {
        ctx.fillText(`${k}: ${v}`, pad, y);
      }
      y += rowH;
    }
    for (const c of colors) {
      ctx.fillStyle = c.hex;
      ctx.fillRect(pad, y - 13, 14, 14);
      ctx.fillStyle = "#111111";
      ctx.fillText(`${c.label}  ${c.hex}`, pad + 22, y);
      y += rowH;
    }
    y += 10;
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.fillText("Palette (sampled from pixels)", pad, y);
    y += rowH;
    palette.forEach((p, i) => {
      const x = pad + (i % 8) * 64;
      const row = Math.floor(i / 8);
      const top = y + row * 34;
      ctx.fillStyle = p.hex;
      ctx.fillRect(x, top, 28, 22);
      ctx.fillStyle = "#111111";
      ctx.font = "11px system-ui, sans-serif";
      ctx.fillText(p.hex, x + 32, top + 15);
      ctx.font = "13px system-ui, sans-serif";
    });
    return cv.toDataURL("image/png");
  }

  function openCard(target) {
    closeCard();
    el = target;
    ui = SH.create(CSS);
    colors = readStyles(el);
    const r = el.getBoundingClientRect();
    const status = h("div", { class: "status" }, ["Sampling pixels…"]);
    const pixels = h("canvas", { class: "pixels" });

    const fontRows = h("div", { class: "kv" }, [
      h("b", {}, ["Family"]), h("span", { class: "val", title: "Copy", "data-copy": fontInfo.primary }, [fontInfo.primary]),
      h("b", {}, ["Size"]), h("span", { class: "val", "data-copy": fontInfo.size }, [fontInfo.size]),
      h("b", {}, ["Weight"]), h("span", { class: "val", "data-copy": fontInfo.weight }, [fontInfo.weight]),
      h("b", {}, ["Line height"]), h("span", { class: "val", "data-copy": fontInfo.lineHeight }, [fontInfo.lineHeight]),
      h("b", {}, ["Source"]), h("span", {}, [fontInfo.source])
    ]);
    const colorList = h("div", {});
    const paletteBox = h("div", { class: "palette" });
    const btnAdd = h("button", {}, ["+ Add colour"]);
    const btnSave = h("button", { class: "primary" }, ["Save PNG"]);
    const btnClose = h("button", {}, ["Close"]);

    const node = h("div", { class: "card" }, [
      h("h2", {}, ["Design"]),
      h("h3", {}, ["Fonts"]),
      fontRows,
      h("h3", {}, ["Colours"]),
      colorList,
      h("h3", {}, ["Palette from pixels"]),
      paletteBox,
      pixels,
      h("div", { class: "row" }, [btnAdd, btnSave, btnClose]),
      status
    ]);
    ui.root.append(node);
    node.style.left = Math.max(8, Math.min(r.right + 12, innerWidth - 352)) + "px";
    node.style.top = Math.max(8, Math.min(r.top, innerHeight - 320)) + "px";

    function addColor(hex) {
      if (!colors.some((c) => c.hex === hex && c.label === "Added")) colors.push({ label: "Added", hex });
      renderColors();
    }

    function renderColors() {
      colorList.replaceChildren(
        ...(colors.length
          ? colors.map((c, i) => {
              const x = h("button", { class: "x", title: "Remove" }, ["×"]);
              x.addEventListener("click", () => {
                colors.splice(i, 1);
                renderColors();
              });
              return h("div", { class: "sw" }, [
                h("span", { class: "chip", style: `background:${c.hex}` }),
                h("span", { class: "val", "data-copy": c.hex, title: "Copy" }, [c.hex]),
                h("span", {}, [c.label]),
                x
              ]);
            })
          : [h("div", { class: "status" }, ["No colours found on this element."])])
      );
    }

    function renderPalette() {
      paletteBox.replaceChildren(
        ...palette.map((p) =>
          h("span", { class: "chip", title: `${p.hex} · ${Math.round(p.share * 100)}%`, "data-copy": p.hex, style: `background:${p.hex}` })
        )
      );
    }

    renderColors();
    renderPalette();

    node.addEventListener("click", (e) => {
      const t = e.target;
      if (t && t.dataset && t.dataset.copy) copyText(t.dataset.copy, status);
    });

    btnAdd.addEventListener("click", async () => {
      if (window.EyeDropper) {
        try {
          const res = await new window.EyeDropper().open();
          addColor(res.sRGBHex);
        } catch (e) {
          status.textContent = "Eyedropper cancelled";
        }
        return;
      }
      // No EyeDropper API here (Firefox): click a pixel of the sampled image instead.
      pickingPixel = !pickingPixel;
      pixels.classList.toggle("on", pickingPixel);
      status.textContent = pickingPixel ? "Click a pixel in the image below" : "";
      if (pickingPixel && sample) {
        pixels.width = sample.width;
        pixels.height = sample.height;
        pixels.getContext("2d").drawImage(sample, 0, 0);
      }
    });

    pixels.addEventListener("click", (e) => {
      if (!sample) return;
      const rect = pixels.getBoundingClientRect();
      const x = Math.floor(((e.clientX - rect.left) / rect.width) * sample.width);
      const y = Math.floor(((e.clientY - rect.top) / rect.height) * sample.height);
      addColor(pixelAt(sample, x, y));
      pickingPixel = false;
      pixels.classList.remove("on");
      status.textContent = "Added";
    });

    btnSave.addEventListener("click", async () => {
      try {
        const dataUrl = await exportSheet(status);
        const host = G.hostOf(location.href);
        const filename = G.outputPath(G.FOLDER, host, G.fileStamp(new Date()), "design", "png");
        await send({ type: "fidelio:save", dataUrl, filename });
        status.textContent = "Saved";
      } catch (e) {
        status.textContent = "Could not export: " + ((e && e.message) || e);
      }
    });

    btnClose.addEventListener("click", closeCard);

    for (const type of ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "auxclick"]) {
      addEventListener(type, blockPage, true);
      block.push([type, blockPage]);
    }
    addEventListener("keydown", onKey, true);

    samplePixels()
      .then(() => {
        if (!ui) return;
        renderPalette();
        status.textContent = palette.length ? "" : "No opaque pixels to sample.";
      })
      .catch((e) => {
        if (ui) status.textContent = "Palette unavailable: " + ((e && e.message) || e);
      });
  }

  H.start({
    onPick: openCard,
    onCancel: () => {
      window.__fidelioDesignActive = false;
    }
  });
})();
