/* Crop and Export editor. Opens after a capture (unless turned off in settings).
 * Static crop box with handles, Padding 0-128 px, Shift keeps proportions, arrow
 * keys nudge (Alt resizes), PNG / WebP / JPEG with a quality slider, Copy and Download.
 * Exposes window.FidelioEditor.open(dataUrl, { host, stamp, label }). */
(() => {
  "use strict";
  if (window.FidelioEditor) return;

  const api = globalThis.browser || globalThis.chrome;
  const G = window.FidelioLib.geometry;
  const SH = window.FidelioShadow;
  const CROP = window.FidelioCrop;
  const h = SH.h;

  const CSS = `
    ${CROP.HANDLE_CSS}
    .wrap{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;gap:18px;
      background:rgba(10,10,12,.82);pointer-events:auto;font:13px/1.4 system-ui,sans-serif;color:#fff}
    .stage{position:relative;flex:none;background:#2b2b30;user-select:none;cursor:crosshair}
    .img{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;user-select:none;-webkit-user-drag:none}
    .panel{width:270px;display:flex;flex-direction:column;gap:10px;background:#16161a;padding:14px;border-radius:10px}
    .panel h2{margin:0;font-size:14px;font-weight:600}
    .panel label{display:flex;justify-content:space-between;align-items:center;gap:8px}
    .panel select,.panel input{font:inherit;color:#fff;background:#24242b;border:0;border-radius:5px;padding:5px 6px}
    .panel input[type=number]{width:72px;text-align:right}
    .panel input[type=range]{width:120px;padding:0;background:transparent}
    .row{display:flex;gap:6px;flex-wrap:wrap}
    .row button{flex:1 1 auto}
    .size{font-variant-numeric:tabular-nums;opacity:.9}
    .hint{opacity:.65;font-size:12px}
    .status{min-height:1.4em;opacity:.9}
    .panel button{background:#24242b}
    .panel button.primary{background:#2f7cf6}
    .panel button:hover{background:#34343d}
    .panel button.primary:hover{background:#4a8ff8}`;

  const FILLS = [["transparent", "Transparent"], ["#ffffff", "White"], ["#000000", "Black"]];
  const BLOCKED = ["mousedown", "mouseup", "click", "dblclick", "contextmenu", "auxclick"];

  let session = null;

  function open(dataUrl, meta) {
    if (session) session.close();
    const img = new Image();
    img.onload = () => {
      session = build(img, dataUrl, meta || {});
    };
    img.onerror = () => SH.toast("Fidelio could not open the screenshot in the editor.", 4000);
    img.src = dataUrl;
  }

  function build(img, dataUrl, meta) {
    const W = img.naturalWidth;
    const HH = img.naturalHeight;
    const ui = SH.create(CSS);

    // Fit the image into the space left beside the panel, never upscaled.
    const ds = Math.max(0.05, Math.min(1, (innerWidth - 340) / W, (innerHeight - 56) / HH));
    const stage = h("div", { class: "stage" });
    stage.style.width = W * ds + "px";
    stage.style.height = HH * ds + "px";
    const picture = h("img", { class: "img", alt: "" });
    picture.src = dataUrl;
    const box = CROP.makeBox();
    stage.append(picture, box);

    const formatSel = h("select", { title: "Output format" }, [
      h("option", { value: "png" }, ["PNG (lossless)"]),
      h("option", { value: "webp" }, ["WebP"]),
      h("option", { value: "jpeg" }, ["JPEG"])
    ]);
    const qualityRange = h("input", { type: "range", min: "50", max: "100", step: "1", value: "92" });
    const qualityValue = h("span", {}, ["92"]);
    const qualityRow = h("label", {}, ["Quality", h("span", {}, [qualityRange, " ", qualityValue])]);
    const padInput = h("input", { type: "number", min: "0", max: "128", step: "1", value: "0" });
    const fillSel = h("select", { title: "Padding colour" }, FILLS.map(([v, t]) => h("option", { value: v }, [t])));
    const sizeLine = h("div", { class: "size" });
    const status = h("div", { class: "status" });

    const btnReset = h("button", { title: "Crop to the full image" }, ["Reset crop"]);
    const btnCopy = h("button", { title: "Copy the result as PNG" }, ["Copy"]);
    const btnSave = h("button", { class: "primary", title: "Enter" }, ["Download"]);
    const btnClose = h("button", { title: "Esc" }, ["Close"]);

    const panel = h("div", { class: "panel" }, [
      h("h2", {}, ["Crop & export"]),
      sizeLine,
      h("label", {}, ["Format", formatSel]),
      qualityRow,
      h("label", {}, ["Padding (px)", padInput]),
      h("label", {}, ["Padding colour", fillSel]),
      h("div", { class: "row" }, [btnReset, btnCopy, btnSave, btnClose]),
      status,
      h("div", { class: "hint" }, ["Drag edges or corners, drag inside to move. Shift keeps proportions. Arrows nudge (Alt resizes). Enter downloads, Esc closes."])
    ]);
    const wrap = h("div", { class: "wrap" }, [stage, panel]);
    ui.root.append(wrap);

    let sel = { x: 0, y: 0, width: W, height: HH };

    function setStatus(text) {
      status.textContent = text;
    }

    function syncFormat() {
      const lossy = G.formatSpec(formatSel.value).lossy;
      qualityRow.style.display = lossy ? "flex" : "none";
      const jpeg = formatSel.value === "jpeg";
      fillSel.disabled = jpeg;
      if (jpeg) fillSel.value = "#ffffff";
    }

    function render() {
      Object.assign(box.style, {
        display: "block",
        left: sel.x * ds + "px",
        top: sel.y * ds + "px",
        width: sel.width * ds + "px",
        height: sel.height * ds + "px"
      });
      const pad = G.clampPadding(padInput.value);
      sizeLine.textContent = `${sel.width}×${sel.height} px → ${sel.width + 2 * pad}×${sel.height + 2 * pad} px`;
    }

    function setSel(r) {
      const x = Math.max(0, Math.min(W - 1, Math.round(r.x)));
      const y = Math.max(0, Math.min(HH - 1, Math.round(r.y)));
      const width = Math.max(1, Math.min(W - x, Math.round(r.width)));
      const height = Math.max(1, Math.min(HH - y, Math.round(r.height)));
      sel = { x, y, width, height };
      render();
    }

    const crop = CROP.attach({
      root: ui.root,
      box,
      getSel: () => sel,
      setSel,
      toPoint: (e) => {
        const rect = stage.getBoundingClientRect();
        return { x: (e.clientX - rect.left) / ds, y: (e.clientY - rect.top) / ds };
      },
      getBounds: () => ({ w: W, h: HH })
    });

    // Renders the output canvas. Falls back to PNG when the browser cannot encode the chosen format.
    function outputCanvas() {
      const pad = G.clampPadding(padInput.value);
      const canvas = document.createElement("canvas");
      canvas.width = sel.width + 2 * pad;
      canvas.height = sel.height + 2 * pad;
      const ctx = canvas.getContext("2d");
      const fill = formatSel.value === "jpeg" ? "#ffffff" : fillSel.value;
      if (fill !== "transparent") {
        ctx.fillStyle = fill;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, sel.x, sel.y, sel.width, sel.height, pad, pad, sel.width, sel.height);
      return canvas;
    }

    function encode() {
      const spec = G.formatSpec(formatSel.value);
      const canvas = outputCanvas();
      const url = canvas.toDataURL(spec.mime, Number(qualityRange.value) / 100);
      if (url.startsWith("data:" + spec.mime)) return { url, ext: spec.ext, fellBack: false };
      return { url: canvas.toDataURL("image/png"), ext: "png", fellBack: true };
    }

    async function download() {
      setStatus("Saving…");
      const out = encode();
      const label = meta.label || "capture";
      const name = G.outputPath(G.FOLDER, meta.host || "page", meta.stamp || G.fileStamp(new Date()), label, out.ext);
      try {
        const res = await api.runtime.sendMessage({ type: "fidelio:save", dataUrl: out.url, filename: name });
        if (res && res.error) setStatus("Could not save: " + res.error);
        else setStatus(out.fellBack ? "Saved as PNG (this browser can't write WebP)" : "Saved");
      } catch (e) {
        setStatus("Could not save: " + ((e && e.message) || e));
      }
    }

    function copy() {
      // A promise-valued ClipboardItem keeps the click's user activation alive while the PNG encodes.
      const pngPromise = new Promise((resolve, reject) =>
        outputCanvas().toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), "image/png")
      );
      setStatus("Copying…");
      navigator.clipboard
        .write([new ClipboardItem({ "image/png": pngPromise })])
        .then(() => setStatus("Copied PNG to the clipboard"))
        .catch((e) => setStatus("Copy failed: " + ((e && e.message) || e)));
    }

    function close() {
      crop.destroy();
      removeEventListener("keydown", onKey, true);
      for (const type of BLOCKED) removeEventListener(type, blockPage, true);
      ui.host.remove();
      if (session && session.close === close) session = null;
    }

    function nudge(key, shift, alt) {
      const step = shift ? 10 : 1;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const m = moves[key];
      if (!m) return false;
      if (alt) setSel({ x: sel.x, y: sel.y, width: sel.width + m[0], height: sel.height + m[1] });
      else setSel({ x: sel.x + m[0], y: sel.y + m[1], width: sel.width, height: sel.height });
      return true;
    }

    function onKey(e) {
      const ours = e.composedPath().includes(ui.host);
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        close();
        return;
      }
      if (ours && !["Enter"].includes(e.key) && !e.key.startsWith("Arrow")) return;
      if (e.key === "Enter" && !(e.target && e.target.type === "range")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        download();
        return;
      }
      if (e.key.startsWith("Arrow") && !ours) {
        if (nudge(e.key, e.shiftKey, e.altKey)) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }
    }

    // Page clicks must not reach the page while the editor is open.
    function blockPage(e) {
      if (!e.composedPath().includes(ui.host)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    }
    for (const type of BLOCKED) addEventListener(type, blockPage, true);
    addEventListener("keydown", onKey, true);

    formatSel.value = "png";
    formatSel.addEventListener("change", () => {
      syncFormat();
      render();
    });
    qualityRange.addEventListener("input", () => {
      qualityValue.textContent = qualityRange.value;
    });
    padInput.addEventListener("input", render);
    fillSel.addEventListener("change", render);
    btnReset.addEventListener("click", () => setSel({ x: 0, y: 0, width: W, height: HH }));
    btnCopy.addEventListener("click", copy);
    btnSave.addEventListener("click", download);
    btnClose.addEventListener("click", close);

    syncFormat();
    render();
    setStatus("");
    return { close, sel: () => sel };
  }

  window.FidelioEditor = { open };

  api.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "fidelio:show-editor") {
      open(msg.dataUrl, { host: msg.host, stamp: msg.stamp, label: msg.label });
    }
    return undefined;
  });
})();
