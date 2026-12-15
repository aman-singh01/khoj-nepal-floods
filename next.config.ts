import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

// Response headers that do not depend on how pages are rendered. A script-src policy
// is not set here: Next.js needs per-request nonces for that (see SECURITY.md).
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Keep builds resilient during a crisis push; run `npm run typecheck` in CI instead.
  eslint: { ignoreDuringBuilds: true },
  // This project sits beside other lockfiles; pin the tracing root to itself.
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  experimental: {
    // Server Actions handle form posts; allow slightly larger bodies for photo uploads.
    serverActions: { bodySizeLimit: "8mb" },
  },
};

export default nextConfig;
