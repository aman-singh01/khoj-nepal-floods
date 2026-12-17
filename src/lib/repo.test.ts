import { describe, it, expect } from "vitest";
import {
  createPerson,
  addNote,
  fileReport,
  searchPersons,
  getPersonPublic,
  stats,
  personVersion,
  feedVersion,
  moderationVersion,
  escapeLike,
} from "./repo";
import type { PersonInput } from "./validation";
import { getDb } from "@/db";
import { persons } from "@/db/schema";
import { eq } from "drizzle-orm";
import { nameKeys } from "./text";

function baseInput(over: Partial<PersonInput> = {}): PersonInput {
  return {
    recordType: "seeking",
    fullName: "Ramesh Gurung",
    alsoKnownAs: undefined,
    ageYears: 54,
    ageIsApprox: false,
    sex: "male",
    nationality: "Nepal",
    homeLocation: "Bahrabise",
    lastSeenLocation: "Bahrabise market",
    lastSeenAt: undefined,
    description: "Grey hair, walks with a limp.",
    status: "missing",
    authorName: "Sita Gurung",
    authorRelation: "wife",
    authorEmail: undefined,
    authorPhone: undefined,
    consent: true,
    ...over,
  } as PersonInput;
}

const ctx = { ipHash: "hash-a" };

describe("createPerson + search", () => {
  it("finds a record by a fuzzy misspelling of the name", async () => {
    await createPerson(baseInput({ fullName: "Aarati Shrestha" }), ctx);

    const hit = await searchPersons({ q: "arati shresta" });
    expect(hit.some((p) => p.fullName === "Aarati Shrestha")).toBe(true);
  });

  it("finds a Latin-script record from a Devanagari query, and the reverse", async () => {
    await createPerson(baseInput({ fullName: "Sunita Pokharel" }), ctx);
    await createPerson(baseInput({ fullName: "रमेश पौडेल" }), ctx);

    expect((await searchPersons({ q: "सुनिता पोखरेल" })).some((p) => p.fullName === "Sunita Pokharel")).toBe(true);
    expect((await searchPersons({ q: "ramesh paudel" })).some((p) => p.fullName === "रमेश पौडेल")).toBe(true);
  });

  it("finds a Devanagari-stored record from a Latin query even when 800 newer records exist", async () => {
    await createPerson(baseInput({ fullName: "गोपाल थापा" }), ctx);
    const db = await getDb();
    const exp = new Date(Date.now() + 864e6);
    const filler = Array.from({ length: 800 }, (_, i) => {
      const n = `Filler${i} Person${i}`;
      return { fullName: n, ...nameKeys(n), editToken: "x", expiresAt: exp, moderationState: "published" as const };
    });
    for (let i = 0; i < filler.length; i += 200) await db.insert(persons).values(filler.slice(i, i + 200));
    expect((await searchPersons({ q: "gopal thapa" })).some((p) => p.fullName === "गोपाल थापा")).toBe(true);
  });

  it("still finds records written before name_latin existed (empty column)", async () => {
    const { id } = await createPerson(baseInput({ fullName: "Old Record Karki" }), ctx);
    const db = await getDb();
    await db.update(persons).set({ nameLatin: "" }).where(eq(persons.id, id));
    expect((await searchPersons({ q: "old record karkee" })).some((p) => p.id === id)).toBe(true);
  });

  it("omits submitter contact details from public results", async () => {
    const { id } = await createPerson(
      baseInput({ fullName: "Private Contact", authorEmail: "me@example.com" }),
      ctx,
    );
    const res = await getPersonPublic(id);
    expect(res).not.toBeNull();
    expect(JSON.stringify(res)).not.toContain("me@example.com");
  });

  it("holds a record that demands money and keeps it out of search", async () => {
    const { id, held } = await createPerson(
      baseInput({
        fullName: "Scam Test",
        description: "Send $900 by MoneyGram to release him.",
      }),
      ctx,
    );
    expect(held).toBe(true);

    const results = await searchPersons({ q: "Scam Test" });
    expect(results.find((p) => p.id === id)).toBeUndefined();
  });
});

