/* Capture pipeline: element, visible area and full page renders, encoding,
 * and delivery (crop editor or direct save). Browser-specific rendering comes
 * from render.js (openRenderer, toDownloadUrl, copyPngToClipboard). */

const FIDELIO_EDITOR_FILES = ["lib/geometry.js", "page/shadow.js", "page/crop.js", "page/editor.js"];

const fidelioSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const fidelioFmtScale = (s) => String(Math.round(s * 100) / 100);

function fidelioMakeCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function fidelioCanvasBlob(canvas, mime, quality) {
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: mime, quality: quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the image"))), mime, quality)
  );
}

async function blobToDataUrl(blob) {
  const b64 = FIDELIO_SEAL.toBase64(new Uint8Array(await blob.arrayBuffer()));
  return `data:${blob.type || "image/png"};base64,${b64}`;
}

async function dataUrlToBlob(dataUrl) {
  return (await fetch(dataUrl)).blob();
}

// One render of a document-coordinate rect at `scale`, as a PNG blob.
async function renderArea(tabId, rect, scale) {
  const renderer = await openRenderer(tabId, scale);
  try {
    return await renderer.shot(rect);
  } finally {
    await renderer.close();
  }
}

// Re-encodes the PNG into png | webp | jpeg. Falls back to PNG when the
// browser cannot encode the requested type (Firefox has no WebP encoder).
async function encodeAs(blob, format, quality) {
  if (!format || format === "png") return { blob, ext: "png", mime: "image/png" };
  const spec = FIDELIO_GEO.formatSpec(format);
  const bitmap = await createImageBitmap(blob);
  const canvas = fidelioMakeCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d");
  if (format === "jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, bitmap.width, bitmap.height);
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const out = await fidelioCanvasBlob(canvas, spec.mime, FIDELIO_GEO.clamp(quality, 0.5, 1));
  if (out.type !== spec.mime) {
    fidelioNotify("Saved as PNG", `This browser can't encode ${spec.ext.toUpperCase()} images, so the screenshot was saved as PNG.`);
    return { blob, ext: "png", mime: "image/png" };
  }
  return { blob: out, ext: spec.ext, mime: spec.mime };
}

async function saveBlob(blob, path, saveAs) {
  const url = await toDownloadUrl(blob);
  await FIDELIO_API.downloads.download({ url, filename: path, saveAs: !!saveAs });
}

async function captureElement(tab, rect, dpr, settings) {
  const snapped = FIDELIO_GEO.snapRect(rect);
  const wanted = FIDELIO_GEO.effectiveScale(settings, dpr);
  const lim = FIDELIO_GEO.limitScale(snapped.width, snapped.height, wanted);
  if (lim.reduced) {
    fidelioNotify(
      "Element is very large",
      `Captured at ${fidelioFmtScale(lim.scale)}× instead of ${fidelioFmtScale(wanted)}× to stay within the browser's image size limit.`
    );
  }
  const blob = await renderArea(tab.id, snapped, lim.scale);
  return { blob, label: `element@${fidelioFmtScale(lim.scale)}x` };
}

async function captureViewport(tab, settings, info) {
  const preset = FIDELIO_GEO.presetSize(settings.preset, { w: settings.customW, h: settings.customH });
  const view = { x: info.scrollX, y: info.scrollY, width: info.innerWidth, height: info.innerHeight };

  if (preset) {
    // The visible area is scaled to fit the preset and centred on the page's own background colour.
    const fit = FIDELIO_GEO.fitRect(info.innerWidth, info.innerHeight, preset.w, preset.h);
    const lim = FIDELIO_GEO.limitScale(info.innerWidth, info.innerHeight, fit.scale);
    const blob = await renderArea(tab.id, view, lim.scale);
    const bitmap = await createImageBitmap(blob);
    const canvas = fidelioMakeCanvas(preset.w, preset.h);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = info.bg;
    ctx.fillRect(0, 0, preset.w, preset.h);
    ctx.drawImage(bitmap, fit.x, fit.y, fit.w, fit.h);
    bitmap.close();
    return { blob: await fidelioCanvasBlob(canvas, "image/png"), label: `visible-${preset.label}` };
  }

  const wanted = FIDELIO_GEO.effectiveScale(settings, info.dpr);
  const lim = FIDELIO_GEO.limitScale(view.width, view.height, wanted);
  if (lim.reduced) {
    fidelioNotify("Visible area is very large", `Captured at ${fidelioFmtScale(lim.scale)}× instead of ${fidelioFmtScale(wanted)}×.`);
  }
  const blob = await renderArea(tab.id, view, lim.scale);
  return { blob, label: `visible@${fidelioFmtScale(lim.scale)}x` };
}

async function captureFullPage(tab, settings, info) {
  const W = info.pageW;
  const H = info.pageH;
  const vh = info.innerHeight;
  const preset = FIDELIO_GEO.presetSize(settings.preset, { w: settings.customW, h: settings.customH });

  // A preset fits the page width; the height follows the page's proportions.
  const wanted = preset ? preset.w / W : FIDELIO_GEO.effectiveScale(settings, info.dpr);
  const lim = FIDELIO_GEO.limitScale(W, H, wanted);
  if (lim.reduced) {
    fidelioNotify("Page is very large", `Captured at ${fidelioFmtScale(lim.scale)}× instead of ${fidelioFmtScale(wanted)}× to stay within the browser's image size limit.`);
  }
  const s = lim.scale;
  const outW = Math.max(1, Math.round(W * s));
  const outH = Math.max(1, Math.round(H * s));
  const canvas = fidelioMakeCanvas(outW, outH);
  const ctx = canvas.getContext("2d");
  const bands = FIDELIO_GEO.planSlices(H, vh);

  const renderer = await openRenderer(tab.id, s);
  try {
    for (let i = 0; i < bands.length; i++) {
      const actualY = await pageCall(tab.id, fidelioScrollTo, [bands[i]]);
      await fidelioSleep(350); // lazy images and sticky layout settle after each scroll
      const height = Math.min(vh, H - actualY);
      const blob = await renderer.shot({ x: 0, y: actualY, width: W, height });
      const bitmap = await createImageBitmap(blob);
      ctx.drawImage(bitmap, 0, Math.round(actualY * s));
      bitmap.close();
      // Fixed and sticky chrome is drawn once, in the first band; later bands must not repeat it.
      if (i === 0 && bands.length > 1) await pageCall(tab.id, fidelioHideFixed, []);
    }
  } finally {
    await renderer.close();
    await pageCall(tab.id, fidelioRestorePage, [info.scrollX, info.scrollY]);
  }

  const label = preset ? `fullpage-${preset.label}` : `fullpage@${fidelioFmtScale(s)}x`;
  return { blob: await fidelioCanvasBlob(canvas, "image/png"), label };
}

// Routes a finished PNG to the crop editor, or encodes and saves it directly.
async function deliver(tab, settings, shot) {
  const info = await pageCall(tab.id, fidelioPageInfo, []).catch(() => null);
  const url = info && info.url ? info.url : tab.url;
  const host = FIDELIO_GEO.hostOf(url);
  const stamp = FIDELIO_GEO.fileStamp(new Date());

  if (settings.editor) {
    const dataUrl = await blobToDataUrl(shot.blob);
    await injectFiles(tab.id, FIDELIO_EDITOR_FILES);
    await FIDELIO_API.tabs.sendMessage(tab.id, {
      type: "fidelio:show-editor",
      dataUrl,
      host,
      stamp,
      label: shot.label
    });
    return;
  }

  if (settings.copy) await copyPngToClipboard(tab, shot.blob);
  const enc = await encodeAs(shot.blob, settings.format, settings.quality / 100);
  await saveBlob(enc.blob, FIDELIO_GEO.outputPath(FIDELIO_GEO.FOLDER, host, stamp, shot.label, enc.ext), settings.saveAs);
}

async function captureAndDeliver(tab, action) {
  const settings = await getSettings();
  const info = await pageCall(tab.id, fidelioPageInfo, []);
  const shot = action === "fullpage"
    ? await captureFullPage(tab, settings, info)
    : await captureViewport(tab, settings, info);
  await deliver(tab, settings, shot);
}
