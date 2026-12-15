import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { BLOB_TOKEN } from "./env";
import { detectImageKind, MIME_BY_KIND, stripMetadata, ImageParseError } from "./image";

const MAX_BYTES = 6 * 1024 * 1024; // 6 MB
const ALLOWED = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export interface StoredPhoto {
  url: string;
}

export class PhotoError extends Error {}

/**
 * Store an uploaded photo and return a public URL.
 *  - With a Vercel Blob token: uploaded to Blob storage (use this in production).
 *  - Without one: written to ./public/uploads (local dev only - serverless
 *    filesystems are ephemeral).
 */
export async function storePhoto(file: File): Promise<StoredPhoto> {
  if (file.size === 0) throw new PhotoError("The photo file is empty.");
  if (file.size > MAX_BYTES) throw new PhotoError("Photo must be 6 MB or smaller.");

  const declared = ALLOWED.get(file.type);
  const original = Buffer.from(await file.arrayBuffer());
  // The declared type is chosen by the client; the first bytes decide what the file is.
  const kind = detectImageKind(original);
  if (!declared || !kind || declared !== kind) {
    throw new PhotoError("Photo must be a JPEG, PNG or WebP image.");
  }
  // Remove GPS position, camera and owner details before the file is stored or served.
  let bytes: Buffer;
  try {
    bytes = Buffer.from(stripMetadata(original, kind));
  } catch (err) {
    if (err instanceof ImageParseError) throw new PhotoError("The photo file looks damaged.");
    throw err;
  }
  const ext = kind;
  const contentType = MIME_BY_KIND[kind];

  const key = `photos/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${ext}`;

  if (BLOB_TOKEN) {
    const { put } = await import("@vercel/blob");
    const { url } = await put(key, bytes, {
      access: "public",
      token: BLOB_TOKEN,
      contentType,
    });
    return { url };
  }

  const dir = path.join(process.cwd(), "public", "uploads", path.dirname(key));
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(process.cwd(), "public", "uploads", key), bytes);
  return { url: `/uploads/${key}` };
}
