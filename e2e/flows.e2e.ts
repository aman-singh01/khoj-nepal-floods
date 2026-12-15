import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

// A unique name per run so the tests do not depend on what is already in the database.
const NAME = `Aarati Shrestha${Date.now() % 100000}`;
// A record that gets held for moderation; the moderator tests publish it.
const HELD = `Held Record${Date.now() % 100000}`;

// Moderator accounts. ADMIN is listed in ADMIN_EMAILS (playwright.config.ts); MOD is invited by ADMIN.
const ADMIN = "admin@example.test";
const MOD = "mod@example.test";

// The server writes sign-in emails to this folder instead of sending them (MAIL_OUTBOX_DIR).
const OUTBOX = path.resolve(".e2e-mail");

async function mailsTo(address: string): Promise<{ to: string; text: string }[]> {
  let files: string[] = [];
  try {
    files = (await readdir(OUTBOX)).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return []; // nothing has been sent yet
  }
  const all = await Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(OUTBOX, f), "utf8"))));
  return all.filter((m) => m.to === address);
}

/** Ask for a sign-in link for `email` and return the link from the email that arrives. */
async function requestLink(page: Page, email: string): Promise<string> {
  const before = (await mailsTo(email)).length;
  await page.goto("/moderation");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText(/sign-in link is on its way/)).toBeVisible();
  await expect.poll(async () => (await mailsTo(email)).length, { timeout: 20_000 }).toBeGreaterThan(before);
  const list = await mailsTo(email);
  return list[list.length - 1]!.text.match(/https?:\/\/\S+/)![0];
}

/** The whole sign-in: ask, open the link, confirm. Leaves the page on the moderation queue. */
async function signInAs(page: Page, email: string): Promise<string> {
  const url = await requestLink(page, email);
  await page.goto(url);
  await page.getByRole("button", { name: "Sign in to moderation" }).click();
  await expect(page.getByRole("heading", { name: "Moderation queue" })).toBeVisible();
  return url;
}

