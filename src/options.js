/* Options page: every setting, saved as soon as it changes. */
(() => {
  "use strict";
  const api = globalThis.browser || globalThis.chrome;
  const D = FidelioLib.defaults;
  const $ = (id) => document.getElementById(id);
  let timer = null;

  function flash(text) {
    $("saved").textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => ($("saved").textContent = ""), 1200);
  }

  async function save(patch) {
    await api.storage.local.set(patch);
    flash("Saved");
  }

  function refreshVisibility() {
    $("customRow").classList.toggle("hidden", $("preset").value !== "custom");
    $("qualityRow").classList.toggle("hidden", $("format").value === "png");
    $("qualityValue").textContent = $("quality").value;
    $("scale").disabled = $("preset").value !== "none";
  }

  async function load() {
    const s = Object.assign({}, D, await api.storage.local.get(D));
    $("ver").textContent = "Version " + api.runtime.getManifest().version;
    $("scale").value = s.scale;
    document.querySelector(`input[name=mode][value=${s.mode}]`).checked = true;
    $("preset").value = s.preset;
    $("customW").value = s.customW;
    $("customH").value = s.customH;
    $("format").value = s.format;
    $("quality").value = s.quality;
    $("editor").checked = s.editor;
    $("adjust").checked = s.adjust;
    $("saveAs").checked = s.saveAs;
    $("copy").checked = s.copy;
    $("legal").checked = s.legal;
    $("legalTimestamp").checked = s.legalTimestamp;
    refreshVisibility();
  }

  function bind() {
    $("scale").addEventListener("change", () => {
      let v = parseFloat($("scale").value);
      if (!isFinite(v)) v = D.scale;
      v = Math.min(8, Math.max(1, v));
      $("scale").value = v;
      save({ scale: v });
    });
    document.querySelectorAll("input[name=mode]").forEach((r) =>
      r.addEventListener("change", () => {
        if (r.checked) save({ mode: r.value });
      })
    );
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
    const boxes = ["editor", "adjust", "saveAs", "copy", "legal"];
    for (const id of boxes) {
      $(id).addEventListener("change", () => save({ [id]: $(id).checked }));
    }
    // Chrome makes freetsa.org an optional host permission, requested only when timestamping is turned on.
    $("legalTimestamp").addEventListener("change", async () => {
      const wantsOn = $("legalTimestamp").checked;
      if (wantsOn && typeof browser === "undefined" && api.permissions) {
        let granted = false;
        try {
          granted = await api.permissions.request({ origins: ["https://freetsa.org/*"] });
        } catch (e) {}
        if (!granted) {
          $("legalTimestamp").checked = false;
          flash("Timestamping needs permission to contact freetsa.org");
          return;
        }
      }
      save({ legalTimestamp: $("legalTimestamp").checked });
    });
  }

  load();
  bind();
})();
