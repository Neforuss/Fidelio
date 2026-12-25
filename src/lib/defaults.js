/* Settings defaults shared by the background, the popup and the options page.
 * Stored in storage.local. Exposes FidelioLib.defaults. */
(function (root) {
  "use strict";

  const defaults = {
    scale: 3,            // 1-8
    mode: "relative",    // "relative" (× screen density) or "fixed" (× CSS pixels)
    preset: "none",      // "none" | "fhd" | "2k" | "4k" | "custom" (Visible Area and Full Page only)
    customW: 1920,
    customH: 1080,
    format: "png",       // "png" | "webp" | "jpeg"
    quality: 92,         // 50-100, used for webp and jpeg
    editor: true,        // open the crop and export editor after a capture
    adjust: true,        // when the editor is off: let the user crop before saving
    saveAs: false,       // ask where to save each file
    copy: false,         // also copy the PNG to the clipboard
    legal: true,         // show Legal Capture
    legalTimestamp: true // request an RFC 3161 token for Legal Capture
  };

  root.FidelioLib = root.FidelioLib || {};
  root.FidelioLib.defaults = defaults;
})(typeof self !== "undefined" ? self : globalThis);