describe("addNote", () => {
  it("moves the person's status when a status update is posted", async () => {
    const { id } = await createPerson(
      baseInput({ fullName: "Statusy Person" }),
      ctx,
    );

    await addNote(
      {
        personId: id,
        noteType: "status_update",
        text: "She is safe at the Chautara camp.",
        statusReported: "safe",
        lastKnownLocation: "Chautara",
        authorName: "Volunteer",
        authorRelation: undefined,
        authorEmail: undefined,
        authorPhone: undefined,
      },
      ctx,
    );

    const res = await getPersonPublic(id);
    expect(res?.person.status).toBe("safe");
    expect(res?.notes).toHaveLength(1);
  });
});

describe("fileReport", () => {
  it("pushes a record into moderation after enough reports", async () => {
    const { id } = await createPerson(baseInput({ fullName: "Reported Person" }), ctx);

    for (const ipHash of ["r1", "r2", "r3"]) {
      await fileReport({ personId: id, reason: "scam_or_fraud", ipHash });
    }

    const res = await getPersonPublic(id);
    // still fetchable directly, but no longer 'published'
    expect(res?.person).toBeTruthy();
    const inSearch = await searchPersons({ q: "Reported Person" });
    expect(inSearch.find((p) => p.id === id)).toBeUndefined();
  });
});

describe("stats", () => {
  it("counts published seeking records", async () => {
    const before = await stats();
    await createPerson(baseInput({ fullName: "Counted Person" }), ctx);
    const after = await stats();
    expect(after.seeking).toBeGreaterThan(before.seeking);
  });
});

describe("live version stamps", () => {
  it("personVersion moves when a sighting is added", async () => {
    const { id } = await createPerson(baseInput({ fullName: "Versioned One" }), ctx);
    const v1 = await personVersion(id);
    expect(v1).not.toBeNull();

    await addNote(
      {
        personId: id,
        noteType: "sighting",
        text: "Saw them at the bridge",
        statusReported: undefined,
        lastKnownLocation: undefined,
        authorName: "Witness",
        authorRelation: undefined,
        authorEmail: undefined,
        authorPhone: undefined,
      },
      ctx,
    );
    const v2 = await personVersion(id);
    expect(v2).not.toBe(v1);
  });

  it("personVersion is null for an unknown id", async () => {
    expect(
      await personVersion("00000000-0000-0000-0000-000000000000"),
    ).toBeNull();
  });

  it("feedVersion moves when a new record is published", async () => {
    const v1 = await feedVersion();
    await createPerson(baseInput({ fullName: "Feed Mover" }), ctx);
    expect(await feedVersion()).not.toBe(v1);
  });

  it("moderationVersion moves when a record is held for review", async () => {
    const v1 = await moderationVersion();
    await createPerson(
      baseInput({
        fullName: "Queue Mover",
        description: "Please wire $200 to release him.",
      }),
      ctx,
    );
    expect(await moderationVersion()).not.toBe(v1);
  });
});

describe("search wildcards", () => {
  it("escapes LIKE wildcards", () => {
    expect(escapeLike("50%_off\\")).toBe("50\\%\\_off\\\\");
  });

  it("does not treat % or _ in the nationality filter as a wildcard", async () => {
    await createPerson(baseInput({ fullName: "Wildcard Probe Person", nationality: "Nepal" }), ctx);
    const names = async (nationality: string) =>
      (await searchPersons({ nationality })).map((p) => p.fullName);
    expect(await names("nep")).toContain("Wildcard Probe Person"); // a plain substring still works
    expect(await names("%")).not.toContain("Wildcard Probe Person");
    expect(await names("n_pal")).not.toContain("Wildcard Probe Person");
    expect(await names("ne%al")).not.toContain("Wildcard Probe Person");
  });
});
