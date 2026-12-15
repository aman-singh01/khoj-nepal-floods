import { describe, it, expect } from "vitest";
import { parsePfif } from "./pfif";
import { parseCsv, csvToRecords } from "./csv";
import { ingestPayload } from "./index";
import { toPfifDocument } from "@/lib/pfif";
import {
  searchPersons,
  getPersonPublic,
  allPublicForExport,
  upsertImported,
} from "@/lib/repo";
import { getDb } from "@/db";
import { persons as personsTable, notes as notesTable } from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  OFFICIAL_SOURCES,
  sourcesForCountry,
  toCountryCode,
  enabledFeeds,
} from "@/config/official-sources";
import type { Person } from "@/db/schema";

function person(over: Partial<Person> = {}): Person {
  const now = new Date("2026-08-20T10:00:00Z");
  return {
    id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    recordType: "seeking",
    fullName: "Sita Gurung",
    nameNormalized: "sita gurung",
    nameLatin: "sita gurung",
    alsoKnownAs: null,
    ageYears: 40,
    ageIsApprox: false,
    sex: "female",
    nationality: "Nepal",
    homeLocation: "Bahrabise",
    lastSeenLocation: "Bahrabise market",
    lastSeenAt: null,
    description: "Grey shawl",
    photoUrl: null,
    status: "missing",
    authorName: "Ram",
    authorRelation: "son",
    authorEmail: null,
    authorPhone: null,
    authorIsVerified: false,
    editToken: "t",
    source: "web",
    pfifRecordId: null,
    linkedPersonId: null,
    feedMissingSince: null,
    moderationState: "published",
    reportCount: 0,
    submitterIpHash: null,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date("2027-01-01T00:00:00Z"),
    ...over,
  };
}

describe("PFIF round-trip", () => {
  it("parses back what toPfifDocument emits", () => {
    const xml = toPfifDocument([person()], []);
    const recs = parsePfif(xml);
    expect(recs).toHaveLength(1);
    expect(recs[0].fullName).toBe("Sita Gurung");
    expect(recs[0].nationality).toBe("Nepal");
    expect(recs[0].ageYears).toBe(40);
    expect(recs[0].recordType).toBe("seeking");
    expect(recs[0].status).toBe("missing");
  });

  it("maps believed_dead to deceased/info", () => {
    const xml = toPfifDocument(
      [person({ recordType: "info", status: "deceased" })],
      [],
    );
    const recs = parsePfif(xml);
    expect(recs[0].status).toBe("deceased");
    expect(recs[0].recordType).toBe("info");
  });
});

describe("CSV", () => {
  it("handles quoted fields with commas and newlines", () => {
    const rows = parseCsv('a,b\n"x, y","line1\nline2"\n');
    expect(rows).toEqual([
      ["a", "b"],
      ["x, y", "line1\nline2"],
    ]);
  });

  it("maps rows to records via a column mapping", () => {
    const csv = "name,age,camp,id\nAsha Rai,12,Chautara,R-1\n";
    const recs = csvToRecords(csv, {
      fullName: "name",
      ageYears: "age",
      lastSeenLocation: "camp",
      externalId: "id",
    });
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({
      fullName: "Asha Rai",
      ageYears: 12,
      lastSeenLocation: "Chautara",
      externalId: "R-1",
      recordType: "info",
      status: "safe",
    });
  });
});

describe("ingestPayload", () => {
  const xml = toPfifDocument(
    [
      person({
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        fullName: "Imported Person",
        nationality: "India",
      }),
    ],
    [],
  );

  it("imports a PFIF record and marks it verified + attributed to the source", async () => {
    const r1 = await ingestPayload("np-nrcs", xml, "pfif");
    expect(r1.imported).toBe(1);
    expect(r1.updated).toBe(0);

    const hits = await searchPersons({ q: "Imported Person" });
    const hit = hits.find((p) => p.fullName === "Imported Person");
    expect(hit).toBeTruthy();
    expect(hit!.authorIsVerified).toBe(true);
    expect(hit!.importedFrom).toMatch(/Red Cross/);

    const full = await getPersonPublic(hit!.id);
    expect(full?.person.nationality).toBe("India");
  });

  it("is idempotent - a second run changes nothing and says so", async () => {
    const r2 = await ingestPayload("np-nrcs", xml, "pfif");
    expect(r2.imported).toBe(0);
    expect(r2.updated).toBe(0);
    expect(r2.unchanged).toBe(1);

    const hits = await searchPersons({ q: "Imported Person" });
    expect(
      hits.filter((p) => p.fullName === "Imported Person"),
    ).toHaveLength(1);
  });
});

