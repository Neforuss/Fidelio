#!/usr/bin/env node
// Builds store-ready packages for Chrome and Firefox into ./dist.
// Zero npm dependencies: node:fs, node:path, node:zlib and node:crypto only.
//
//   node build.mjs      (also run by ./build.sh on Linux and macOS)
//
// Output:
//   dist/fidelio-<version>-chrome.zip
//   dist/fidelio-<version>-firefox.xpi
//   dist/SHA256SUMS.txt

import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const BUILD = join(ROOT, "build");
const DIST = join(ROOT, "dist");

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir).sort()) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, base));
    else out.push(relative(base, full).split(sep).join("/"));
  }
  return out;
}

function copyTree(src, dst) {
  for (const rel of listFiles(src)) {
    const target = join(dst, ...rel.split("/"));
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(src, ...rel.split("/")), target);
  }
}

// Standard ZIP: deflate when it helps, store otherwise. Fixed timestamp for reproducible output.
function zip(entries, when) {
  const d = when;
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const packed = deflateRawSync(data, { level: 9 });
    const method = packed.length < data.length ? 8 : 0;
    const body = method === 8 ? packed : data;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBytes, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(date, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBytes.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBytes);

    offset += 30 + nameBytes.length + body.length;
  }
  const cenBytes = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cenBytes.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cenBytes, eocd]);
}

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function main() {
  rmSync(BUILD, { recursive: true, force: true });
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });

  const firefoxManifest = JSON.parse(readFileSync(join(ROOT, "platform", "firefox", "manifest.json"), "utf8"));
  const chromeManifest = JSON.parse(readFileSync(join(ROOT, "platform", "chrome", "manifest.json"), "utf8"));
  const version = firefoxManifest.version;
  if (chromeManifest.version !== version) {
    throw new Error(`Version mismatch: Firefox ${version}, Chrome ${chromeManifest.version}`);
  }

  const targets = [
    { browser: "chrome", file: `fidelio-${version}-chrome.zip` },
    { browser: "firefox", file: `fidelio-${version}-firefox.xpi` }
  ];
  const when = new Date();
  const sums = [];

  for (const { browser, file } of targets) {
    const out = join(BUILD, browser);
    copyTree(join(ROOT, "src"), out);
    copyTree(join(ROOT, "platform", browser), out); // platform files win over shared ones
    const entries = listFiles(out).map((name) => ({ name, data: readFileSync(join(out, ...name.split("/"))) }));
    const archive = zip(entries, when);
    const target = join(DIST, file);
    writeFileSync(target, archive);
    sums.push(`${sha256(archive)}  ${file}`);
    console.log(`${file}  ${archive.length} bytes  ${entries.length} files`);
  }

  writeFileSync(join(DIST, "SHA256SUMS.txt"), sums.join("\n") + "\n");
  console.log("SHA256SUMS.txt");
  console.log(sums.join("\n"));
  console.log(`Built Fidelio ${version} into ${DIST}`);
}

main();
