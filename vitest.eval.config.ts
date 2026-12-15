import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Separate from `npm test`: the matching evaluation is slow and writes a report.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/eval/**/*.eval.ts"],
    setupFiles: ["./src/test/setup.ts"],
    env: {
      DATABASE_URL: "pglite:memory",
      IP_HASH_SALT: "eval-salt",
      MODERATION_TOKEN: "eval-mod-token",
      RECORD_TTL_DAYS: "30",
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
    },
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
