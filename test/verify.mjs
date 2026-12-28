#!/usr/bin/env node
// Verification for Fidelio. Run after build.mjs:   node test/verify.mjs
// Zero npm dependencies. Exits non-zero on the first failing section's failures.
//
// Sections:
//   1. Manifests (both browsers): version, permissions, icons, background wiring
//   2. Every .js file passes `node --check`
//   3. No CSS animation or transition anywhere in extension CSS or <style> blocks,
//      and none in the scripts either (the UI must stay static)
//   4. No personal names. Names are stored as SHA-256 hashes, so this file never contains them.
//   5. dist/ packages are valid ZIPs, CRCs match, and every manifest-referenced file is present
//   U. Unit tests for the pure libraries (zip, geometry, DER, colour, image ranking)

import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");
const PLATFORM = join(ROOT, "platform");
const DIST = join(ROOT, "dist");
const VERSION = "2.0.2";
const EXPECTED_NAME_HASHES = new Set([
  "e23c3d7ff76f6e6235ce091f2fcd5fd35748677799d1637acf5ba2bca350e258",
  "5cfe7d9e3a712a24c440b3a75d1cc61b8ec39d08e8f3855f180703af57302399",
  "a94f45de0170b8c154b0b2b717e2d0eed9daaa72896e7f60b87b1a4e611a7b58",
  "5feb84f810b8d563e27f611400afa025d234a4e4a39a32e71a76f8488dc71177",
  "8c6d7adf3a49b2c0b462a59fe839d1f507e6b0bcf41840010da4a5cd8ec7534d",
  "0fb06e5f9ace1417f2404cedca3efac29349116faa448f6a6662078679b86e0c"
]);

let passed = 0;
const failures = [];
const pending = [];

// Synchronous checks report at once; async checks (zip, crypto) are awaited before the summary.
function check(name, fn) {
  const report = (err) => {
    if (err) {
      failures.push(`${name}: ${(err && err.message) || err}`);
      console.log(`  FAIL ${name}\n       ${(err && err.message) || err}`);
    } else {
      passed++;
      console.log(`  ok   ${name}`);
    }
  };
  let result;
  try {
    result = fn();
  } catch (e) {
    report(e);
    return;
  }
  if (result && typeof result.then === "function") {
    pending.push(result.then(() => report(null), (e) => report(e)));
    return;
  }
  if (result === false) report(new Error("assertion returned false"));
  else report(null);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "assertion failed");
}

function assertEq(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg || "value"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function walk(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir).sort()) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, base, out);
    else out.push(relative(base, full).split(sep).join("/"));
  }
  return out;
}

