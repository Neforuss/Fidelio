/* Settings access for the background. Defaults live in lib/defaults.js. */
const FIDELIO_DEFAULTS = FidelioLib.defaults;

async function getSettings() {
  try {
    return Object.assign({}, FIDELIO_DEFAULTS, await FIDELIO_API.storage.local.get(FIDELIO_DEFAULTS));
  } catch (e) {
    return Object.assign({}, FIDELIO_DEFAULTS);
  }
}
