import { describe, it, expect } from "vitest";
import { analyticsUrl } from "./analytics-url";

describe("analyticsUrl", () => {
  it("keeps ordinary pages", () => {
    expect(analyticsUrl("https://khoj.example/about")).toBe(
      "https://khoj.example/about",
    );
    expect(analyticsUrl("https://khoj.example/")).toBe("https://khoj.example/");
  });

  it("removes search terms, filters and fragments", () => {
    expect(
      analyticsUrl(
        "https://khoj.example/persons?q=Ramesh+Gurung&type=seeking#top",
      ),
    ).toBe("https://khoj.example/persons");
  });

  it("does not reveal which record was opened", () => {
    expect(
      analyticsUrl(
        "https://khoj.example/persons/3f2a9c1e-77aa-4b0e-9d41-0a5e6c1d2b88?saved=1",
      ),
    ).toBe("https://khoj.example/persons/[id]");
    expect(analyticsUrl("https://khoj.example/persons/12345")).toBe(
      "https://khoj.example/persons/[id]",
    );
  });

  it("sends nothing for moderator pages", () => {
    expect(analyticsUrl("https://khoj.example/moderation")).toBeNull();
    expect(analyticsUrl("https://khoj.example/moderation/team")).toBeNull();
    expect(
      analyticsUrl("https://khoj.example/moderation/verify?token=abc"),
    ).toBeNull();
  });

  it("does not treat a lookalike path as a moderator page", () => {
    expect(analyticsUrl("https://khoj.example/moderation-policy")).toBe(
      "https://khoj.example/moderation-policy",
    );
  });

  it("sends nothing for an unparseable URL", () => {
    expect(analyticsUrl("not a url")).toBeNull();
  });
});