// The package file set for one browser: src/ overlaid by platform/<browser>/.
function packageFiles(browser) {
  const files = new Map();
  for (const f of walk(SRC)) files.set(f, join(SRC, ...f.split("/")));
  for (const f of walk(join(PLATFORM, browser))) files.set(f, join(PLATFORM, browser, ...f.split("/")));
  return files;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function pngSize(path) {
  const buf = readFileSync(path);
  const sig = "89504e470d0a1a0a";
  assert(buf.subarray(0, 8).toString("hex") === sig, `${path} is not a PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/* ---------- 1. Manifests ---------- */

console.log("\n1. Manifests");
const chromeManifest = readJson(join(PLATFORM, "chrome", "manifest.json"));
const firefoxManifest = readJson(join(PLATFORM, "firefox", "manifest.json"));
const chromeFiles = packageFiles("chrome");
const firefoxFiles = packageFiles("firefox");

check("Chrome manifest parses and is MV3 at version 2.0.2", () => {
  assertEq(chromeManifest.manifest_version, 3, "manifest_version");
  assertEq(chromeManifest.version, VERSION, "version");
});

check("Firefox manifest parses and is MV2 at version 2.0.2", () => {
  assertEq(firefoxManifest.manifest_version, 2, "manifest_version");
  assertEq(firefoxManifest.version, VERSION, "version");
});

check("both manifests request contextMenus", () => {
  assert(chromeManifest.permissions.includes("contextMenus"), "Chrome lacks contextMenus");
  assert(firefoxManifest.permissions.includes("contextMenus"), "Firefox lacks contextMenus");
  assert(firefoxManifest.permissions.includes("menus"), "Firefox lacks menus (the native name)");
});

check("Firefox declares browser_specific_settings.gecko with an id", () => {
  const gecko = firefoxManifest.browser_specific_settings && firefoxManifest.browser_specific_settings.gecko;
  assert(gecko && typeof gecko.id === "string" && gecko.id.length > 0, "missing gecko.id");
});

check("descriptions fit the store limit (132 chars)", () => {
  assert(chromeManifest.description.length <= 132, `Chrome ${chromeManifest.description.length}`);
  assert(firefoxManifest.description.length <= 132, `Firefox ${firefoxManifest.description.length}`);
});

for (const [label, manifest, files] of [
  ["Chrome", chromeManifest, chromeFiles],
  ["Firefox", firefoxManifest, firefoxFiles]
]) {
  check(`${label} icons exist and are PNGs of the declared size`, () => {
    for (const [size, path] of Object.entries(manifest.icons)) {
      assert(files.has(path), `${label} icon ${path} is missing`);
      const dims = pngSize(files.get(path));
      assertEq(dims.width, Number(size), `${label} ${path} width`);
      assertEq(dims.height, Number(size), `${label} ${path} height`);
    }
    const actionIcons = manifest.action ? manifest.action.default_icon : manifest.browser_action.default_icon;
    for (const path of Object.values(actionIcons)) assert(files.has(path), `${label} action icon ${path} missing`);
  });

  check(`${label} popup and options pages exist`, () => {
    const popup = manifest.action ? manifest.action.default_popup : manifest.browser_action.default_popup;
    assert(files.has(popup), `${label} popup ${popup} missing`);
    assert(files.has(manifest.options_ui.page), `${label} options ${manifest.options_ui.page} missing`);
  });
}

check("Firefox background scripts all exist", () => {
  for (const s of firefoxManifest.background.scripts) assert(firefoxFiles.has(s), `missing ${s}`);
});

check("Chrome importScripts list matches Firefox's scripts list, in order", () => {
  const bg = readFileSync(join(PLATFORM, "chrome", "background.js"), "utf8");
  const match = bg.match(/importScripts\(([\s\S]*?)\);/);
  assert(match, "no importScripts call");
  const listed = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const firefoxList = firefoxManifest.background.scripts.filter((s) => s !== "background.js");
  assertEq(JSON.stringify(listed), JSON.stringify(firefoxList), "script order");
  for (const s of listed) assert(chromeFiles.has(s), `Chrome importScripts ${s} missing`);
});

check("Chrome service worker is referenced and present", () => {
  assert(chromeFiles.has(chromeManifest.background.service_worker), "service worker missing");
});

check("Chrome optional host permission covers the timestamp server only", () => {
  assertEq(JSON.stringify(chromeManifest.optional_host_permissions), JSON.stringify(["https://freetsa.org/*"]), "optional_host_permissions");
});

check("picker shortcut avoids the browser side-panel binding", () => {
  assertEq(chromeManifest.commands["start-picker"].suggested_key.default, "Ctrl+Shift+Y", "Chrome shortcut");
  assertEq(chromeManifest.commands["start-picker"].suggested_key.mac, "Command+Shift+Y", "Chrome Mac shortcut");
  assertEq(firefoxManifest.commands["start-picker"].suggested_key.default, "Ctrl+Shift+Y", "Firefox shortcut");
  assertEq(firefoxManifest.commands["start-picker"].suggested_key.mac, "Command+Shift+Y", "Firefox Mac shortcut");
});

/* ---------- 2. Syntax ---------- */

console.log("\n2. Syntax (node --check)");
// Both overlays are checked, so a platform-specific variant is never skipped.
const everyPackagedPath = [...new Set([...chromeFiles.values(), ...firefoxFiles.values()])];
const jsPaths = [...everyPackagedPath.filter((p) => p.endsWith(".js")), join(ROOT, "build.mjs"), join(ROOT, "test", "verify.mjs")];
for (const abs of jsPaths) {
  check(`node --check ${relative(ROOT, abs).split(sep).join("/")}`, () => {
    execFileSync(process.execPath, ["--check", abs], { stdio: "pipe" });
  });
}

/* ---------- 3. Zero animations ---------- */

console.log("\n3. Zero animations or transitions");
const ANIMATION_RE = /@keyframes|\banimation\s*:|\btransition\s*:|\banimation-[a-z]|\btransition-[a-z]|\btransitionend\b|\banimationend\b|\.animate\(|style\.(animation|transition)\b/g;

function styleBlocks(html) {
  return [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
}

const cssPaths = everyPackagedPath.filter((p) => p.endsWith(".css"));
const htmlPaths = everyPackagedPath.filter((p) => p.endsWith(".html"));
const scriptPaths = everyPackagedPath.filter((p) => p.endsWith(".js"));
const shortName = (abs) => relative(ROOT, abs).split(sep).join("/");

check("no @keyframes, animation or transition in any CSS file", () => {
  for (const p of cssPaths) {
    const hits = readFileSync(p, "utf8").match(ANIMATION_RE);
    assert(!hits, `${shortName(p)}: ${hits && hits.join(", ")}`);
  }
});

check("no animation or transition inside any <style> block", () => {
  for (const p of htmlPaths) {
    for (const block of styleBlocks(readFileSync(p, "utf8"))) {
      const hits = block.match(ANIMATION_RE);
      assert(!hits, `${shortName(p)} <style>: ${hits && hits.join(", ")}`);
    }
  }
});

check("no animation or transition written from any script", () => {
  for (const p of scriptPaths) {
    const hits = readFileSync(p, "utf8").match(ANIMATION_RE);
    assert(!hits, `${shortName(p)}: ${hits && hits.join(", ")}`);
  }
});

check("no eval or new Function in the packaged code (MV3 CSP)", () => {
  for (const p of scriptPaths) {
    assert(!/\beval\s*\(|new\s+Function\s*\(/.test(readFileSync(p, "utf8")), `${shortName(p)} uses eval or new Function`);
  }
});

/* ---------- 4. Personal names ---------- */

console.log("\n4. Personal names (hash-checked)");
const SCANNED = [];
for (const dir of ["src", "platform", "store", "test", ".github"]) {
  for (const f of walk(join(ROOT, dir), ROOT)) SCANNED.push(f);
}
for (const f of ["README.md", "LICENSE", "build.sh", "build.mjs", ".gitignore"]) {
  if (existsSync(join(ROOT, f))) SCANNED.push(f);
}
const TEXT_EXT = /\.(js|mjs|html|css|json|md|txt|sh|yml|yaml|svg|gitignore)$|^\.gitignore$|LICENSE$/;

check("no personal name appears in any source, doc or store file", () => {
  const hits = [];
  for (const rel of SCANNED) {
    if (!TEXT_EXT.test(rel)) continue;
    if (rel === "test/verify.mjs") continue; // holds hashes only; scanned by its own logic
    const tokens = readFileSync(join(ROOT, ...rel.split("/")), "utf8").split(/[^A-Za-z0-9]+/);
    for (const t of tokens) {
      if (!t) continue;
      const digest = createHash("sha256").update(t.toLowerCase()).digest("hex");
      if (EXPECTED_NAME_HASHES.has(digest)) hits.push(`${rel}: "${t}"`);
    }
  }
  assert(hits.length === 0, hits.join("; "));
});

check("the author brand Neforus is present in the licence and README", () => {
  assert(readFileSync(join(ROOT, "LICENSE"), "utf8").includes("Neforus"), "LICENSE lacks Neforus");
  assert(readFileSync(join(ROOT, "README.md"), "utf8").includes("Neforus"), "README lacks Neforus");
});

/* ---------- 5. Packages ---------- */

console.log("\n5. Built packages (dist/)");

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Reads a ZIP through its central directory, the way unzip and browsers do.
function readZip(buf) {
  const eocd = buf.length - 22;
  assertEq(buf.readUInt32LE(eocd), 0x06054b50, "end-of-central-directory signature");
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  assertEq(buf.length - 22 - cdSize >= cdOffset, true, "central directory range");
  const entries = new Map();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    assertEq(buf.readUInt32LE(p), 0x02014b50, "central directory signature");
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    assertEq(buf.readUInt32LE(localOffset), 0x04034b50, `local header for ${name}`);
    const localName = buf.readUInt16LE(localOffset + 26);
    const localExtra = buf.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localName + localExtra;
    const raw = buf.subarray(start, start + csize);
    const data = method === 8 ? inflateRawSync(raw) : method === 0 ? raw : null;
    assert(data !== null, `${name}: unsupported method ${method}`);
    assertEq(data.length, usize, `${name} size`);
    assertEq(crc32(data), crc, `${name} CRC`);
    entries.set(name, data);
  }
  return entries;
}

function manifestRefs(manifest, browser) {
  const refs = new Set();
  for (const p of Object.values(manifest.icons)) refs.add(p);
  const action = manifest.action || manifest.browser_action;
  for (const p of Object.values(action.default_icon)) refs.add(p);
  refs.add(action.default_popup);
  refs.add(manifest.options_ui.page);
  if (browser === "chrome") refs.add(manifest.background.service_worker);
  else for (const s of manifest.background.scripts) refs.add(s);
  return refs;
}

const packages = [
  { label: "Chrome", file: `fidelio-${VERSION}-chrome.zip`, manifest: chromeManifest, browser: "chrome" },
  { label: "Firefox", file: `fidelio-${VERSION}-firefox.xpi`, manifest: firefoxManifest, browser: "firefox" }
];

let zipCache = new Map();
for (const pkg of packages) {
  const path = join(DIST, pkg.file);
  check(`${pkg.file} exists`, () => assert(existsSync(path), `${path} missing (run node build.mjs)`));
  if (!existsSync(path)) continue;

  check(`${pkg.file} is a valid ZIP with matching CRCs`, () => {
    const entries = readZip(readFileSync(path));
    zipCache.set(pkg.file, entries);
    assert(entries.size > 0, "empty archive");
  });

  check(`${pkg.file} holds every file its manifest references`, () => {
    const entries = zipCache.get(pkg.file) || readZip(readFileSync(path));
    for (const ref of manifestRefs(pkg.manifest, pkg.browser)) {
      assert(entries.has(ref), `${pkg.file} is missing ${ref}`);
    }
  });

  check(`${pkg.file} manifest.json is version ${VERSION}`, () => {
    const entries = zipCache.get(pkg.file);
    const m = JSON.parse(entries.get("manifest.json").toString("utf8"));
    assertEq(m.version, VERSION, "packaged version");
  });

  check(`${pkg.file} contains no test or build tooling`, () => {
    const entries = zipCache.get(pkg.file);
    for (const name of entries.keys()) {
      assert(!/^(test|build|dist|store)\//.test(name) && name !== "build.mjs", `unexpected ${name}`);
    }
  });

  check(`${pkg.file} is readable by Python's zipfile (independent reader)`, () => {
    const py = ["python", "python3"].find((cmd) => spawnSync(cmd, ["--version"]).status === 0);
    if (!py) {
      console.log("       (python not found, skipped)");
      return;
    }
    const probe = spawnSync(py, ["-I", "-c", "import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(len(z.namelist()))", path], { encoding: "utf8" });
    assertEq(probe.status, 0, `zipfile: ${probe.stderr}`);
  });
}