async function axeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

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

  test("a validation error keeps what was typed and says what is wrong", async ({ page }) => {
    await page.goto("/report");
    await page.getByLabel("Full name").fill("Kept Name");
    await page.getByLabel("Your name").fill("A Relative");
    await page.getByLabel("Last seen location").fill("Trishuli camp");
    await page.getByRole("button", { name: "Submit record" }).click(); // consent not ticked
    await expect(page.getByText("You must confirm consent before publishing.")).toBeVisible();
    await expect(page.getByLabel("Full name")).toHaveValue("Kept Name");
    await expect(page.getByLabel("Last seen location")).toHaveValue("Trishuli camp");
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
    const held = HELD;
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

test.describe.serial("moderator accounts", () => {
  test("the sign-in page asks for an email and, while nobody has an account, offers the shared token", async ({ page }) => {
    await page.goto("/moderation");
    await expect(page.getByRole("heading", { name: /moderator sign-in/i })).toBeVisible();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.getByText("No account yet? Use the shared token")).toBeVisible();
  });

  test("a wrong shared token is refused", async ({ page }) => {
    await page.goto("/moderation");
    await page.getByText("No account yet? Use the shared token").click();
    await page.getByLabel("Shared moderator token").fill("dev-moderator-token");
    await page.getByRole("button", { name: "Sign in with the token" }).click();
    await expect(page.getByText("Incorrect moderator token.")).toBeVisible();
  });

  test("an address that is not a moderator gets the same answer and no email", async ({ page }) => {
    await page.goto("/moderation");
    await page.getByLabel("Email address").fill("stranger@example.test");
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page.getByText(/sign-in link is on its way/)).toBeVisible();
    await page.waitForTimeout(1500); // mail is sent after the response; give it time to (not) arrive
    expect(await mailsTo("stranger@example.test")).toHaveLength(0);
  });

  test("the shared token signs in while no administrator has an account", async ({ page }) => {
    await page.goto("/moderation");
    await page.getByText("No account yet? Use the shared token").click();
    await page.getByLabel("Shared moderator token").fill("e2e-moderator-token");
    await page.getByRole("button", { name: "Sign in with the token" }).click();
    await expect(page.getByRole("heading", { name: "Moderation queue" })).toBeVisible();
    await expect(page.getByText("Signed in as")).toContainText("shared token");
  });

  test("an administrator signs in with an emailed link that works only once", async ({ page }) => {
    const url = await signInAs(page, ADMIN);
    await expect(page.getByText("Signed in as")).toContainText(`${ADMIN} (admin)`);

    await page.getByRole("button", { name: "Sign out" }).click();
    await page.goto("/moderation");
    await expect(page.getByRole("heading", { name: /moderator sign-in/i })).toBeVisible();

    await page.goto(url); // the same link again
    await expect(page.getByText("This link does not work")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in to moderation" })).toHaveCount(0);
  });

  test("once an administrator has signed in, the shared token is no longer offered", async ({ page }) => {
    await page.goto("/moderation");
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.getByText("No account yet? Use the shared token")).toHaveCount(0);
  });

  test("an administrator invites a moderator, publishes a held record, and the log shows who", async ({ page }) => {
    await signInAs(page, ADMIN);

    await page.getByRole("link", { name: "Team and activity" }).click();
    await expect(page.getByRole("heading", { name: "Moderation team" })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);

    await page.getByLabel("Email address").fill(MOD);
    await page.getByRole("button", { name: "Invite" }).click();
    await expect(page.getByText(`${MOD} can now sign in`)).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(MOD) })).toBeVisible();

    await page.goto("/moderation");
    const card = page.locator("div.rounded-lg", { has: page.getByRole("link", { name: HELD }) });
    await card.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("link", { name: HELD })).toHaveCount(0); // gone from the queue

    await page.goto(`/persons?q=${encodeURIComponent(HELD)}`);
    await expect(page.getByText(HELD).first()).toBeVisible(); // and now public

    await page.goto("/moderation/team");
    const published = page.getByRole("listitem").filter({ hasText: HELD });
    await expect(published).toContainText(ADMIN);
    await expect(published).toContainText("published a record");
    await expect(page.getByRole("listitem").filter({ hasText: `invited: ${MOD}` })).toContainText(ADMIN);
  });

  test("a moderator can review the queue but cannot manage the team", async ({ page }) => {
    await signInAs(page, MOD);
    await expect(page.getByText("Signed in as")).toContainText(`${MOD} (moderator)`);
    await expect(page.getByRole("link", { name: "Team and activity" })).toHaveCount(0);

    await page.goto("/moderation/team");
    await expect(page.getByText("Only administrators can manage the team.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Invite" })).toHaveCount(0);
  });

  test("deactivating a moderator signs them out at once and stops new links", async ({ browser }) => {
    const adminPage = await (await browser.newContext()).newPage();
    const modPage = await (await browser.newContext()).newPage();
    await signInAs(adminPage, ADMIN);
    await signInAs(modPage, MOD);

    await adminPage.goto("/moderation/team");
    const row = adminPage.getByRole("row", { name: new RegExp(MOD) });
    await row.getByRole("button", { name: "Deactivate" }).click();
    await expect(row).toContainText("deactivated");

    await modPage.goto("/moderation"); // their session is gone
    await expect(modPage.getByRole("heading", { name: /moderator sign-in/i })).toBeVisible();

    const before = (await mailsTo(MOD)).length;
    await modPage.getByLabel("Email address").fill(MOD);
    await modPage.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(modPage.getByText(/sign-in link is on its way/)).toBeVisible(); // same answer as for anyone
    await modPage.waitForTimeout(1500);
    expect((await mailsTo(MOD)).length).toBe(before); // but no link was made

    await adminPage.context().close();
    await modPage.context().close();
  });
});

test.describe("machine endpoints", () => {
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
    expect(h["content-security-policy"]).toContain("object-src 'none'");
  });
});

