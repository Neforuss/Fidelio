/* Starts actions from the popup, the context menu, the keyboard shortcut and
 * in-page messages, and answers messages from the injected page code. */

const FIDELIO_PAGE_LIBS = ["lib/geometry.js", "lib/color.js", "lib/images.js", "page/shadow.js", "page/hover.js", "page/crop.js"];
const FIDELIO_PICKER_FILES = {
  element: "page/element.js",
  extract: "page/extract.js",
  design: "page/design.js",
  blur: "page/blur.js"
};

function fidelioBoot(boot) {
  window.__fidelioBoot = boot;
}

async function startAction(tab, action, initialRect) {
  if (!tab || tab.id === undefined) {
    fidelioNotify("No page to capture", "Open a web page first.");
    return;
  }
  // Page-level captures: report the real error, whatever it is.
  if (action === "viewport" || action === "fullpage" || action === "legal") {
    try {
      if (action === "legal") await captureLegal(tab, await getSettings());
      else await captureAndDeliver(tab, action);
    } catch (e) {
      fidelioNotify(action === "legal" ? "Legal capture failed" : "Screenshot failed", String((e && e.message) || e));
    }
    return;
  }

  // Picker actions: a failure here almost always means the page cannot take scripts.
  const file = FIDELIO_PICKER_FILES[action];
  if (!file) return;
  try {
    const settings = await getSettings();
    await pageCall(tab.id, fidelioBoot, [{ action, settings, initialRect: initialRect || null }]);
    const extra = action === "extract" || action === "design" ? FIDELIO_EDITOR_FILES : [];
    await injectFiles(tab.id, [...FIDELIO_PAGE_LIBS, file, ...extra]);
  } catch (e) {
    fidelioNotify(
      "Can't screenshot this page",
      "Browsers don't let extensions run on their own pages (about:, chrome:// and add-on store pages)."
    );
  }
}

async function runCaptureFromPage(tab, msg) {
  const settings = await getSettings();
  const shot = await captureElement(tab, msg.rect, msg.dpr, settings);
  await deliver(tab, settings, shot);
}

async function saveFromPage(msg) {
  const settings = await getSettings();
  const path = FIDELIO_GEO.safeRelativePath(msg.filename);
  if (!path) throw new Error("Refused an empty file name");
  await saveBlob(await dataUrlToBlob(msg.dataUrl), path, settings.saveAs);
  return { ok: true };
}

async function handleMessage(msg, sender) {
  if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("fidelio:")) return undefined;
  const tab = sender && sender.tab ? sender.tab : await activeTab();
  switch (msg.type) {
    case "fidelio:capture":
      await runCaptureFromPage(tab, msg);
      return { ok: true };
    case "fidelio:capture-viewport":
      await startAction(tab, "viewport");
      return { ok: true };
    case "fidelio:render": {
      const blob = await renderArea(tab.id, msg.rect, msg.scale || 1);
      return { dataUrl: await blobToDataUrl(blob) };
    }
    case "fidelio:save":
      return saveFromPage(msg);
    case "fidelio:start":
      await startAction(await activeTab(), msg.action);
      return { ok: true };
    default:
      return undefined;
  }
}

function installRouter() {
  FIDELIO_API.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // Only Fidelio's own messages are answered; anything else is left to other listeners.
    if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("fidelio:")) return undefined;
    handleMessage(msg, sender).then(
      (value) => sendResponse(value),
      (e) => {
        const text = String((e && e.message) || e);
        fidelioNotify("Screenshot failed", text);
        sendResponse({ error: text });
      }
    );
    return true; // keeps the channel open for the async answer
  });
}

function installCommands() {
  FIDELIO_API.commands.onCommand.addListener(async (cmd, tab) => {
    if (cmd !== "start-picker") return;
    startAction(tab || (await activeTab()), "element");
  });
}