check("SHA256SUMS.txt matches the packages", () => {
  const sums = join(DIST, "SHA256SUMS.txt");
  assert(existsSync(sums), "SHA256SUMS.txt missing");
  const lines = readFileSync(sums, "utf8").trim().split("\n");
  assertEq(lines.length, 2, "line count");
  for (const line of lines) {
    const [hash, name] = line.split(/\s+/);
    const actual = createHash("sha256").update(readFileSync(join(DIST, name))).digest("hex");
    assertEq(actual, hash, `sha256 of ${name}`);
  }
});

/* ---------- U. Unit tests for the libraries ---------- */

console.log("\nU. Unit tests");

const sandbox = vm.createContext({
  console,
  TextEncoder,
  Uint8Array,
  ArrayBuffer,
  Blob,
  Response,
  CompressionStream,
  crypto,
  btoa,
  atob,
  URL
});
for (const lib of ["zip.js", "geometry.js", "defaults.js", "color.js", "images.js", "seal.js"]) {
  vm.runInContext(readFileSync(join(SRC, "lib", lib), "utf8"), sandbox, { filename: lib });
}
const L = sandbox.FidelioLib;

check("CRC-32 of '123456789' is 0xCBF43926", () => {
  assertEq(L.zip.crc32(new TextEncoder().encode("123456789")), 0xcbf43926, "crc32");
});