test.describe("script policy (CSP)", () => {
  test("scripts need a per-request nonce; inline script is not allowed", async ({ request }) => {
    const a = (await request.get("/")).headers()["content-security-policy"];
    const b = (await request.get("/")).headers()["content-security-policy"];
    expect(a).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(a).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(a).not.toMatch(/script-src[^;]*'unsafe-eval'/);
    expect(a).not.toBe(b); // a fresh nonce each time
  });

  for (const path of ["/", "/report", "/persons", "/about", "/moderation", "/moderation/verify?token=invalid"]) {
    test(`${path} runs its scripts with no policy violations`, async ({ page }) => {
      const problems: string[] = [];
      page.on("console", (m) => { if (/content security policy|refused to/i.test(m.text())) problems.push(m.text()); });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => {
          console.error("Content Security Policy violation: " + e.violatedDirective + " " + e.blockedURI);
        });
      });
      await page.goto(path);
      // Next.js sets window.next once its scripts have run and the page is hydrated.
      await page.waitForFunction(() => typeof (window as unknown as { next?: unknown }).next !== "undefined");
      expect(problems).toEqual([]);
    });
  }

  test("injected markup with an inline event handler does not run", async ({ page }) => {
    // The realistic XSS vector: attacker-controlled HTML ends up in the page. With no
    // 'unsafe-inline', the browser refuses inline handlers.
    await page.goto("/about");
    const ran = await page.evaluate(async () => {
      (window as unknown as { __x?: number }).__x = 0;
      const d = document.createElement("div");
      d.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onload="window.__x=1" onerror="window.__x=1">';
      document.body.appendChild(d);
      await new Promise((r) => setTimeout(r, 300));
      return (window as unknown as { __x?: number }).__x;
    });
    expect(ran).toBe(0);
  });
});

test.describe("accessibility (axe, WCAG 2.1 A and AA)", () => {
  for (const path of ["/", "/report", "/persons", "/about", "/moderation", "/moderation/verify?token=invalid"]) {
    test(`no detectable violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
    });
  }
});

test.describe("Nepali interface", () => {
  async function useNepali(page: import("@playwright/test").Page) {
    await page.goto("/");
    await page.getByRole("button", { name: "नेपाली" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "ne");
  }

  test("the language switch changes the page and is remembered", async ({ page }) => {
    await useNepali(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("नेपाल बाढीमा हराएका व्यक्ति खोज्नुहोस्");
    await page.goto("/persons");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("रेकर्ड खोज्नुहोस्");
    await expect(page.locator("html")).toHaveAttribute("lang", "ne");
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Search records");
  });

  test("a browser that asks for Nepali gets Nepali without clicking", async ({ browser }) => {
    const ctx = await browser.newContext({ locale: "ne-NP", extraHTTPHeaders: { "Accept-Language": "ne-NP,ne;q=0.9" } });
    const page = await ctx.newPage();
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "ne");
    await ctx.close();
  });

  test("a record can be added in Nepali, and server messages are translated", async ({ page }) => {
    await useNepali(page);
    await page.goto("/report");
    await page.getByLabel("पूरा नाम").fill("आरती श्रेष्ठ");
    await page.getByLabel("तपाईंको नाम").fill("एक आफन्त");
    await page.getByRole("button", { name: "रेकर्ड पठाउनुहोस्" }).click(); // consent not ticked
    await expect(page.getByText("प्रकाशन गर्नुअघि सहमति पुष्टि गर्नुपर्छ।")).toBeVisible();
    await page.getByRole("checkbox", { name: /वैध कारण/ }).check();
    await page.getByRole("button", { name: "रेकर्ड पठाउनुहोस्" }).click();
    await page.waitForURL(/\/persons\/.+created=1/);
    await expect(page.getByText("रेकर्ड पठाइयो")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("आरती श्रेष्ठ");
  });

  for (const path of ["/", "/report", "/persons", "/about", "/official", "/updates"]) {
    test(`${path} in Nepali: no accessibility violations and no policy errors`, async ({ page }) => {
      const problems: string[] = [];
      page.on("console", (m) => { if (/content security policy|refused to/i.test(m.text())) problems.push(m.text()); });
      await useNepali(page);
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
      expect(problems).toEqual([]);
    });
  }
});