// A slice of flood.sodhera.com's /api/export format.
const SODHERA_CSV =
  '"Case number","Report type","Name","Gender","Approximate age","Broad place","Event date","Identifying details","Status","Unverified"\n' +
  '"RF-2026-000148","missing","Rajesh Syangtan","male","47","Rasuwa","2026-08-26T08:25:00+00:00","Tattoo on hand. Contact: 9863267631. Family contacts: 9848944392","active","true"\n' +
  '"RF-2026-000136","found","Rinjen Sherpa","unknown","35","","","Rescued and reported safe near Syafrubesi.","active","true"\n' +
  '"RF-2026-000099","missing","Removed Case","male","20","Rasuwa","","x","removed","true"\n';

const SODHERA_MAPPING = {
  externalId: "Case number",
  recordType: "Report type",
  fullName: "Name",
  sex: "Gender",
  ageYears: "Approximate age",
  lastSeenLocation: "Broad place",
  lastSeenAt: "Event date",
  description: "Identifying details",
  status: "Status",
  unverified: "Unverified",
};

describe("community-registry CSV (sodhera shape)", () => {
  it("maps report type to record type and drops removed rows", () => {
    const recs = csvToRecords(SODHERA_CSV, SODHERA_MAPPING);
    expect(recs).toHaveLength(2); // "removed" row skipped
    const missing = recs.find((r) => r.fullName === "Rajesh Syangtan")!;
    expect(missing.recordType).toBe("seeking");
    expect(missing.status).toBe("missing");
    expect(missing.unverified).toBe(true);
    const found = recs.find((r) => r.fullName === "Rinjen Sherpa")!;
    expect(found.recordType).toBe("info");
    expect(found.status).toBe("safe");
  });

  it("import marks records unverified and strips phone numbers", async () => {
    const recs = csvToRecords(SODHERA_CSV, SODHERA_MAPPING);
    for (const rec of recs) await upsertImported(rec, "sodhera-flood");

    const hits = await searchPersons({ q: "Rajesh Syangtan" });
    const hit = hits.find((p) => p.fullName === "Rajesh Syangtan")!;
    expect(hit.authorIsVerified).toBe(false);
    expect(hit.importedFrom).toMatch(/sodhera/i);

    const full = await getPersonPublic(hit.id);
    expect(full?.person.description ?? "").not.toMatch(/\d{6,}/);
    expect(full?.person.description ?? "").not.toMatch(/Contact:/i);
  });

  it("imported records are excluded from Khoj's own PFIF export", async () => {
    const { persons } = await allPublicForExport();
    expect(persons.some((p) => p.source.startsWith("import:"))).toBe(false);
    expect(persons.some((p) => p.fullName === "Rajesh Syangtan")).toBe(false);
  });
});