check("createZip output round-trips and passes CRC (deflate and stored entries)", async () => {
  const big = "fidelio ".repeat(5000);
  const bytes = await L.zip.createZip(
    [
      { name: "a.txt", data: "hello" },
      { name: "dir/big.txt", data: big },
      { name: "empty.bin", data: new Uint8Array(0) }
    ],
    new Date(2026, 0, 2, 3, 4, 6)
  );
  const entries = readZip(Buffer.from(bytes));
  assertEq(entries.get("a.txt").toString(), "hello", "a.txt");
  assertEq(entries.get("dir/big.txt").toString(), big, "big.txt");
  assertEq(entries.get("empty.bin").length, 0, "empty.bin");
});

check("a large compressible entry is actually deflated", async () => {
  const bytes = await L.zip.createZip([{ name: "x", data: "a".repeat(10000) }]);
  assert(bytes.length < 1000, `archive is ${bytes.length} bytes`);
});

check("fitRect centres the source and keeps its aspect", () => {
  const f = L.geometry.fitRect(1000, 500, 1920, 1080);
  assertEq(f.scale, 1.92, "scale");
  assertEq(f.w, 1920, "w");
  assertEq(f.h, 960, "h");
  assertEq(f.x, 0, "x");
  assertEq(f.y, 60, "y");
});

