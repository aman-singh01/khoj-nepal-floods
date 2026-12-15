import { describe, it, expect } from "vitest";
import { detectImageKind } from "./image";

const b = (...n: number[]) => Uint8Array.from(n);

describe("detectImageKind", () => {
  it("recognises JPEG, PNG and WebP by their first bytes", () => {
    expect(detectImageKind(b(0xff, 0xd8, 0xff, 0xe0, 0, 16))).toBe("jpg");
    expect(detectImageKind(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("png");
    expect(detectImageKind(Uint8Array.from([..."RIFF"].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [..."WEBP"].map((c) => c.charCodeAt(0)))))).toBe("webp");
  });
  it("rejects files that only claim to be images", () => {
    expect(detectImageKind(Uint8Array.from([..."<script>alert(1)</script>"].map((c) => c.charCodeAt(0))))).toBeNull();
    expect(detectImageKind(Uint8Array.from([..."GIF89a"].map((c) => c.charCodeAt(0))))).toBeNull();
    expect(detectImageKind(b())).toBeNull();
  });
});

import { stripMetadata } from "./image";

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const has = (b: Uint8Array, s: string) => Buffer.from(b).includes(Buffer.from(s));

/** Minimal JPEG: SOI, JFIF, EXIF (orientation + GPS-looking text), comment, SOS + data, EOI. */
function jpegWithExif(orientation: number) {
  const gps = ascii("GPS-LAT-27.7172N");
  const tiff = [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0, 0];
  const exif = [...ascii("Exif"), 0, 0, ...tiff, ...gps];
  const app1 = [0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255, ...exif];
  const jfif = [0xff, 0xe0, 0, 16, ...ascii("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const com = [0xff, 0xfe, 0, 10, ...ascii("owner:Bo")];
  const sos = [0xff, 0xda, 0, 4, 1, 2, 0xde, 0xad, 0xbe, 0xef, 0xff, 0xd9];
  return Uint8Array.from([0xff, 0xd8, ...jfif, ...app1, ...com, ...sos]);
}

describe("stripMetadata", () => {
  it("removes GPS and comments from a JPEG but keeps the picture data", () => {
    const out = stripMetadata(jpegWithExif(1), "jpg");
    expect(has(out, "GPS-LAT")).toBe(false);
    expect(has(out, "owner:")).toBe(false);
    expect(has(out, "JFIF")).toBe(true);
    expect(Array.from(out.slice(-6))).toEqual([0xde, 0xad, 0xbe, 0xef, 0xff, 0xd9]);
    expect(detectImageKind(out)).toBe("jpg");
  });
  it("keeps only the orientation, so rotated phone photos stay upright", () => {
    const out = stripMetadata(jpegWithExif(6), "jpg");
    expect(has(out, "GPS-LAT")).toBe(false);
    expect(has(out, "Exif")).toBe(true);
    const again = stripMetadata(out, "jpg"); // idempotent: orientation survives a second pass
    expect(Buffer.from(again).equals(Buffer.from(out))).toBe(true);
    const i = Buffer.from(out).indexOf(Buffer.from("Exif"));
    expect(out[i + 6 + 8 + 2 + 8 + 1]).toBe(6); // orientation value byte
  });
  it("throws on a truncated JPEG instead of storing it", () => {
    expect(() => stripMetadata(jpegWithExif(1).subarray(0, 30), "jpg")).toThrow();
    expect(() => stripMetadata(Uint8Array.from([0xff, 0xd8, 0xff]), "jpg")).toThrow();
  });
  it("drops text and EXIF chunks from a PNG", () => {
    const chunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...ascii(type), ...data, 0, 0, 0, 0];
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...chunk("IHDR", new Array(13).fill(1)), ...chunk("tEXt", ascii("Author\0Someone")), ...chunk("eXIf", ascii("GPS-LAT")),
      ...chunk("IDAT", [1, 2, 3]), ...chunk("IEND", [])]);
    const out = stripMetadata(png, "png");
    expect(has(out, "Someone")).toBe(false);
    expect(has(out, "GPS-LAT")).toBe(false);
    expect(has(out, "IDAT")).toBe(true);
    expect(() => stripMetadata(png.subarray(0, png.length - 20), "png")).toThrow();
  });
  it("drops EXIF and XMP chunks from a WebP and fixes the size", () => {
    const le = (n: number) => [n & 255, (n >> 8) & 255, 0, 0];
    const ch = (t: string, d: number[]) => [...ascii(t), ...le(d.length), ...d, ...(d.length % 2 ? [0] : [])];
    const body = [...ascii("WEBP"), ...ch("VP8X", [0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0]), ...ch("VP8 ", [9, 9, 9, 9]), ...ch("EXIF", ascii("GPS-LAT!")), ...ch("XMP ", ascii("owner"))];
    const webp = Uint8Array.from([...ascii("RIFF"), ...le(body.length), ...body]);
    const out = stripMetadata(webp, "webp");
    expect(has(out, "GPS-LAT")).toBe(false);
    expect(has(out, "owner")).toBe(false);
    expect(out[8 + 12 + 8]).toBe(0); // VP8X flags cleared
    expect(out[4] | (out[5] << 8)).toBe(out.length - 8);
    expect(detectImageKind(out)).toBe("webp");
  });
});
