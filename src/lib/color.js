/* Colour parsing and dominant-colour palette extraction. Exposes FidelioLib.color. */
(function (root) {
  "use strict";

  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));

  function parseAlpha(v) {
    if (v === undefined) return 1;
    const n = v.endsWith("%") ? parseFloat(v) / 100 : parseFloat(v);
    return Math.max(0, Math.min(1, isNaN(n) ? 1 : n));
  }

  // Returns [r, g, b, a] (0-255, 0-1) or null for anything unsupported.
  function parseColor(input) {
    if (!input) return null;
    const s = String(input).trim();

    let m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if (m) return [clampByte(+m[1]), clampByte(+m[2]), clampByte(+m[3]), parseAlpha(m[4])];

    m = s.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i);
    if (m) return [clampByte(+m[1] * 255), clampByte(+m[2] * 255), clampByte(+m[3] * 255), parseAlpha(m[4])];

    m = s.match(/^#([0-9a-f]{3,8})$/i);
    if (m) {
      let h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
      if (h.length !== 6 && h.length !== 8) return null;
      const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), a];
    }
    return null;
  }

  function toHex(rgb) {
    return "#" + rgb.slice(0, 3).map((v) => clampByte(v).toString(16).padStart(2, "0")).join("");
  }

  // Every colour literal inside a CSS value (gradient stops, box-shadow, and so on).
  function colorsInCss(value) {
    const found = [];
    const re = /rgba?\([^)]*\)|#[0-9a-f]{3,8}\b|color\(\s*srgb[^)]*\)/gi;
    let m;
    while ((m = re.exec(String(value || "")))) {
      const c = parseColor(m[0]);
      if (c && c[3] > 0) found.push(toHex(c));
    }
    return [...new Set(found)];
  }

  // Dominant colours of RGBA pixel data. Quantises to 32 levels per channel,
  // samples large images sparsely, and drops near-duplicates. Deterministic.
  function palette(data, width, height, count) {
    const want = count || 6;
    const total = width * height;
    if (!total) return [];
    const stride = Math.max(1, Math.floor(Math.sqrt(total / 200000)));
    const bins = new Map();
    let opaque = 0;
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        const i = (y * width + x) * 4;
        if (data[i + 3] < 128) continue;
        opaque++;
        const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
        let b = bins.get(key);
        if (!b) bins.set(key, (b = { n: 0, r: 0, g: 0, b: 0 }));
        b.n++;
        b.r += data[i];
        b.g += data[i + 1];
        b.b += data[i + 2];
      }
    }
    if (!opaque) return [];

    const ranked = [...bins.values()].sort((p, q) => q.n - p.n);
    const out = [];
    for (const b of ranked) {
      const rgb = [b.r / b.n, b.g / b.n, b.b / b.n].map(Math.round);
      const near = out.some((o) => {
        const d = Math.abs(o.rgb[0] - rgb[0]) + Math.abs(o.rgb[1] - rgb[1]) + Math.abs(o.rgb[2] - rgb[2]);
        return d < 48;
      });
      if (near) continue;
      out.push({ hex: toHex(rgb), rgb, share: Math.round((b.n / opaque) * 1000) / 1000 });
      if (out.length >= want) break;
    }
    return out;
  }

  const api = { parseColor, toHex, colorsInCss, palette };
  root.FidelioLib = root.FidelioLib || {};
  root.FidelioLib.color = api;
})(typeof self !== "undefined" ? self : globalThis);
