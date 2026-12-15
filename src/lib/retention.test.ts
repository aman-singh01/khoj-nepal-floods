import { describe, it, expect } from "vitest";
import { createPerson, searchPersons } from "./repo";
import { purgeExpired } from "./retention";
import type { PersonInput } from "./validation";

const input = (name: string) => ({
  recordType: "seeking", fullName: name, nationality: "Nepal", status: "missing",
  authorName: "Someone", consent: true, ageIsApprox: false, sex: "unknown",
}) as unknown as PersonInput;

describe("purgeExpired", () => {
  it("deletes only records past their expiry", async () => {
    await createPerson(input("Retention Keeper"), { ipHash: "h" });
    const gone = await purgeExpired(new Date(Date.now() + 1000 * 24 * 3600 * 1000)); // far future: everything expired
    expect(gone.deleted).toBeGreaterThanOrEqual(1);
    expect(await searchPersons({ q: "retention keeper" })).toHaveLength(0);

    await createPerson(input("Still Valid"), { ipHash: "h" });
    expect((await purgeExpired()).deleted).toBe(0); // nothing is past expiry right now
    expect((await searchPersons({ q: "still valid" })).length).toBe(1);
  });
});
