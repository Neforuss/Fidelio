/* Legal Capture: a full-resolution PNG of the visible area, the serialised DOM,
 * metadata, SHA-256 hashes of every file, and an optional RFC 3161 timestamp
 * over hashes.json, all bundled into one ZIP. Crop editing is skipped on purpose:
 * changing the pixels after capture would break the seal. */

const FIDELIO_TSA_ORIGIN = "https://freetsa.org/*";
const FIDELIO_TSA_URL = "https://freetsa.org/tsr";
const FIDELIO_TSA_TIMEOUT_MS = 15000;

function fidelioLegalReadme(version) {
  return [
    "Fidelio Legal Capture " + version,
    "",
    "Files in this archive:",
    "  screenshot.png     Lossless PNG of the visible area at the chosen resolution.",
    "  dom-snapshot.html  The page's DOM at capture time (scripts may have changed the live page later).",
    "  metadata.json      URL, title, ISO 8601 UTC capture time, viewport, user agent and tool version.",
    "  README.txt         This file.",
    "  hashes.json        SHA-256 of screenshot.png, dom-snapshot.html, metadata.json and README.txt.",
    "  timestamp.json     RFC 3161 timestamp token over hashes.json, or the reason it is missing.",
    "",
    "To verify: recompute the SHA-256 of each file and compare it with hashes.json.",
    "hashes.json is not hashed inside itself. timestamp.json seals hashes.json.",
    ""
  ].join("\n");
}

async function requestTimestamp(hashesBytes, enabled, requestedAt) {
  const digest = await FIDELIO_SEAL.sha256Bytes(hashesBytes);
  const sealed = { algorithm: "SHA-256", value: FIDELIO_SEAL.toHex(digest), of: "hashes.json" };

  if (!enabled) {
    return {
      status: "disabled",
      sealed,
      note: "RFC 3161 timestamping is turned off in Fidelio settings. hashes.json is sealed by its SHA-256 value only."
    };
  }

  try {
    if (FIDELIO_API.permissions && FIDELIO_API.permissions.contains) {
      const granted = await FIDELIO_API.permissions.contains({ origins: [FIDELIO_TSA_ORIGIN] });
      if (!granted) {
        throw new Error("Fidelio has no permission to contact freetsa.org. Turn timestamping on again in settings to allow it.");
      }
    }
    const nonce = FIDELIO_SEAL.randomNonce();
    const request = FIDELIO_SEAL.buildTimeStampRequest(digest, nonce);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FIDELIO_TSA_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(FIDELIO_TSA_URL, {
        method: "POST",
        headers: { "Content-Type": "application/timestamp-query", Accept: "application/timestamp-reply" },
        body: request,
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store"
      });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`The timestamp server answered HTTP ${res.status}`);
    const response = new Uint8Array(await res.arrayBuffer());
    const parsed = FIDELIO_SEAL.parseTimeStampStatus(response);
    if (!parsed.granted) throw new Error(`The timestamp server refused the request (PKI status ${parsed.status})`);
    return {
      status: "granted",
      sealed,
      tsa: FIDELIO_TSA_URL,
      standard: "RFC 3161",
      requestedAtUtc: requestedAt.toISOString(),
      nonce: FIDELIO_SEAL.toHex(nonce),
      responseBase64: FIDELIO_SEAL.toBase64(response),
      note: "Decode responseBase64 into a binary file (token.tsr) and verify with: openssl ts -verify -data hashes.json -in token.tsr -CAfile <TSA CA certificate>"
    };
  } catch (e) {
    return {
      status: "unavailable",
      sealed,
      tsa: FIDELIO_TSA_URL,
      requestedAtUtc: requestedAt.toISOString(),
      reason: String((e && e.message) || e),
      note: "Offline fallback: hashes.json is still sealed by its SHA-256 value above. Keep this archive. A token can be requested later from an RFC 3161 server."
    };
  }
}

async function captureLegal(tab, settings) {
  const info = await pageCall(tab.id, fidelioPageInfo, []);
  const capturedAt = new Date();
  const version = FIDELIO_API.runtime.getManifest().version;
  const enc = new TextEncoder();

  const view = { x: info.scrollX, y: info.scrollY, width: info.innerWidth, height: info.innerHeight };
  const wanted = FIDELIO_GEO.effectiveScale(settings, info.dpr);
  const lim = FIDELIO_GEO.limitScale(view.width, view.height, wanted);
  if (lim.reduced) {
    fidelioNotify("Legal capture is very large", `Captured at ${fidelioFmtScale(lim.scale)}× instead of ${fidelioFmtScale(wanted)}×.`);
  }
  const pngBlob = await renderArea(tab.id, view, lim.scale);
  const png = new Uint8Array(await pngBlob.arrayBuffer());
  const domHtml = (await pageCall(tab.id, fidelioDomSnapshot, [])) || "";

  const metadata = {
    tool: "Fidelio",
    toolVersion: version,
    capturedAtUtc: capturedAt.toISOString(),
    url: info.url,
    title: info.title,
    userAgent: info.userAgent,
    viewport: {
      cssWidth: info.innerWidth,
      cssHeight: info.innerHeight,
      devicePixelRatio: info.dpr,
      scrollX: info.scrollX,
      scrollY: info.scrollY
    },
    screenshot: {
      file: "screenshot.png",
      mediaType: "image/png",
      lossless: true,
      region: "visible viewport",
      pixelWidth: Math.round(view.width * lim.scale),
      pixelHeight: Math.round(view.height * lim.scale),
      scale: lim.scale
    },
    domSnapshot: { file: "dom-snapshot.html", note: "Serialised DOM at capture time." }
  };

  const hashed = [
    { name: "screenshot.png", data: png },
    { name: "dom-snapshot.html", data: enc.encode(domHtml) },
    { name: "metadata.json", data: enc.encode(JSON.stringify(metadata, null, 2)) },
    { name: "README.txt", data: enc.encode(fidelioLegalReadme(version)) }
  ];

  const hashes = { algorithm: "SHA-256", generatedAtUtc: capturedAt.toISOString(), files: {} };
  for (const f of hashed) {
    hashes.files[f.name] = { sha256: FIDELIO_SEAL.toHex(await FIDELIO_SEAL.sha256Bytes(f.data)), bytes: f.data.length };
  }
  const hashesBytes = enc.encode(JSON.stringify(hashes, null, 2));

  const timestamp = await requestTimestamp(hashesBytes, settings.legalTimestamp !== false, capturedAt);
  const timestampBytes = enc.encode(JSON.stringify(timestamp, null, 2));

  const zip = await FIDELIO_ZIP.createZip(
    [...hashed, { name: "hashes.json", data: hashesBytes }, { name: "timestamp.json", data: timestampBytes }],
    capturedAt
  );

  const host = FIDELIO_GEO.hostOf(info.url);
  const stamp = FIDELIO_GEO.fileStamp(capturedAt);
  const pngPath = FIDELIO_GEO.outputPath(FIDELIO_GEO.LEGAL_FOLDER, host, stamp, "legal", "png");
  const zipPath = FIDELIO_GEO.outputPath(FIDELIO_GEO.LEGAL_FOLDER, host, stamp, "legal", "zip");
  await saveBlob(new Blob([png], { type: "image/png" }), pngPath, settings.saveAs);
  await saveBlob(new Blob([zip], { type: "application/zip" }), zipPath, settings.saveAs);
  fidelioNotify("Legal capture saved", `${zipPath}\nTimestamp: ${timestamp.status}`);
}
