import { defineConfig } from "@playwright/test";

const PORT = 3100;

// Uses an installed Google Chrome ("chrome" channel) so no browser download is needed.
// On GitHub's ubuntu runners Chrome is preinstalled. Set E2E_BROWSER=chromium to use
// Playwright's own browser after `npx playwright install chromium`.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.E2E_BROWSER === "chromium" ? undefined : "chrome",
    trace: "retain-on-failure",
  },
  webServer: {
    // Fresh embedded database each run: delete, migrate, build, serve.
    command: `node -e "require('fs').rmSync('.pglite-e2e',{recursive:true,force:true})" && npm run db:migrate && npm run build && npm run start -- -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: {
      DATABASE_URL: "pglite:./.pglite-e2e",
      IP_HASH_SALT: "e2e-salt",
      MODERATION_TOKEN: "e2e-moderator-token",
      NEXT_PUBLIC_SITE_URL: `http://localhost:${PORT}`,
    },
  },
});
