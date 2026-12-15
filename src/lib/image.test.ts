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
