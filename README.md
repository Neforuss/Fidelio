<p align="center"><img src="src/icons/icon-128.png" width="96" alt="Fidelio icon"></p>

# Fidelio – Hi-Res Screenshot Tools

Hi-res screenshots of page elements, the visible area and full pages, with an optional crop and export editor. Also extracts the best image in an element, inspects its fonts and colours, blurs or removes parts of a page before capture, and makes hash-sealed legal captures. Free and open source, for **Firefox** and **Chrome**.

**Website:** [neforus.com/fidelio](https://neforus.com/fidelio/) · **Version:** 2.0.0

![Picking an element](store/screenshot-1-pick.png)

## Why

Normal screenshots are limited to your screen's resolution. Fidelio redraws the element you pick at a higher resolution instead of enlarging pixels, so text, icons and edges stay sharp. It captures the whole element, even parts scrolled out of view.

## What it does

Right-click any page and choose **Fidelio**, press <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> (<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> on Mac), or use the toolbar popup.

| Action | What you get |
|---|---|
| **Capture Element (Hi-Res)** | Hover to highlight, click to pick, or drag any area. Walk parents and children with the wheel or ↑ ↓. A static badge shows the CSS size and the output size. |
| **Capture Visible Area** | The viewport at your multiplier, or fitted to a preset. |
| **Capture Full Page** | Scrolls the page in bands and stitches them. Fixed and sticky headers are drawn once, not repeated. |
| **Extract Image (Highest-Res PNG)** | Lists every image in an element (`<img>`, `srcset`, `<picture>`, CSS backgrounds, inline SVG, canvas), ranked by resolution. Download, copy, or open in the editor. |
| **Inspect Design (Fonts & Colors)** | Font family, size, weight and whether it is a webfont. Text, background, border, gradient and shadow colours. A palette sampled from the element's pixels. Remove swatches, add colours with the eyedropper, and save the element and its design card as one PNG. |
| **Blur / Remove Elements** | Click elements to blur them (layout kept) or remove them. Undo, Restore all, Capture now, Done, Cancel. |
| **Legal Capture (Hash-Sealed ZIP)** | Full-resolution PNG of the visible area, the page's DOM, metadata (ISO 8601 UTC time, URL, viewport, user agent), SHA-256 of every file, and an optional RFC 3161 timestamp. All in one ZIP. |

Presets for the visible area and full page: **FullHD** (1920×1080), **2K** (2560×1440), **4K** (3840×2160), or **Custom W×H**. The visible area is fitted and centred on the page's background colour. Full pages are fitted to the preset width.

After a capture, the **crop and export editor** opens (you can turn it off). It has a static crop box with handles, padding from 0 to 128 px, Shift to keep proportions, arrow keys to nudge (Alt resizes), PNG, WebP or JPEG with a quality slider, Copy, and Download. Downloads go to `Downloads/Fidelio Screenshots/`.

![Adjusting the crop](store/screenshot-2-adjust.png)

Fidelio has no animations or transitions anywhere. The interface is instant and high-contrast.

## Install

Install Fidelio from [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/fidelio-hi-res-screenshots/) or the [Chrome Web Store](https://chromewebstore.google.com/detail/kkjhnhjfofbeiiijlfdlciigelhemipm).

### Local testing

Download a package from [Releases](https://github.com/Neforuss/Fidelio/releases) or [neforus.com/fidelio](https://neforus.com/fidelio/), or build one (see below):

- **Chrome / Edge:** unzip, open `chrome://extensions`, turn on Developer mode, click **Load unpacked**, choose the folder.
- **Firefox:** open `about:debugging` → This Firefox → **Load Temporary Add-on** → choose the `.xpi` (the temporary add-on is removed when Firefox restarts).

## Permissions

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | Run the picker and the editor on the tab you act on. |
| `storage` | Save your settings. |
| `downloads` | Save screenshots into `Fidelio Screenshots/`. |
| `contextMenus` (Firefox: `menus`) | The **Fidelio** right-click menu. |
| `notifications` | Tell you when a capture can't be done, or was reduced in size. |
| `debugger` (Chrome only) | Chrome has no scaled capture API. Fidelio attaches briefly to the tab, renders at a higher density, and detaches. Chrome shows its "debugging" banner while this happens. |
| `clipboardWrite` (Firefox only) | Copy to the clipboard. |
| `https://freetsa.org/*` (Chrome: optional, asked for when you turn timestamping on) | Legal Capture's optional RFC 3161 timestamp request. |

## Privacy

Fidelio collects no data and has no accounts. Screenshots, extracted images and legal archives are saved only to your computer.

The one network request is optional. With **Legal Capture → Request an RFC 3161 timestamp** turned on (the default), Fidelio sends the SHA-256 hash of the archive's manifest, `hashes.json`, to the public timestamp server `https://freetsa.org/tsr`. The screenshot is never sent. Turn the option off to make Fidelio fully offline.

## How it works

| | Firefox | Chrome |
|---|---|---|
| Manifest | V2 | V3 (service worker) |
| High-res capture | `tabs.captureTab` with `rect` and `scale` | Briefly attaches the DevTools protocol, sets a higher device scale factor, captures with `Page.captureScreenshot`, then restores and detaches |
| Right-click target | `menus.getTargetElement`, so the picker starts on the element you clicked | Chrome does not report the clicked element, so the picker starts empty |
| WebP output | Not supported by Firefox's canvas. Fidelio saves PNG and says so | Supported |

The picker, editor, extract and design tools are shared (`src/page/`). Background logic is shared (`src/core/`, `src/lib/`). Each browser has its own manifest and renderer (`platform/`).

Pure logic lives in `src/lib/` (ZIP writer, sizing and file naming, RFC 3161 request encoding, colour and palette maths, image ranking). It has no browser dependencies and is unit-tested.

## Known limits

- Full-page capture scrolls the document. Pages that scroll inside an inner container are captured at the document level.
- Lazy-loaded images are waited for briefly after each scroll (350 ms). Very slow pages can still show gaps.
- Cross-origin images that send no CORS headers are drawn from the page at their native density instead of the original file.
- Element captures ignore presets. Presets apply to the visible area and full page only.
- Legal captures always use the visible area, unedited, so the seal stays intact. They skip the crop editor on purpose.
- Chrome cannot run on `chrome://`, the Web Store or other browser pages. Firefox cannot run on `about:` or add-on pages.

## Build

```sh
node build.mjs        # Windows, macOS, Linux (no dependencies)
./build.sh            # same, on macOS and Linux
node test/verify.mjs  # checks the source and the packages; run after building
```

Creates in `dist/`:

- `fidelio-<version>-chrome.zip`
- `fidelio-<version>-firefox.xpi`
- `SHA256SUMS.txt`

The build uses only Node's built-in modules. The verification script checks both manifests, the syntax of every script, that no animation or transition exists in any stylesheet or script, that no personal name appears in the repository, and that both packages are valid ZIPs holding every file their manifests reference. It also unit-tests the pure libraries and checks the RFC 3161 request with OpenSSL when OpenSSL is installed.

## License

[MIT](LICENSE) © Neforus

The name Fidelio is the title of Beethoven's opera, and a nod to the film *Eyes Wide Shut*.
