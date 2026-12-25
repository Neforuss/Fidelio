/* Pure sizing, naming and planning helpers shared by background and page code.
 * Exposes FidelioLib.geometry. */
(function (root) {
  "use strict";

  // Firefox and Chrome both refuse to render larger images than this.
  const MAX_SIDE = 16384;
  const MAX_PIXELS = 120e6;
  const MIN_SCALE = 0.01;

  const FOLDER = "Fidelio Screenshots";
  const LEGAL_FOLDER = "Fidelio Screenshots/Legal";

  const PRESETS = {
    fhd: { label: "fullhd", w: 1920, h: 1080 },
    "2k": { label: "2k", w: 2560, h: 1440 },
    "4k": { label: "4k", w: 3840, h: 2160 }
  };

  const FORMATS = {
    png: { mime: "image/png", ext: "png", lossy: false },
    webp: { mime: "image/webp", ext: "webp", lossy: true },
    jpeg: { mime: "image/jpeg", ext: "jpg", lossy: true }
  };

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function formatSpec(name) {
    return FORMATS[name] || FORMATS.png;
  }

  function snapRect(r) {
    const x = Math.floor(r.x);
    const y = Math.floor(r.y);
    return {
      x,
      y,
      width: Math.max(1, Math.ceil(r.x + r.width) - x),
      height: Math.max(1, Math.ceil(r.y + r.height) - y)
    };
  }

  // Output multiplier: "relative" multiplies the screen's own density, "fixed" does not.
  function effectiveScale(settings, dpr) {
    const s = Number(settings.scale) || 3;
    return settings.mode === "fixed" ? s : s * (Number(dpr) || 1);
  }

  // Lowers the scale only when the output would exceed the browser's limits.
  function limitScale(width, height, scale) {
    const limit = Math.min(MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)));
    if (scale <= limit) return { scale, reduced: false };
    return { scale: Math.max(MIN_SCALE, Math.floor(limit * 100) / 100), reduced: true };
  }

  // Scale that fits a w x h source inside a dstW x dstH box, centred.
  function fitRect(srcW, srcH, dstW, dstH) {
    const scale = Math.min(dstW / srcW, dstH / srcH);
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    return { scale, w, h, x: Math.floor((dstW - w) / 2), y: Math.floor((dstH - h) / 2) };
  }

  // Scroll offsets that tile a page of totalH CSS px with viewH-sized bands.
  // The last band is pulled up so it ends exactly at the bottom of the page.
  function planSlices(totalH, viewH) {
    if (totalH <= viewH) return [0];
    const ys = [];
    for (let y = 0; y + viewH < totalH; y += viewH) ys.push(y);
    ys.push(totalH - viewH);
    return ys;
  }

  function presetSize(name, custom) {
    if (PRESETS[name]) return { w: PRESETS[name].w, h: PRESETS[name].h, label: PRESETS[name].label };
    if (name === "custom") {
      const w = clamp(Math.round(Number(custom && custom.w) || 0), 16, MAX_SIDE);
      const h = clamp(Math.round(Number(custom && custom.h) || 0), 16, MAX_SIDE);
      return { w, h, label: `${w}x${h}` };
    }
    return null;
  }

  function clampPadding(v) {
    return clamp(Math.round(Number(v) || 0), 0, 128);
  }

  function fileStamp(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  }

  function safeSegment(s) {
    const cleaned = String(s || "")
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
    return cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : "page";
  }

  // Downloads paths must stay relative and must not climb out of the folder.
  function safeRelativePath(p) {
    return String(p || "")
      .split(/[\\/]+/)
      .filter((seg) => seg && seg !== "." && seg !== "..")
      .map(safeSegment)
      .join("/");
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "") || "page";
    } catch (e) {
      return "page";
    }
  }

  function outputPath(folder, host, stamp, label, ext) {
    return safeRelativePath(`${folder}/${safeSegment(host)}_${stamp}_${safeSegment(label)}.${ext}`);
  }

  const api = {
    FOLDER,
    LEGAL_FOLDER,
    PRESETS,
    MAX_SIDE,
    MAX_PIXELS,
    clamp,
    formatSpec,
    snapRect,
    effectiveScale,
    limitScale,
    fitRect,
    planSlices,
    presetSize,
    clampPadding,
    fileStamp,
    safeSegment,
    safeRelativePath,
    hostOf,
    outputPath
  };
  root.FidelioLib = root.FidelioLib || {};
  root.FidelioLib.geometry = api;
})(typeof self !== "undefined" ? self : globalThis);
