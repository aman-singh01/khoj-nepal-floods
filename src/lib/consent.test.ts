import { describe, it, expect } from "vitest";
import { personInput } from "./validation";

describe("consent", () => {
  const base = { recordType: "seeking", fullName: "Test Person", authorName: "Someone" };
  it("says what is wrong when consent is missing", () => {
    const r = personInput.safeParse({ ...base });
    expect(r.success).toBe(false);
    if (!r.success) {
      const msg = r.error.issues.find((i) => i.path[0] === "consent")?.message;
      expect(msg).toBe("You must confirm consent before publishing.");
    }
  });
  it("accepts the checkbox value", () => {
    expect(personInput.safeParse({ ...base, consent: "on" }).success).toBe(true);
  });
});
