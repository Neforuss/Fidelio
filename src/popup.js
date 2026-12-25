/* Popup: one button per capture mode, plus the settings people change most often. */
(() => {
  "use strict";
  const api = globalThis.browser || globalThis.chrome;
  const D = FidelioLib.defaults;
  const $ = (id) => document.getElementById(id);
  let timer = null;

  const SCALES = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8];

  function flash(text) {
    $("saved").textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => ($("saved").textContent = ""), 1200);
  }

  function refreshVisibility() {
    const custom = $("preset").value === "custom";
    const hasPreset = $("preset").value !== "none";
    $("customRow").classList.toggle("hidden", !custom);
    $("scale").disabled = hasPreset;
    $("quality").closest("label").classList.toggle("hidden", $("format").value === "png");
    $("qualityValue").textContent = $("quality").value;
  }

  async function save(patch) {
    await api.storage.local.set(patch);
    flash("Saved");
  }

  async function load() {
    const s = Object.assign({}, D, await api.storage.local.get(D));
    $("ver").textContent = "v" + api.runtime.getManifest().version;
    $("scale").replaceChildren(
      ...SCALES.map((v) => {
        const o = document.createElement("option");
        o.value = String(v);
        o.textContent = String(v);
        return o;
      })
    );
    $("scale").value = String(SCALES.includes(Number(s.scale)) ? Number(s.scale) : D.scale);
    $("preset").value = s.preset;
    $("customW").value = s.customW;
    $("customH").value = s.customH;
    $("format").value = s.format;
    $("quality").value = s.quality;
    $("editor").checked = s.editor;
    $("copy").checked = s.copy;
    $("legalBtn").classList.toggle("hidden", !s.legal);
    refreshVisibility();
  }

  function bind() {
    document.querySelectorAll("button[data-action]").forEach((b) => {
      b.addEventListener("click", () => {
        api.runtime.sendMessage({ type: "fidelio:start", action: b.dataset.action });
        // Give the message a moment to leave before the popup closes.
        setTimeout(() => window.close(), 60);
      });
    });
    $("scale").addEventListener("change", () => save({ scale: Number($("scale").value) }));
    $("preset").addEventListener("change", () => {
      refreshVisibility();
      save({ preset: $("preset").value });
    });
    const clampInt = (el) => Math.max(16, Math.min(16384, Math.round(Number(el.value) || 0)));
    $("customW").addEventListener("change", () => save({ customW: clampInt($("customW")) }));
    $("customH").addEventListener("change", () => save({ customH: clampInt($("customH")) }));
    $("format").addEventListener("change", () => {
      refreshVisibility();
      save({ format: $("format").value });
    });
    $("quality").addEventListener("input", () => {
      $("qualityValue").textContent = $("quality").value;
    });
    $("quality").addEventListener("change", () => save({ quality: Number($("quality").value) }));
    $("editor").addEventListener("change", () => save({ editor: $("editor").checked }));
    $("copy").addEventListener("change", () => save({ copy: $("copy").checked }));
    $("openOptions").addEventListener("click", (e) => {
      e.preventDefault();
      api.runtime.openOptionsPage();
    });
  }

  load();
  bind();
})();
