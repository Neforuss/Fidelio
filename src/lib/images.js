/* Candidate parsing and ranking for Extract Image. Exposes FidelioLib.images. */
(function (root) {
  "use strict";

  // "a.jpg 480w, b.jpg 800w, c.jpg 2x" -> [{url, width, density}]
  function parseSrcset(value) {
    if (!value) return [];
    return String(value)
      .split(/,\s+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const bits = part.split(/\s+/);
        const w = /^(\d+(?:\.\d+)?)w$/i.exec(bits[1] || "");
        const x = /^(\d+(?:\.\d+)?)x$/i.exec(bits[1] || "");
        return { url: bits[0], width: w ? +w[1] : 0, density: x ? +x[1] : 0 };
      })
      .filter((c) => c.url);
  }

  // Every url(...) inside a computed background-image value.
  function urlsInCss(value) {
    const out = [];
    const re = /url\((['"]?)(.*?)\1\)/g;
    let m;
    while ((m = re.exec(String(value || "")))) {
      if (m[2] && !/^data:/i.test(m[2])) out.push(m[2]);
    }
    return out;
  }

  // Vectors are rasterised at VECTOR_SCALE x their CSS box, so they are scored on that
  // effective size and compete with raster files instead of always winning.
  const VECTOR_SCALE = 4;

  // Highest effective resolution first. Duplicate URLs are dropped.
  function rank(list) {
    const seen = new Set();
    const out = [];
    for (const c of list) {
      if (!c) continue;
      const key = c.url || c.key;
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      const area = (c.width || 0) * (c.height || 0);
      const pixels = c.vector ? area * VECTOR_SCALE * VECTOR_SCALE : area;
      out.push(Object.assign({}, c, { pixels }));
    }
    out.sort((a, b) => b.pixels - a.pixels);
    return out;
  }

  const api = { parseSrcset, urlsInCss, rank };
  root.FidelioLib = root.FidelioLib || {};
  root.FidelioLib.images = api;
})(typeof self !== "undefined" ? self : globalThis);
