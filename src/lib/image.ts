/**
 * Decide an upload's real type from its first bytes. The `type` a browser sends is
 * chosen by the client and can be anything, so it is not trusted.
 */
export type ImageKind = "jpg" | "png" | "webp";

export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => bytes[i] === b)) return "png";
  const ascii = (from: number, s: string) => [...s].every((c, i) => bytes[from + i] === c.charCodeAt(0));
  if (bytes.length >= 12 && ascii(0, "RIFF") && ascii(8, "WEBP")) return "webp";
  return null;
}

export const MIME_BY_KIND: Record<ImageKind, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** Thrown when a file looks like an image but cannot be parsed safely. */
export class ImageParseError extends Error {}

/**
 * Remove metadata that can identify a person or place (GPS position, camera and
 * owner details, free-text comments) without re-encoding the picture, so pixels are
 * untouched. JPEG keeps only the orientation value, so phone photos are not shown
 * sideways. If the file cannot be parsed, it throws rather than store it unchanged.
 */
export function stripMetadata(bytes: Uint8Array, kind: ImageKind): Uint8Array {
  if (kind === "jpg") return stripJpeg(bytes);
  if (kind === "png") return stripPng(bytes);
  return stripWebp(bytes);
}

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

/** Orientation (1-8) from an EXIF APP1 payload, or 1. */
function exifOrientation(seg: Uint8Array): number {
  // seg = "Exif\0\0" + TIFF
  if (seg.length < 22 || tag(seg, 0) !== "Exif") return 1;
  const t = 6;
  const little = seg[t] === 0x49 && seg[t + 1] === 0x49;
  if (!little && !(seg[t] === 0x4d && seg[t + 1] === 0x4d)) return 1;
  const r16 = (o: number) => (little ? seg[o] | (seg[o + 1] << 8) : u16(seg, o));
  const r32 = (o: number) => (little ? le32(seg, o) : u32(seg, o));
  const ifd = t + r32(t + 4);
  if (ifd + 2 > seg.length) return 1;
  const n = r16(ifd);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > seg.length) return 1;
    if (r16(e) === 0x0112) {
      const v = r16(e + 8);
      return v >= 1 && v <= 8 ? v : 1;
    }
  }
  return 1;
}

function orientationSegment(o: number): Uint8Array {
  // APP1, length 34: "Exif\0\0", big-endian TIFF, one IFD0 entry (Orientation).
  return Uint8Array.from([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0,
    0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8,
    0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0, 0, 0, 1, 0x00, o, 0, 0,
    0, 0, 0, 0,
  ]);
}

function stripJpeg(b: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = [b.subarray(0, 2)]; // SOI
  let orientation = 1;
  let i = 2;
  let insertAt = 1; // index in `kept` after which the orientation segment goes
  for (;;) {
    if (i + 4 > b.length || b[i] !== 0xff) throw new ImageParseError("bad JPEG");
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; } // padding
    if (m === 0xd9) { kept.push(b.subarray(i)); break; } // EOI
    const len = u16(b, i + 2);
    if (len < 2 || i + 2 + len > b.length) throw new ImageParseError("bad JPEG segment");
    const seg = b.subarray(i, i + 2 + len);
    if (m === 0xda) { kept.push(b.subarray(i)); break; } // scan data to the end, verbatim
    const drop = m === 0xe1 || (m >= 0xe3 && m <= 0xed) || m === 0xfe;
    if (m === 0xe1) {
      const o = exifOrientation(seg.subarray(4));
      if (o !== 1) orientation = o;
    }
    if (!drop) {
      kept.push(seg);
      if (m === 0xe0 && kept.length === 2) insertAt = 2; // keep JFIF first
    }
    i += 2 + len;
  }
  if (orientation !== 1) kept.splice(insertAt, 0, orientationSegment(orientation));
  return concat(kept);
}

function stripPng(b: Uint8Array): Uint8Array {
  const DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);
  const kept: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  let sawEnd = false;
  while (i < b.length) {
    if (i + 12 > b.length) throw new ImageParseError("bad PNG");
    const len = u32(b, i);
    const end = i + 12 + len;
    if (end > b.length) throw new ImageParseError("bad PNG chunk");
    const type = tag(b, i + 4);
    if (!DROP.has(type)) kept.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") { sawEnd = true; break; }
  }
  if (!sawEnd) throw new ImageParseError("PNG has no end");
  return concat(kept);
}

function stripWebp(b: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = [];
  let i = 12;
  while (i < b.length) {
    if (i + 8 > b.length) throw new ImageParseError("bad WebP");
    const type = tag(b, i);
    const size = le32(b, i + 4);
    const end = i + 8 + size + (size & 1);
    if (end > b.length + (size & 1)) throw new ImageParseError("bad WebP chunk");
    const chunk = b.slice(i, Math.min(end, b.length));
    if (type === "EXIF" || type === "XMP ") { i = end; continue; }
    if (type === "VP8X" && chunk.length >= 9) chunk[8] &= ~(0x08 | 0x04); // EXIF and XMP flags
    kept.push(chunk);
    i = end;
  }
  const body = concat(kept);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12), 0);
  const total = out.length - 8;
  out[4] = total & 255; out[5] = (total >> 8) & 255; out[6] = (total >> 16) & 255; out[7] = (total >>> 24) & 255;
  out.set(body, 12);
  return out;
}
