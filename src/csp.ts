/**
 * Content-Security-Policy for pages. Scripts run only if they carry this request's
 * nonce (or were loaded by a script that does, 'strict-dynamic'), so injected markup
 * cannot run code even if escaping ever failed.
 */
export function buildCsp(nonce: string, dev: boolean): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Inline styles are used by Next.js and next/font; style injection cannot run code.
    "style-src 'self' 'unsafe-inline'",
    // Uploaded photos come from object storage (https) or the same origin.
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ];
  if (!dev) directives.push("upgrade-insecure-requests");
  return directives.join("; ");
}