check("planSlices tiles a tall page and pulls the last band to the bottom", () => {
  assertEq(JSON.stringify(L.geometry.planSlices(2500, 1000)), JSON.stringify([0, 1000, 1500]), "2500/1000");
  assertEq(JSON.stringify(L.geometry.planSlices(2000, 1000)), JSON.stringify([0, 1000]), "2000/1000");
  assertEq(JSON.stringify(L.geometry.planSlices(800, 1000)), JSON.stringify([0]), "short page");
});

check("limitScale reduces only when the output exceeds the browser limits", () => {
  const ok = L.geometry.limitScale(800, 600, 3);
  assertEq(ok.reduced, false, "small element untouched");
  const tall = L.geometry.limitScale(20000, 100, 1);
  assertEq(tall.reduced, true, "wide element reduced");
  assert(tall.scale < 1 && tall.scale * 20000 <= 16384 + 1, `scale ${tall.scale}`);
  const huge = L.geometry.limitScale(10000, 10000, 8);
  assert(huge.scale * huge.scale * 1e8 <= 120e6 + 1e6, `area ${huge.scale}`);
});

check("effectiveScale multiplies by device pixel ratio only in relative mode", () => {
  assertEq(L.geometry.effectiveScale({ scale: 3, mode: "relative" }, 2), 6, "relative");
  assertEq(L.geometry.effectiveScale({ scale: 3, mode: "fixed" }, 2), 3, "fixed");
});

check("presets: FullHD, 2K, 4K and clamped custom sizes", () => {
  assertEq(L.geometry.presetSize("fhd").w, 1920, "fhd");
  assertEq(L.geometry.presetSize("2k").h, 1440, "2k");
  assertEq(L.geometry.presetSize("4k").w, 3840, "4k");
  assertEq(L.geometry.presetSize("none"), null, "none");
  const c = L.geometry.presetSize("custom", { w: 5, h: 99999 });
  assertEq(c.w, 16, "custom w clamps up");
  assertEq(c.h, 16384, "custom h clamps down");
});

check("file names stay inside the folder and drop path tricks", () => {
  const p = L.geometry.outputPath(L.geometry.FOLDER, "../evil:host", "2026-01-02_03-04-05", "element@3x", "png");
  assertEq(p, "Fidelio Screenshots/.._evil_host_2026-01-02_03-04-05_element@3x.png", "sanitised");
  assertEq(L.geometry.safeRelativePath("../../etc/passwd"), "etc/passwd", "no climbing");
  assertEq(L.geometry.safeRelativePath("/abs\\path"), "abs/path", "relative only");
  assertEq(L.geometry.safeRelativePath(""), "", "empty stays empty");
});

check("fileStamp is local time, zero padded", () => {
  assertEq(L.geometry.fileStamp(new Date(2026, 0, 2, 3, 4, 5)), "2026-01-02_03-04-05", "stamp");
});

check("snapRect expands outward to whole CSS pixels", () => {
  const r = L.geometry.snapRect({ x: 10.4, y: 20.6, width: 5.2, height: 3.1 });
  assertEq(JSON.stringify(r), JSON.stringify({ x: 10, y: 20, width: 6, height: 4 }), "snap");
});

