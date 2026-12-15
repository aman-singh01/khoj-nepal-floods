import { describe, it, expect } from "vitest";
import { databaseUrlProblems } from "./db-url";

const GOOD = "postgresql://user:s3cretPass@ep-example-123.us-east-2.aws.neon.tech/neondb?sslmode=require";

describe("databaseUrlProblems", () => {
  it("accepts a normal Postgres URL, with either scheme", () => {
    expect(databaseUrlProblems(GOOD)).toEqual([]);
    expect(databaseUrlProblems(GOOD.replace("postgresql:", "postgres:"))).toEqual([]);
    expect(databaseUrlProblems(`  ${GOOD}\n`)).toEqual([]); // surrounding whitespace is trimmed, as the app does
  });

  it("refuses an empty or missing value, which would silently use a throwaway database", () => {
    for (const v of [undefined, null, "", "   "]) {
      expect(databaseUrlProblems(v)).toEqual([expect.stringContaining("empty or not set")]);
    }
  });

  it("refuses the embedded test database", () => {
    expect(databaseUrlProblems("pglite")).toEqual([expect.stringContaining("embedded")]);
    expect(databaseUrlProblems("pglite:./.pglite")).toEqual([expect.stringContaining("embedded")]);
  });

  it("names the common paste mistakes", () => {
    expect(databaseUrlProblems(`"${GOOD}"`).join()).toMatch(/quote/);
    expect(databaseUrlProblems(`'${GOOD}'`).join()).toMatch(/quote/);
    expect(databaseUrlProblems(`DATABASE_URL=${GOOD}`).join()).toMatch(/DATABASE_URL=/);
    expect(databaseUrlProblems(`${GOOD}\nextra`).join()).toMatch(/spaces or line breaks/);
  });

  it("refuses something that is not a Postgres URL", () => {
    expect(databaseUrlProblems("https://example.org/db").join()).toMatch(/must start with postgres/);
    expect(databaseUrlProblems("not a url").join()).toMatch(/spaces|not a valid URL/);
    expect(databaseUrlProblems("ep-example-123.neon.tech/neondb")).toEqual([expect.stringContaining("not a valid URL")]);
  });

  it("never repeats the value, since it contains a password and run logs can be public", () => {
    const attempts = [GOOD, `"${GOOD}"`, `DATABASE_URL=${GOOD}`, `${GOOD} extra`, "https://user:s3cretPass@host/db", "s3cretPass"];
    for (const value of attempts) {
      const out = databaseUrlProblems(value).join(" ");
      expect(out).not.toContain("s3cretPass");
      expect(out).not.toContain("neon.tech");
    }
  });
});
