"use strict";

// Chrome MV3 service worker. The list below mirrors the scripts array in
// platform/firefox/manifest.json, in the same order.
importScripts(
  "lib/zip.js",
  "lib/geometry.js",
  "lib/defaults.js",
  "lib/color.js",
  "lib/images.js",
  "lib/seal.js",
  "core/libs.js",
  "core/api.js",
  "core/settings.js",
  "core/pages.js",
  "core/capture.js",
  "core/legal.js",
  "core/actions.js",
  "core/menus.js",
  "render.js"
);

installRouter();
installMenus();
installCommands();