describe("reconciliation of records that leave the feed", () => {
  const SRC = "recon-test";
  const header =
    '"Case number","Report type","Name","Broad place","Unverified"\n';
  const rowA = '"RC-A","missing","Recon Alpha","Rasuwa","true"\n';
  const rowB = '"RC-B","missing","Recon Bravo","Nuwakot","true"\n';
  const rowC = '"RC-C","missing","Recon Charlie","Dhading","true"\n';
  const mapping = {
    externalId: "Case number",
    recordType: "Report type",
    fullName: "Name",
    lastSeenLocation: "Broad place",
    unverified: "Unverified",
  };
  const pull = (csv: string) => ingestPayload(SRC, csv, "csv", mapping);
  const find = async (name: string) =>
    (await searchPersons({ q: name })).find((p) => p.fullName === name);

  it("starts a grace period when a record drops out (still public)", async () => {
    await pull(header + rowA + rowB + rowC);
    const r = await pull(header + rowA + rowB); // Charlie gone
    expect(r.reconcileGrace).toBe(1);
    expect(r.reconcileHeld).toBe(0);
    expect(await find("Recon Charlie")).toBeTruthy(); // still visible
  });

  it("holds it for a moderator once it's been missing past the grace window", async () => {
    const db = await getDb();
    await db
      .update(personsTable)
      .set({ feedMissingSince: new Date(Date.now() - 30 * 3_600_000) })
      .where(eq(personsTable.pfifRecordId, `${SRC}:RC-C`));

    const r = await pull(header + rowA + rowB);
    expect(r.reconcileHeld).toBe(1);
    expect(await find("Recon Charlie")).toBeUndefined(); // dropped from public
  });

  it("auto-restores a record that comes back into the feed", async () => {
    const r = await pull(header + rowA + rowB + rowC);
    expect(r.updated).toBeGreaterThanOrEqual(1);
    const back = await find("Recon Charlie");
    expect(back).toBeTruthy();

    const db = await getDb();
    const [row] = await db
      .select({ fms: personsTable.feedMissingSince })
      .from(personsTable)
      .where(eq(personsTable.pfifRecordId, `${SRC}:RC-C`));
    expect(row.fms).toBeNull();
  });

  it("skips reconciliation when the feed looks truncated", async () => {
    const r = await pull(header + rowA); // 1 row vs 3 held -> < 50%
    expect(r.errors.join(" ")).toMatch(/truncated/);
    // Bravo not swept away
    const db = await getDb();
    const [b] = await db
      .select({ mod: personsTable.moderationState })
      .from(personsTable)
      .where(eq(personsTable.pfifRecordId, `${SRC}:RC-B`));
    expect(b.mod).toBe("published");
  });
});

describe("official-sources config", () => {
  it("every entry has the required fields", () => {
    for (const s of OFFICIAL_SOURCES) {
      expect(s.id, s.name).toBeTruthy();
      expect(s.name).toBeTruthy();
      expect(s.authority).toBeTruthy();
      expect(["np", "in", "us", "intl"]).toContain(s.country);
      expect(["portal", "helpline", "feed"]).toContain(s.kind);
      if (s.kind === "feed") expect(s.feedFormat).toBeTruthy();
    }
  });

  it("enables only the community-registry feed by default", () => {
    const on = enabledFeeds();
    expect(on.map((s) => s.id)).toEqual(["sodhera-flood"]);
  });

  it("matches nationality to the right country bucket", () => {
    expect(toCountryCode("Nepali")).toBe("np");
    expect(toCountryCode("India")).toBe("in");
    expect(toCountryCode("Bhutan")).toBeNull();

    const forIndia = sourcesForCountry("Indian");
    expect(forIndia.some((s) => s.country === "in")).toBe(true);
    expect(forIndia.some((s) => s.country === "intl")).toBe(true);
    expect(forIndia.some((s) => s.country === "np")).toBe(false);
    expect(forIndia.some((s) => s.kind === "feed")).toBe(false);
  });
});

