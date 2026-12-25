/* Background-side browser API handle. Firefox exposes `browser` (promises);
 * Chrome MV3 exposes `chrome` (promises too, for everything used here). */
const FIDELIO_API = typeof browser !== "undefined" && browser && browser.runtime ? browser : chrome;
// Firefox defines `browser`; Chrome does not. Test the one that exists everywhere.
const FIDELIO_IS_CHROME = typeof browser === "undefined";

function fidelioNotify(title, message) {
  try {
    const p = FIDELIO_API.notifications.create({
      type: "basic",
      iconUrl: FIDELIO_API.runtime.getURL("icons/icon-128.png"),
      title,
      message
    });
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
}
