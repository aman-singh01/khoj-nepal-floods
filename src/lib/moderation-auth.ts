import { timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { MODERATION_TOKEN, SITE_URL } from "./env";
import { getActorForSession, type Actor } from "./moderators";

/** Holds a random session token. The server stores only its hash. */
export const SESSION_COOKIE = "khoj_session";

/**
 * The shared secret. It still authorizes the machine endpoints (feed refresh, import,
 * purge) through a header, and it can open a break-glass session until the first
 * administrator has signed in (see tokenLoginAllowed in moderators.ts).
 */
export function tokenValid(candidate: string | undefined | null): boolean {
  if (!candidate || !MODERATION_TOKEN) return false; // no token configured: it is off
  const a = Buffer.from(candidate);
  const b = Buffer.from(MODERATION_TOKEN);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Cookie settings. `secure` follows the public URL, so plain-http local runs still work. */
export function sessionCookieOptions(expires: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: SITE_URL.startsWith("https://"),
    path: "/",
    expires,
  };
}

/** The signed-in moderator for this request, or null. */
export async function getModerator(): Promise<Actor | null> {
  const jar = await cookies();
  const value = jar.get(SESSION_COOKIE)?.value;
  if (!value) return null;
  return getActorForSession(value);
}

/** True when the current request carries a valid moderator session. */
export async function isModerator(): Promise<boolean> {
  return (await getModerator()) !== null;
}
