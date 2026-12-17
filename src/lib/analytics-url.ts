/**
 * What the visit counter may see. Khoj pages are about people who are missing, so the
 * counter must never learn whose record was opened or what someone searched for.
 *
 *  - query strings and fragments are removed (search terms, filters, tokens)
 *  - a record page /persons/<id> is counted as /persons/[id]
 *  - moderator pages are not counted at all
 *
 * Returns the URL to send, or null to send nothing.
 */
export function analyticsUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.pathname === "/moderation" || url.pathname.startsWith("/moderation/"))
    return null;
  const path = url.pathname.replace(/^\/persons\/[^/]+/, "/persons/[id]");
  return `${url.origin}${path}`;
}
