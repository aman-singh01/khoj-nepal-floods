import { describe, it, expect } from "vitest";
import { scoreName, phoneticKey, candidateTerms, MATCH_THRESHOLD } from "./fuzzy";
import { normalizeName, transliterateDevanagari } from "./text";

const score = (q: string, c: string) => scoreName(normalizeName(q), normalizeName(c));

describe("phoneticKey", () => {
  it("folds common transliteration variants to one key", () => {
    expect(phoneticKey("Shrestha")).toBe(phoneticKey("Sresta"));
    expect(phoneticKey("Poudel")).toBe(phoneticKey("Paudel"));
    expect(phoneticKey("Geeta")).toBe(phoneticKey("Gita"));
    expect(phoneticKey("Vishnu")).toBe(phoneticKey("Bishnu"));
    expect(phoneticKey("Kaphle")).toBe(phoneticKey("Kafle"));
  });
  it("keeps different names apart", () => {
    expect(phoneticKey("Gurung")).not.toBe(phoneticKey("Tamang"));
    expect(phoneticKey("Rai")).not.toBe(phoneticKey("Rana"));
  });
});

describe("scoreName", () => {
  it("scores an exact name 1 and a misspelling above the threshold", () => {
    expect(score("aarati shrestha", "Aarati Shrestha")).toBeCloseTo(1, 5);
    expect(score("arati shresta", "Aarati Shrestha")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(score("shrestha arati", "Aarati Shrestha")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
  });
  it("does not match a different person who only shares one word", () => {
    expect(score("sunita gurung", "Sunita Rai")).toBeLessThan(MATCH_THRESHOLD);
    expect(score("anil gurung", "Sunita Gurung")).toBeLessThan(MATCH_THRESHOLD);
  });
  it("ranks the closer name first and prefers the name without extra words", () => {
    expect(score("ramesh paudel", "Ramesh Poudel")).toBeGreaterThan(score("ramesh paudel", "Ramesh Bahadur Poudel"));
    expect(score("ramesh paudel", "Ramesh Poudel")).toBeGreaterThan(score("ramesh paudel", "Ramesh Pandey"));
  });
  it("accepts the start of a word and a single typed word", () => {
    expect(score("shres", "Aarati Shrestha")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(score("shrestha", "Aarati Shrestha")).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
  });
  it("scores empty input 0", () => {
    expect(score("", "Aarati Shrestha")).toBe(0);
  });
});

describe("candidateTerms", () => {
  it("adds first and last three letters of each word when wide", () => {
    expect(candidateTerms("arati shresta", true)).toEqual(expect.arrayContaining(["arati shresta", "arati", "shresta", "ara", "ati", "shr", "sta"]));
    expect(candidateTerms("arati shresta", false)).toEqual(["arati shresta", "arati", "shresta"]);
  });
});

describe("Devanagari", () => {
  const pairs: [string, string][] = [
    ["आरती श्रेष्ठ", "Aarati Shrestha"],
    ["धन बहादुर गुरुङ", "Dhan Bahadur Gurung"],
    ["तेन्जिङ तामाङ", "Tenzing Tamang"],
    ["सञ्जय थापा", "Sanjaya Thapa"],
    ["रमेश पौडेल", "Ramesh Poudel"],
    ["सुनिता पोखरेल", "Sunita Pokharel"],
    ["कृष्ण अधिकारी", "Krishna Adhikari"],
    ["हरि काफ्ले", "Hari Kafle"],
    ["पेम्बा शेर्पा", "Pemba Sherpa"],
    ["मीना ढकाल", "Mina Dhakal"],
  ];
  it("transliterates so that each name matches its Latin spelling above the threshold", () => {
    for (const [dev, latin] of pairs) {
      const t = normalizeName(transliterateDevanagari(dev));
      expect(score(t, latin), `${dev} -> ${t}`).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    }
  });
  it("does not match a different Devanagari name", () => {
    const t = normalizeName(transliterateDevanagari("रमेश पौडेल"));
    expect(score(t, "Sunita Pokharel")).toBeLessThan(MATCH_THRESHOLD);
  });
});