check("SHA-256 of 'abc' matches the FIPS 180-2 vector", async () => {
  const d = await L.seal.sha256Bytes(new TextEncoder().encode("abc"));
  assertEq(L.seal.toHex(d), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256");
});

check("TimeStampReq has the expected DER shape", () => {
  const digest = new Uint8Array(32).fill(0xab);
  const nonce = new Uint8Array([0x41, 1, 2, 3, 4, 5, 6, 7]);
  const req = L.seal.buildTimeStampRequest(digest, nonce);
  assertEq(req[0], 0x30, "outer SEQUENCE");
  const hex = Buffer.from(req).toString("hex");
  assert(hex.startsWith("30"), "starts with SEQUENCE");
  assert(hex.includes("0609608648016503040201"), "contains the SHA-256 OID");
  assert(hex.includes("0420" + "ab".repeat(32)), "contains the 32-byte digest");
  assert(hex.endsWith("0101ff"), "certReq TRUE last");
  assert(hex.includes("02084101020304050607"), "nonce INTEGER");
});

check("TimeStampReq rejects bad digest and nonce lengths", () => {
  let threw = 0;
  try { L.seal.buildTimeStampRequest(new Uint8Array(31), new Uint8Array(8)); } catch (e) { threw++; }
  try { L.seal.buildTimeStampRequest(new Uint8Array(32), new Uint8Array(7)); } catch (e) { threw++; }
  assertEq(threw, 2, "both rejected");
});

check("openssl parses the request and reads back the digest algorithm and nonce", () => {
  const digest = new Uint8Array(32).map((_, i) => i);
  const nonce = new Uint8Array([0x4a, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60, 0x70]);
  const req = Buffer.from(L.seal.buildTimeStampRequest(digest, nonce));
  const dir = mkdtempSync(join(tmpdir(), "fidelio-verify-"));
  try {
    const file = join(dir, "req.tsq");
    writeFileSync(file, req);
    // An empty OPENSSL_CONF skips the system config file, which is missing on some installs.
    const probe = spawnSync("openssl", ["ts", "-query", "-in", file, "-text"], {
      encoding: "utf8",
      env: { ...process.env, OPENSSL_CONF: "" }
    });
    if (probe.error || probe.status === null) {
      console.log("       (openssl not found, skipped)");
      return;
    }
    assertEq(probe.status, 0, `openssl: ${probe.stderr}`);
    assert(/Hash Algorithm: sha256/i.test(probe.stdout), "openssl did not read sha256");
    // OpenSSL prints the nonce in upper case ("Nonce: 0x4A10203040506070").
    assert(probe.stdout.toUpperCase().includes("NONCE: 0X4A10203040506070"), "openssl did not read the nonce");
    assert(/Certificate required:\s*Yes/i.test(probe.stdout), "certReq not read as TRUE");
    const digestHex = Buffer.from(digest).toString("hex");
    // Hex columns look like "0000 - 00 01 ... 07-08 09 ...   ASCII"; the ASCII column follows three spaces.
    const dumped = [...probe.stdout.matchAll(/^\s*[0-9a-f]{4} - ([0-9a-f -]+?)\s{3}/gim)]
      .map((m) => m[1].replace(/[\s-]+/g, ""))
      .join("");
    assert(dumped.includes(digestHex), "openssl did not read the digest bytes");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

check("parseTimeStampStatus: granted with token, refused, and token-less grant", () => {
  const granted = Uint8Array.from([0x30, 0x07, 0x30, 0x03, 0x02, 0x01, 0x00, 0x30, 0x00]);
  const noToken = Uint8Array.from([0x30, 0x05, 0x30, 0x03, 0x02, 0x01, 0x00]);
  const refused = Uint8Array.from([0x30, 0x07, 0x30, 0x03, 0x02, 0x01, 0x02, 0x30, 0x00]);
  assertEq(L.seal.parseTimeStampStatus(granted).granted, true, "granted");
  assertEq(L.seal.parseTimeStampStatus(noToken).granted, false, "no token");
  assertEq(L.seal.parseTimeStampStatus(refused).granted, false, "refused");
  assertEq(L.seal.parseTimeStampStatus(refused).status, 2, "status value");
});

check("parseTimeStampStatus rejects truncated input", () => {
  let threw = false;
  try { L.seal.parseTimeStampStatus(Uint8Array.from([0x30, 0x20, 0x30])); } catch (e) { threw = true; }
  assert(threw, "truncated DER accepted");
});

check("parseColor handles rgb, rgba, slash alpha, hex and colour()", () => {
  const C = L.color;
  assertEq(JSON.stringify(C.parseColor("rgb(10, 20, 30)")), JSON.stringify([10, 20, 30, 1]), "rgb");
  assertEq(JSON.stringify(C.parseColor("rgba(0, 0, 0, 0.5)")), JSON.stringify([0, 0, 0, 0.5]), "rgba");
  assertEq(JSON.stringify(C.parseColor("rgb(255 0 0 / 50%)")), JSON.stringify([255, 0, 0, 0.5]), "slash alpha");
  assertEq(JSON.stringify(C.parseColor("#f80")), JSON.stringify([255, 136, 0, 1]), "short hex");
  assertEq(C.parseColor("color(srgb 1 0 0)")[0], 255, "colour()");
  assertEq(C.parseColor("currentcolor"), null, "unsupported");
});

check("colorsInCss pulls every stop and shadow colour, skipping transparent", () => {
  const css = "linear-gradient(90deg, rgb(255, 0, 0) 0%, #00ff00 50%, rgba(0,0,255,0) 100%)";
  assertEq(JSON.stringify(L.color.colorsInCss(css)), JSON.stringify(["#ff0000", "#00ff00"]), "stops");
  assertEq(JSON.stringify(L.color.colorsInCss("rgba(0, 0, 0, 0.5) 0px 2px 4px 0px")), JSON.stringify(["#000000"]), "shadow");
});

check("palette finds the two dominant colours with their shares", () => {
  const w = 4, h = 4;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const red = i % 2 === 0;
    data.set(red ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
  }
  const p = L.color.palette(data, w, h, 6);
  assertEq(p.length, 2, "two colours");
  assertEq(p[0].hex, "#ff0000", "first");
  assertEq(p[0].share, 0.5, "share");
});

check("palette ignores transparent pixels and merges near duplicates", () => {
  // (10,10,10) and (16,16,16) fall in neighbouring bins 18 apart, so they merge. The red pixel is transparent.
  const data = new Uint8ClampedArray([10, 10, 10, 255, 16, 16, 16, 255, 200, 0, 0, 0]);
  const p = L.color.palette(data, 3, 1, 6);
  assertEq(p.length, 1, "one colour after merge and alpha skip");
  assertEq(p[0].hex, "#0a0a0a", "the first colour wins");
});

check("parseSrcset reads width descriptors and keeps commas inside URLs", () => {
  const list = L.images.parseSrcset("a.jpg 480w, b.jpg 800w,  https://x.test/img?w=1,h=2 2x");
  assertEq(list.length, 3, "count");
  assertEq(list[1].width, 800, "800w");
  assertEq(list[2].url, "https://x.test/img?w=1,h=2", "comma kept");
  assertEq(list[2].density, 2, "2x");
});

check("urlsInCss extracts background URLs and skips data: URIs", () => {
  const css = 'url("a.png"), url(data:image/png;base64,AAAA), url(b.jpg)';
  assertEq(JSON.stringify(L.images.urlsInCss(css)), JSON.stringify(["a.png", "b.jpg"]), "urls");
});

check("rank puts the highest effective resolution first, scaling vectors up", () => {
  const ranked = L.images.rank([
    { url: "small.png", width: 100, height: 100, kind: "img" },
    { url: "photo.jpg", width: 800, height: 600, kind: "img" },
    { key: "svg-1", kind: "svg", vector: true, width: 100, height: 100 },
    { url: "small.png", width: 100, height: 100, kind: "img" }
  ]);
  assertEq(ranked.length, 3, "dedupe");
  assertEq(ranked[0].url, "photo.jpg", "photo first");
  assertEq(ranked[1].kind, "svg", "svg second (100×100×16 effective)");
});

check("defaults keep the v2 behaviour: editor on, legal shown, timestamp on", () => {
  const d = L.defaults;
  assertEq(d.editor, true, "editor");
  assertEq(d.legal, true, "legal");
  assertEq(d.legalTimestamp, true, "legalTimestamp");
  assertEq(d.format, "png", "format");
});

/* ---------- Summary ---------- */

await Promise.all(pending);
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("\nFailures:");
  for (const f of failures) console.log("  - " + f);
  process.exit(1);
}
