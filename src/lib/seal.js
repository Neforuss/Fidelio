/* Hashing and RFC 3161 timestamp-request helpers for Legal Capture.
 * Exposes FidelioLib.seal. DER is built by hand so there are zero dependencies. */
(function (root) {
  "use strict";

  // id-sha256 = 2.16.840.1.101.3.4.2.1
  const OID_SHA256 = Uint8Array.from([0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01]);

  function concat(parts) {
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }

  function derLength(n) {
    if (n < 0x80) return [n];
    const bytes = [];
    while (n > 0) {
      bytes.unshift(n & 0xff);
      n = Math.floor(n / 256);
    }
    return [0x80 | bytes.length, ...bytes];
  }

  function tlv(tag, content) {
    const body = content instanceof Uint8Array ? content : Uint8Array.from(content);
    return concat([Uint8Array.from([tag, ...derLength(body.length)]), body]);
  }

  const seq = (...parts) => tlv(0x30, concat(parts));
  const int = (bytes) => tlv(0x02, Uint8Array.from(bytes));

  /* TimeStampReq (RFC 3161 section 2.4.1) with certReq TRUE. */
  function buildTimeStampRequest(digest, nonce) {
    if (!(digest instanceof Uint8Array) || digest.length !== 32) {
      throw new Error("SHA-256 digest must be 32 bytes");
    }
    if (!(nonce instanceof Uint8Array) || nonce.length !== 8) {
      throw new Error("Nonce must be 8 bytes");
    }
    const algorithm = seq(tlv(0x06, OID_SHA256), tlv(0x05, []));
    const imprint = seq(algorithm, tlv(0x04, digest));
    return seq(int([1]), imprint, tlv(0x02, nonce), tlv(0x01, [0xff]));
  }

  // Nonce whose first byte is non-zero and positive, so the DER INTEGER is minimal.
  function randomNonce() {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    bytes[0] = (bytes[0] & 0x7f) | 0x40;
    return bytes;
  }

  function readTlv(buf, pos) {
    if (pos + 2 > buf.length) throw new Error("Truncated DER");
    const tag = buf[pos];
    let len = buf[pos + 1];
    let hdr = 2;
    if (len & 0x80) {
      const n = len & 0x7f;
      if (n === 0 || n > 4 || pos + 2 + n > buf.length) throw new Error("Unsupported DER length");
      len = 0;
      for (let i = 0; i < n; i++) len = len * 256 + buf[pos + 2 + i];
      hdr = 2 + n;
    }
    const start = pos + hdr;
    const end = start + len;
    if (end > buf.length) throw new Error("Truncated DER");
    return { tag, start, end, next: end };
  }

  /* TimeStampResp: status 0 (granted) or 1 (granted with mods) plus a token is success. */
  function parseTimeStampStatus(bytes) {
    const outer = readTlv(bytes, 0);
    if (outer.tag !== 0x30) throw new Error("TimeStampResp is not a SEQUENCE");
    const info = readTlv(bytes, outer.start);
    if (info.tag !== 0x30) throw new Error("PKIStatusInfo is not a SEQUENCE");
    const status = readTlv(bytes, info.start);
    if (status.tag !== 0x02) throw new Error("PKIStatus is not an INTEGER");
    let value = 0;
    for (let i = status.start; i < status.end; i++) value = value * 256 + bytes[i];
    const hasToken = info.next < outer.end;
    return { status: value, granted: (value === 0 || value === 1) && hasToken };
  }

  async function sha256Bytes(bytes) {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  }

  function toHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function fromHex(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  function toBase64(bytes) {
    let bin = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }

  const api = {
    OID_SHA256,
    buildTimeStampRequest,
    parseTimeStampStatus,
    randomNonce,
    sha256Bytes,
    toHex,
    fromHex,
    toBase64
  };
  root.FidelioLib = root.FidelioLib || {};
  root.FidelioLib.seal = api;
})(typeof self !== "undefined" ? self : globalThis);
