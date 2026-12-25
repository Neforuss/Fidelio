/* Running code in tabs. Every page function must be self-contained: it is
 * serialised with fn.toString() on Firefox, and passed as `func` on Chrome. */

// Runs fn(...args) in the top frame of the tab and returns its value.
async function pageCall(tabId, fn, args) {
  const list = args || [];
  if (FIDELIO_API.scripting) {
    const [res] = await FIDELIO_API.scripting.executeScript({ target: { tabId }, func: fn, args: list });
    return res ? res.result : undefined;
  }
  const [value] = await FIDELIO_API.tabs.executeScript(tabId, {
    code: `(${fn.toString()})(...${JSON.stringify(list)});`
  });
  return value;
}

async function injectFiles(tabId, files) {
  if (FIDELIO_API.scripting) {
    await FIDELIO_API.scripting.executeScript({ target: { tabId }, files });
    return;
  }
  for (const file of files) await FIDELIO_API.tabs.executeScript(tabId, { file });
}

async function activeTab() {
  const [tab] = await FIDELIO_API.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function fidelioPageInfo() {
  const d = document.documentElement;
  const b = document.body;
  const pageW = Math.max(d.scrollWidth, b ? b.scrollWidth : 0, d.clientWidth);
  const pageH = Math.max(d.scrollHeight, b ? b.scrollHeight : 0, innerHeight);
  const solid = (c) => !!c && !/^rgba\(0,\s*0,\s*0,\s*0\)$|^transparent$/.test(c.replace(/\s/g, ""));
  let bg = b ? getComputedStyle(b).backgroundColor : "";
  if (!solid(bg)) bg = getComputedStyle(d).backgroundColor;
  if (!solid(bg)) bg = "rgb(255, 255, 255)";
  return {
    scrollX: scrollX,
    scrollY: scrollY,
    innerWidth: innerWidth,
    innerHeight: innerHeight,
    dpr: devicePixelRatio,
    pageW: pageW,
    pageH: pageH,
    bg: bg,
    title: document.title,
    url: location.href,
    userAgent: navigator.userAgent
  };
}

function fidelioScrollTo(y) {
  const de = document.documentElement;
  if (window.__fidelioScrollBehavior === undefined) {
    window.__fidelioScrollBehavior = [de.style.getPropertyValue("scroll-behavior"), de.style.getPropertyPriority("scroll-behavior")];
  }
  de.style.setProperty("scroll-behavior", "auto", "important");
  window.scrollTo(0, y);
  return scrollY;
}

// Hides position:fixed and position:sticky elements so they do not repeat in every band.
function fidelioHideFixed() {
  const saved = [];
  for (const el of document.querySelectorAll("body *")) {
    const pos = getComputedStyle(el).position;
    if (pos !== "fixed" && pos !== "sticky") continue;
    saved.push([el, el.style.getPropertyValue("visibility"), el.style.getPropertyPriority("visibility")]);
    el.style.setProperty("visibility", "hidden", "important");
  }
  window.__fidelioHidden = saved;
  return saved.length;
}

function fidelioRestorePage(x, y) {
  for (const entry of window.__fidelioHidden || []) {
    entry[0].style.setProperty("visibility", entry[1], entry[2]);
  }
  window.__fidelioHidden = null;
  const de = document.documentElement;
  if (window.__fidelioScrollBehavior !== undefined) {
    const [value, priority] = window.__fidelioScrollBehavior;
    if (value) de.style.setProperty("scroll-behavior", value, priority);
    else de.style.removeProperty("scroll-behavior");
    window.__fidelioScrollBehavior = undefined;
  }
  window.scrollTo(x, y);
  return true;
}

function fidelioDomSnapshot() {
  return "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
}

// Writes a PNG data URL to the clipboard from inside the page (Chrome path).
async function fidelioCopyPng(dataUrl) {
  try {
    const blob = await (await fetch(dataUrl)).blob();
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return "";
  } catch (e) {
    return String((e && e.message) || e);
  }
}
