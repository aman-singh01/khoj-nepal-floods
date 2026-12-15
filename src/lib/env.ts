import { randomBytes } from "node:crypto";

/** Small typed accessors for environment configuration. */

// In production the development defaults below must never apply: a missing secret
// fails closed (moderation disabled) or gets a random value, instead of falling back
// to a value that is written in the README.
const isProd = process.env.NODE_ENV === "production";

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || "http://localhost:3000";

// Without a salt in production, use a random per-process one: IP hashes stay unlinkable
// to real addresses (rate limiting then works per server instance only).
export const IP_HASH_SALT =
  process.env.IP_HASH_SALT || (isProd ? randomBytes(16).toString("hex") : "dev-only-change-me");

// Empty in production when unset: tokenValid() then rejects everything. Read at call time
// by moderationToken() so a session can be bound to the token's current value.
export function moderationToken(): string {
  return process.env.MODERATION_TOKEN || (process.env.NODE_ENV === "production" ? "" : "dev-moderator-token");
}
export const MODERATION_TOKEN = moderationToken();

export const RECORD_TTL_DAYS = Number(process.env.RECORD_TTL_DAYS || "180");

export const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN || "";