describe("re-importing records that have not changed", () => {
  const SRC = "unchanged-test";
  const rec = () => ({
    externalId: "U-1",
    recordType: "seeking" as const,
    fullName: "Unchanged Person",
    ageYears: 30,
    lastSeenLocation: "Melamchi",
    description: "green jacket",
    lastSeenAt: new Date("2026-08-26T08:00:00Z"), // a fresh Date object each pull, like a parsed feed
    status: "missing" as const,
  });
  const wait = () => new Promise((r) => setTimeout(r, 15));
  async function row() {
    const db = await getDb();
    const [r] = await db
      .select()
      .from(personsTable)
      .where(eq(personsTable.pfifRecordId, `${SRC}:U-1`));
    return r!;
  }

  it("a second identical pull is 'unchanged' and leaves updated_at alone", async () => {
    expect(await upsertImported(rec(), SRC)).toBe("imported");
    const first = await row();
    await wait();
    expect(await upsertImported(rec(), SRC)).toBe("unchanged");
    expect((await row()).updatedAt.getTime()).toBe(first.updatedAt.getTime());
  });

  it("a changed field is an update and moves updated_at", async () => {
    const before = await row();
    await wait();
    expect(await upsertImported({ ...rec(), description: "green jacket, red scarf" }, SRC)).toBe("updated");
    const after = await row();
    expect(after.description).toBe("green jacket, red scarf");
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  it("a field cleared in the feed counts as a change too", async () => {
    const withDesc = { ...rec(), description: "green jacket, red scarf" };
    expect(await upsertImported(withDesc, SRC)).toBe("unchanged");
    const { lastSeenAt: _gone, ...without } = withDesc;
    void _gone;
    expect(await upsertImported(without, SRC)).toBe("updated");
    expect((await row()).lastSeenAt).toBeNull();
  });

  it("leaves a moderator's decision alone", async () => {
    const db = await getDb();
    await db.update(personsTable).set({ moderationState: "hidden" }).where(eq(personsTable.pfifRecordId, `${SRC}:U-1`));
    const { lastSeenAt: _gone, ...current } = { ...rec(), description: "green jacket, red scarf" };
    void _gone;
    expect(await upsertImported(current, SRC)).toBe("unchanged");
    expect((await row()).moderationState).toBe("hidden");
  });

  it("a record that came back after going missing counts as updated even if its content is the same", async () => {
    const db = await getDb();
    await db
      .update(personsTable)
      .set({ feedMissingSince: new Date(Date.now() - 3_600_000) })
      .where(eq(personsTable.pfifRecordId, `${SRC}:U-1`));
    const { lastSeenAt: _gone, ...current } = { ...rec(), description: "green jacket, red scarf" };
    void _gone;
    expect(await upsertImported(current, SRC)).toBe("updated");
    expect((await row()).feedMissingSince).toBeNull();
  });

  describe("sightings", () => {
    const withNote = (text: string, extra: Record<string, unknown> = {}) => ({
      ...rec(),
      externalId: "U-2",
      fullName: "Sighting Person",
      notes: [{ externalId: "N-1", text, ...extra }],
    });
    async function personRow() {
      const db = await getDb();
      const [r] = await db.select().from(personsTable).where(eq(personsTable.pfifRecordId, `${SRC}:U-2`));
      return r!;
    }

    it("the same sighting again changes nothing", async () => {
      expect(await upsertImported(withNote("seen at the camp"), SRC)).toBe("imported");
      const first = await personRow();
      await wait();
      expect(await upsertImported(withNote("seen at the camp"), SRC)).toBe("unchanged");
      expect((await personRow()).updatedAt.getTime()).toBe(first.updatedAt.getTime());
    });

    it("a new sighting on an unchanged record moves the record's updated_at", async () => {
      const first = await personRow();
      await wait();
      const both = withNote("seen at the camp");
      both.notes.push({ externalId: "N-2", text: "moved to the hospital" });
      expect(await upsertImported(both, SRC)).toBe("updated");
      expect((await personRow()).updatedAt.getTime()).toBeGreaterThan(first.updatedAt.getTime());
      const db = await getDb();
      const stored = await db.select().from(notesTable).where(eq(notesTable.personId, first.id));
      expect(stored.map((n) => n.text).sort()).toEqual(["moved to the hospital", "seen at the camp"]);
    });

    it("an edited sighting counts as an update", async () => {
      const first = await personRow();
      await wait();
      const edited = withNote("seen at the camp, injured");
      edited.notes.push({ externalId: "N-2", text: "moved to the hospital" });
      expect(await upsertImported(edited, SRC)).toBe("updated");
      expect((await personRow()).updatedAt.getTime()).toBeGreaterThan(first.updatedAt.getTime());
    });
  });
});
