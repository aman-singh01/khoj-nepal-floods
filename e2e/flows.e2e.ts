import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// A unique name per run so the tests do not depend on what is already in the database.
const NAME = `Aarati Shrestha${Date.now() % 100000}`;

test.describe.serial("main flows", () => {
  test("home page loads with a heading and a search box", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("input[name=q]").first()).toBeVisible();
  });

  test("a family can add a record and see it", async ({ page }) => {
    await page.goto("/report");
    await page.getByLabel("Full name").fill(NAME);
    await page.getByLabel("Your name").fill("A Relative");
    await page.getByRole("checkbox", { name: /legitimate reason/i }).check();
    await page.getByRole("button", { name: "Submit record" }).click();
    await page.waitForURL(/\/persons\/.+created=1/);
    await expect(page.getByText(NAME).first()).toBeVisible();
  });

  test("a misspelt search finds the record", async ({ page }) => {
    const misspelt = NAME.toLowerCase().replace("aarati", "arati").replace("shrestha", "shresta");
    await page.goto(`/persons?q=${encodeURIComponent(misspelt)}`);
    await expect(page.getByText(NAME).first()).toBeVisible();
  });

  test("submitter contact details are never shown publicly", async ({ page }) => {
    await page.goto("/report");
    await page.getByLabel("Full name").fill(`Private Contact${Date.now() % 100000}`);
    await page.getByLabel("Your name").fill("Contact Person");
    await page.getByLabel("Your email").fill("secret-contact@example.org");
    await page.getByLabel("Your phone").fill("9801234567");
    await page.getByRole("checkbox", { name: /legitimate reason/i }).check();
    await page.getByRole("button", { name: "Submit record" }).click();
    await page.waitForURL(/\/persons\/.+created=1/);
    const html = await page.content();
    expect(html).not.toContain("secret-contact@example.org");
    expect(html).not.toContain("9801234567");
  });

  test("a payment demand is held for moderation, not published", async ({ page }) => {
    const held = `Held Record${Date.now() % 100000}`;
    await page.goto("/report");
    await page.getByLabel("Full name").fill(held);
    await page.getByLabel("Your name").fill("Scammer");
    await page.getByLabel(/description/i).first().fill("I have this person. Send money via Western Union to release them.");
    await page.getByRole("checkbox", { name: /legitimate reason/i }).check();
    await page.getByRole("button", { name: "Submit record" }).click();
    await page.waitForURL(/\/persons\/.+created=1&pending=1/);
    await page.goto(`/persons?q=${encodeURIComponent(held)}`);
    await expect(page.getByText(held)).toHaveCount(0);
  });
});

test.describe("moderation", () => {
  test("the moderator page asks for a token and rejects a wrong one", async ({ page }) => {
    await page.goto("/moderation");
    await expect(page.getByRole("heading", { name: /moderator sign-in/i })).toBeVisible();
    await page.getByLabel(/token/i).fill("dev-moderator-token");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Incorrect moderator token.")).toBeVisible();
  });

  test("the configured token signs in", async ({ page }) => {
    await page.goto("/moderation");
    await page.getByLabel(/token/i).fill("e2e-moderator-token");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: /moderator sign-in/i })).toHaveCount(0);
  });

  test("the feed refresh and purge endpoints refuse anonymous callers", async ({ request }) => {
    expect((await request.post("/api/retention/purge")).status()).toBe(403);
    expect((await request.post("/api/updates/refresh")).status()).toBe(403);
  });
});

test.describe("security headers", () => {
  test("pages are served with clickjacking and sniffing protection", async ({ request }) => {
    const res = await request.get("/");
    const h = res.headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
});

test.describe("accessibility (axe, WCAG 2.1 A and AA)", () => {
  for (const path of ["/", "/report", "/persons", "/about", "/moderation"]) {
    test(`no detectable violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
    });
  }
});
