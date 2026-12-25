/* Right-click menu: one "Fidelio" parent with quick actions beneath it.
 * Works on Firefox (menus) and Chrome (contextMenus) through the same calls. */

const FIDELIO_MENU_CONTEXTS = ["page", "selection", "image", "link", "frame"];
const FIDELIO_MENU_ITEMS = [
  { id: "hes-element", action: "element", title: "Capture Element (Hi-Res)" },
  { id: "hes-viewport", action: "viewport", title: "Capture Visible Area" },
  { id: "hes-fullpage", action: "fullpage", title: "Capture Full Page" },
  { id: "hes-extract", action: "extract", title: "Extract Image (Highest-Res PNG)" },
  { id: "hes-design", action: "design", title: "Inspect Design (Fonts & Colors)" },
  { id: "hes-blur", action: "blur", title: "Blur / Remove Elements" },
  { id: "hes-legal", action: "legal", title: "Legal Capture (Hash-Sealed ZIP)", legalOnly: true }
];

function fidelioMenuApi() {
  return FIDELIO_IS_CHROME ? chrome.contextMenus : browser.menus || browser.contextMenus;
}

function fidelioRemoveAllMenus() {
  return new Promise((resolve) => {
    if (FIDELIO_IS_CHROME) {
      chrome.contextMenus.removeAll(() => resolve());
      return;
    }
    Promise.resolve(fidelioMenuApi().removeAll()).then(resolve, resolve);
  });
}

function fidelioCreateMenu(props) {
  const api = fidelioMenuApi();
  if (FIDELIO_IS_CHROME) {
    api.create(props, () => void chrome.runtime.lastError);
  } else {
    const p = api.create(props);
    if (p && p.catch) p.catch(() => {});
  }
}

async function buildMenus() {
  const settings = await getSettings();
  await fidelioRemoveAllMenus();
  fidelioCreateMenu({ id: "fidelio", title: "Fidelio", contexts: FIDELIO_MENU_CONTEXTS });
  for (const item of FIDELIO_MENU_ITEMS) {
    if (item.legalOnly && !settings.legal) continue;
    fidelioCreateMenu({ id: item.id, parentId: "fidelio", title: item.title, contexts: FIDELIO_MENU_CONTEXTS });
  }
}

async function onFidelioMenuClick(info, tab) {
  if (info.frameId) {
    fidelioNotify("Element is inside a frame", "Frames can't be captured yet. Try opening the frame in its own tab.");
    return;
  }
  const item = FIDELIO_MENU_ITEMS.find((i) => i.id === info.menuItemId);
  if (!item) return;
  const target = tab || (await activeTab());
  if (item.action === "legal") {
    await startAction(target, "legal");
    return;
  }
  // Firefox can tell us which element was right-clicked; Chrome cannot, so its picker starts empty.
  const initialRect = ["element", "extract", "design"].includes(item.action)
    ? await targetRectFor(target, info)
    : null;
  await startAction(target, item.action, initialRect);
}

function installMenus() {
  fidelioBuildMenusSafely();
  FIDELIO_API.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.legal) fidelioBuildMenusSafely();
  });
  FIDELIO_API.runtime.onInstalled.addListener(fidelioBuildMenusSafely);
  fidelioMenuApi().onClicked.addListener(onFidelioMenuClick);
}

// Menus are rebuilt in sequence so two rebuilds never interleave.
let fidelioMenuChain = Promise.resolve();
function fidelioBuildMenusSafely() {
  fidelioMenuChain = fidelioMenuChain.then(buildMenus).catch(() => {});
  return fidelioMenuChain;
}
