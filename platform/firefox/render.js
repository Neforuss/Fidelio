/* Firefox renderer. tabs.captureTab renders the requested rect at the requested
 * scale directly (re-rendered, not upscaled), including parts scrolled out of view. */

// Returns { shot(rect) -> Blob, close() }.
async function openRenderer(tabId, scale) {
  return {
    async shot(rect) {
      const dataUrl = await browser.tabs.captureTab(tabId, {
        format: "png",
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        scale
      });
      return (await fetch(dataUrl)).blob();
    },
    async close() {}
  };
}

// Firefox downloads take an object URL, which keeps large images out of the message path.
async function toDownloadUrl(blob) {
  const url = URL.createObjectURL(blob);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return url;
}

async function copyPngToClipboard(tab, blob) {
  try {
    await browser.clipboard.setImageData(await blob.arrayBuffer(), "png");
  } catch (e) {
    fidelioNotify("Couldn't copy to clipboard", String((e && e.message) || e));
  }
}

// Runs in the page: resolves the element that was right-clicked (Firefox menus.getTargetElement).
function firefoxTargetRect(targetId) {
  const el = browser.menus.getTargetElement(targetId);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
}

async function targetRectFor(tab, info) {
  if (!tab || info.targetElementId === undefined || info.targetElementId === null) return null;
  try {
    return await pageCall(tab.id, firefoxTargetRect, [info.targetElementId]);
  } catch (e) {
    return null;
  }
}
