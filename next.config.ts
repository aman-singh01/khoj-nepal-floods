import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

// Response headers that do not depend on how pages are rendered. The Content-Security-
// Policy needs a fresh nonce per request, so it is set in src/middleware.ts.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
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
