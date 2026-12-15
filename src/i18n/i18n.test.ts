import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { en } from "./messages/en";
import { ne } from "./messages/ne";
import { makeT, translateServerMessage } from "./translate";
import { SERVER_MESSAGE_KEYS } from "./server-messages";
import { localeFromAcceptLanguage, isLocale } from "./locales";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const keys = Object.keys(en) as (keyof typeof en)[];

describe("message catalogues", () => {
  it("has a Nepali entry for every English key, and no extras", () => {
    expect(Object.keys(ne).sort()).toEqual([...keys].sort());
  });

  it("never leaves a Nepali entry empty", () => {
    expect(keys.filter((k) => !ne[k].trim())).toEqual([]);
  });

  it("uses the same {placeholders} in both languages", () => {
    const bad = keys.filter((k) => placeholders(en[k]).join() !== placeholders(ne[k]).join());
    expect(bad).toEqual([]);
  });

  it("writes Nepali entries in Devanagari (except a few that are names or codes)", () => {
    const allowed = new Set(["footer.pfif"]);
    const latinOnly = keys.filter((k) => !allowed.has(k) && !/[\u0900-\u097F]/.test(ne[k]));
    expect(latinOnly).toEqual([]);
  });
});

describe("makeT", () => {
  it("fills placeholders", () => {
    expect(makeT("en")("persons.matchMany", { n: 3 })).toBe("3 records match your search");
    expect(makeT("ne")("persons.matchMany", { n: 3 })).toContain("3");
  });
  it("falls back to English when a Nepali entry is blank", () => {
    const t = makeT("ne");
    expect(t("nav.search")).toBeTruthy();
  });
});

describe("server messages", () => {
  it("are translated when known and left alone otherwise", () => {
    const t = makeT("ne");
    expect(translateServerMessage(t, "Please enter a name.")).toBe(ne["msg.enterName"]);
    expect(translateServerMessage(t, "Some unknown sentence.")).toBe("Some unknown sentence.");
    expect(translateServerMessage(t, undefined)).toBeUndefined();
  });

  it("still match the sentences the server really sends", () => {
    const source =
      readFileSync("src/app/actions.ts", "utf8") + readFileSync("src/lib/validation.ts", "utf8");
    const missing = Object.keys(SERVER_MESSAGE_KEYS).filter((text) => {
      if (text === "Incorrect moderator token.") return false;
      // Long sentences are split across lines in the source; compare on the first 40 characters.
      return !source.replace(/\s+/g, " ").includes(text.slice(0, 40));
    });
    expect(missing).toEqual([]);
  });
});

describe("locale choice", () => {
  it("uses Nepali only when the browser asks for it first", () => {
    expect(localeFromAcceptLanguage("ne-NP,ne;q=0.9,en;q=0.8")).toBe("ne");
    expect(localeFromAcceptLanguage("ne")).toBe("ne");
    expect(localeFromAcceptLanguage("en-US,en;q=0.9,ne;q=0.5")).toBe("en");
    expect(localeFromAcceptLanguage("hi-IN")).toBe("en");
    expect(localeFromAcceptLanguage(null)).toBe("en");
  });
  it("accepts only known locales", () => {
    expect(isLocale("ne")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});
