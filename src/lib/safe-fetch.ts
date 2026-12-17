/**
 * Outbound fetches for feeds and updates. Two guards the plain `fetch` does not give:
 *
 *  - the address must be a public http(s) host, so an import URL cannot point the server
 *    at localhost, a private network or a cloud metadata address;
 *  - the body is read as a stream and stopped at `maxBytes`, instead of being downloaded
 *    whole and measured afterwards.
 *
 * It checks the host name and any redirect target as written. It does not resolve DNS, so a
 * public name that points at a private address is not caught; the import endpoints are only
 * open to administrators.
 */

const PRIVATE_V4: Array<[number, number]> = [
  [0x00000000, 8], // 0.0.0.0/8
  [0x0a000000, 8], // 10.0.0.0/8
  [0x64400000, 10], // 100.64.0.0/10 carrier-grade NAT
  [0x7f000000, 8], // 127.0.0.0/8
  [0xa9fe0000, 16], // 169.254.0.0/16 link-local, cloud metadata
  [0xac100000, 12], // 172.16.0.0/12
  [0xc0a80000, 16], // 192.168.0.0/16
];

function ipv4ToInt(host: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

/** Throws unless `raw` is an http(s) URL on a host that is not local or private. */
export function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("only http and https URLs are allowed");
  }
  if (url.username || url.password) throw new Error("URLs with credentials are not allowed");

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) throw new Error("not a valid URL");
  const blocked = () => new Error("that address is not a public host");

  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw blocked();
  }
  const v4 = ipv4ToInt(host);
  if (v4 !== null) {
    for (const [base, bits] of PRIVATE_V4) {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if (((v4 & mask) >>> 0) === base) throw blocked();
    }
  } else if (host.includes(":")) {
    // IPv6 literal: loopback, unspecified, unique-local (fc00::/7), link-local (fe80::/10),
    // and IPv4-mapped addresses, which could hide a private IPv4 address.
    if (host === "::" || host === "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith("::ffff:")) {
      throw blocked();
    }
  }
  return url;
}

/** Read a response body, throwing "feed too large" as soon as it passes `maxBytes`. */
export async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error("feed too large");
  if (!res.body) return "";

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error("feed too large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export interface SafeFetchOptions {
  maxBytes: number;
  timeoutMs: number;
  headers?: Record<string, string>;
}

/** GET a public http(s) URL and return its body as text, within the size and time limits. */
export async function fetchPublicText(raw: string, opts: SafeFetchOptions): Promise<string> {
  assertPublicHttpUrl(raw);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
  try {
    const res = await fetch(raw, { signal: ctrl.signal, headers: opts.headers, redirect: "follow" });
    if (res.url) assertPublicHttpUrl(res.url); // a redirect must not land on a private address
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim());
    return await readLimited(res, opts.maxBytes);
  } finally {
    clearTimeout(timer);
  }
}
