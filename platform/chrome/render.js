/* Chrome renderer. Chrome has no scaled capture API, so this attaches the
 * DevTools protocol, sets a higher device scale factor (real re-rendering, not
 * upscaling), captures document-coordinate clips, and detaches. */

function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

// Returns { shot(rect) -> Blob, close() }. One debugger session serves many shots.
async function openRenderer(tabId, scale) {
  const target = { tabId };
  await chrome.debugger.attach(target, "1.3");
  try {
    await chrome.debugger.sendCommand(target, "Emulation.setDeviceMetricsOverride", {
      width: 0,
      height: 0,
      deviceScaleFactor: scale,
      mobile: false
    });
    await fidelioSleep(150); // let the page repaint at the new density
  } catch (e) {
    try { await chrome.debugger.detach(target); } catch (err) {}
    throw e;
  }
  return {
    async shot(rect) {
      const { data } = await chrome.debugger.sendCommand(target, "Page.captureScreenshot", {
        format: "png",
        clip: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, scale: 1 },
        captureBeyondViewport: true,
        fromSurface: true
      });
      return base64ToBlob(data, "image/png");
    },
    async close() {
      try { await chrome.debugger.sendCommand(target, "Emulation.clearDeviceMetricsOverride"); } catch (e) {}
      try { await chrome.debugger.detach(target); } catch (e) {}
    }
  };
}

// Chrome downloads take a data URL.
async function toDownloadUrl(blob) {
  return blobToDataUrl(blob);
}

async function copyPngToClipboard(tab, blob) {
  const dataUrl = await blobToDataUrl(blob);
  const error = await pageCall(tab.id, fidelioCopyPng, [dataUrl]);
  if (error) fidelioNotify("Couldn't copy to clipboard", error);
}

// Chrome cannot tell which element was right-clicked, so the picker starts empty.
async function targetRectFor() {
  return null;
}
