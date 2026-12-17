import { and, desc, eq, gte, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { getDb } from "@/db";
import {
  persons,
  notes,
  abuseReports,
  contactMessages,
  situationUpdates,
  type Person,
  type Note,
  type SituationUpdate,
} from "@/db/schema";
import { normalizeName, nameKeys } from "./text";
import { scoreName, candidateTerms, MATCH_THRESHOLD } from "./fuzzy";
import { screenText, scrubContacts } from "./safety";
import { RECORD_TTL_DAYS } from "./env";
import type { PersonInput, NoteInput } from "./validation";
import { sourceById } from "@/config/official-sources";
import type { NormalizedRecord } from "./feeds/types";

export interface SubmitContext {
  ipHash: string | null;
  source?: string;
}

/** A person record with all private fields removed - safe to send to a browser. */
export interface PublicPerson {
  id: string;
  recordType: Person["recordType"];
  fullName: string;
  alsoKnownAs: string | null;
  ageYears: number | null;
  ageIsApprox: boolean;
  sex: Person["sex"];
  nationality: string | null;
  homeLocation: string | null;
  lastSeenLocation: string | null;
  lastSeenAt: string | null;
  description: string | null;
  photoUrl: string | null;
  status: Person["status"];
  authorName: string | null;
  authorRelation: string | null;
  authorIsVerified: boolean;
  /** Display name of the official source this record was imported from, if any. */
  importedFrom: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

export interface PublicNote {
  id: string;
  noteType: Note["noteType"];
  text: string;
  statusReported: Note["statusReported"];
  lastKnownLocation: string | null;
  authorName: string | null;
  authorRelation: string | null;
  authorIsVerified: boolean;
  createdAt: string;
}

export function toPublicPerson(p: Person): PublicPerson {
  return {
    id: p.id,
    recordType: p.recordType,
    fullName: p.fullName,
    alsoKnownAs: p.alsoKnownAs,
    ageYears: p.ageYears,
    ageIsApprox: p.ageIsApprox,
    sex: p.sex,
    nationality: p.nationality,
    homeLocation: p.homeLocation,
    lastSeenLocation: p.lastSeenLocation,
    lastSeenAt: p.lastSeenAt ? p.lastSeenAt.toISOString() : null,
    description: p.description,
    photoUrl: p.photoUrl,
    status: p.status,
    authorName: p.authorName,
    authorRelation: p.authorRelation,
    authorIsVerified: p.authorIsVerified,
    importedFrom: importedFromLabel(p.source),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    expiresAt: p.expiresAt.toISOString(),
  };
}

/** "import:np-nrcs" -> "Nepal Red Cross Society — Restoring Family Links". */
export function importedFromLabel(source: string): string | null {
  if (!source.startsWith("import:")) return null;
  const id = source.slice("import:".length);
  return sourceById(id)?.name ?? id;
}

export function toPublicNote(n: Note): PublicNote {
  return {
    id: n.id,
    noteType: n.noteType,
    text: n.text,
    statusReported: n.statusReported,
    lastKnownLocation: n.lastKnownLocation,
    authorName: n.authorName,
    authorRelation: n.authorRelation,
    authorIsVerified: n.authorIsVerified,
    createdAt: n.createdAt.toISOString(),
  };
}

function ttlDate(): Date {
  return new Date(Date.now() + RECORD_TTL_DAYS * 24 * 60 * 60 * 1000);
}

// --- Writes -----------------------------------------------------------------

export async function createPerson(
  input: PersonInput,
  ctx: SubmitContext,
): Promise<{ id: string; editToken: string; held: boolean }> {
  const db = await getDb();
  const screen = screenText(input.description, input.authorName, input.fullName);
  const editToken = randomUUID();

  const [row] = await db
    .insert(persons)
    .values({
      recordType: input.recordType,
      fullName: input.fullName,
      ...nameKeys(input.fullName, input.alsoKnownAs),
      alsoKnownAs: input.alsoKnownAs,
      ageYears: input.ageYears,
      ageIsApprox: input.ageIsApprox,
      sex: input.sex,
      nationality: input.nationality,
      homeLocation: input.homeLocation,
      lastSeenLocation: input.lastSeenLocation,
      lastSeenAt: input.lastSeenAt,
      description: input.description,
      status: input.recordType === "seeking" ? "missing" : input.status,
      authorName: input.authorName,
      authorRelation: input.authorRelation,
      authorEmail: input.authorEmail,
      authorPhone: input.authorPhone,
      editToken,
      source: ctx.source ?? "web",
      submitterIpHash: ctx.ipHash,
      moderationState: screen.hold ? "pending" : "published",
      expiresAt: ttlDate(),
    })
    .returning({ id: persons.id });

  return { id: row!.id, editToken, held: screen.hold };
}

export async function attachPhoto(personId: string, url: string): Promise<void> {
  const db = await getDb();
  await db
    .update(persons)
    .set({ photoUrl: url, updatedAt: new Date() })
    .where(eq(persons.id, personId));
}

export async function addNote(
  input: NoteInput,
  ctx: SubmitContext,
): Promise<{ id: string; held: boolean }> {
  const db = await getDb();
  const screen = screenText(input.text, input.authorName);

  const [row] = await db
    .insert(notes)
    .values({
      personId: input.personId,
      noteType: input.noteType,
      text: input.text,
      statusReported: input.statusReported,
      lastKnownLocation: input.lastKnownLocation,
      authorName: input.authorName,
      authorRelation: input.authorRelation,
      authorEmail: input.authorEmail,
      authorPhone: input.authorPhone,
      source: ctx.source ?? "web",
      submitterIpHash: ctx.ipHash,
      moderationState: screen.hold ? "pending" : "published",
    })
    .returning({ id: notes.id });

  // A published status update moves the person's headline status with it.
  if (!screen.hold && input.statusReported) {
    await db
      .update(persons)
      .set({ status: input.statusReported, updatedAt: new Date() })
      .where(eq(persons.id, input.personId));
  }

  return { id: row!.id, held: screen.hold };
}

export async function fileReport(args: {
  personId?: string;
  noteId?: string;
  reason: (typeof abuseReports.$inferInsert)["reason"];
  detail?: string;
  ipHash: string | null;
}): Promise<void> {
  const db = await getDb();
  await db.insert(abuseReports).values({
    personId: args.personId,
    noteId: args.noteId,
    reason: args.reason,
    detail: args.detail,
    reporterIpHash: args.ipHash,
  });

  if (args.personId) {
    const [p] = await db
      .update(persons)
      .set({ reportCount: sql`${persons.reportCount} + 1` })
      .where(eq(persons.id, args.personId))
      .returning({ count: persons.reportCount });
    // Auto-hide once several independent reports pile up; a moderator reviews.
    if ((p?.count ?? 0) >= 3) {
      await db
        .update(persons)
        .set({ moderationState: "pending" })
        .where(
          and(eq(persons.id, args.personId), eq(persons.moderationState, "published")),
        );
    }
  }
}

export async function sendContactMessage(args: {
  personId: string;
  fromName: string;
  fromContact: string;
  message: string;
  ipHash: string | null;
}): Promise<void> {
  const db = await getDb();
  await db.insert(contactMessages).values({
    personId: args.personId,
    fromName: args.fromName,
    fromContact: args.fromContact,
    message: args.message,
    senderIpHash: args.ipHash,
  });
}

// --- Reads ----------------------------------------------------------------

export interface SearchParams {
  q?: string;
  status?: Person["status"];
  recordType?: Person["recordType"];
  nationality?: string;
  limit?: number;
}

/**
 * Best of: the query against the name as typed, and the Latin form of the query
 * against the stored Latin form of the name (so Devanagari and Latin match each other).
 * Rows written before name_latin existed have it empty; derive it on the fly.
 */
function matchScore(norm: string, queryLatin: string, p: { nameNormalized: string; nameLatin: string }): number {
  const candLatin = p.nameLatin || nameKeys(p.nameNormalized).nameLatin;
  return Math.max(scoreName(norm, p.nameNormalized), scoreName(queryLatin, candLatin));
}

/**
 * Escape the characters LIKE treats as wildcards, so a search for "50%" or "a_b" means
 * those characters and cannot be used to match every row.
 */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, "\\$&");
}

export async function searchPersons(params: SearchParams): Promise<PublicPerson[]> {
  const db = await getDb();
  const limit = Math.min(params.limit ?? 60, 100);
  const filters: SQL[] = [eq(persons.moderationState, "published")];

  if (params.status) filters.push(eq(persons.status, params.status));
  if (params.recordType) filters.push(eq(persons.recordType, params.recordType));
  if (params.nationality)
    filters.push(ilike(persons.nationality, `%${escapeLike(params.nationality)}%`));

  const q = params.q?.trim();
  const norm = q ? normalizeName(q) : "";

  // No name query: newest first, filtered.
  if (!norm) {
    const rows = await db
      .select()
      .from(persons)
      .where(and(...filters))
      .orderBy(desc(persons.updatedAt), desc(persons.createdAt))
      .limit(limit);
    return rows.map(toPublicPerson);
  }

  // Name query: pull a candidate set with ILIKE, then rank in JS. The terms are the
  // words plus their first/last 3 letters (so misspelt words still match). Rows are
  // ordered by how many terms they match, then by recency, so that at tens of thousands
  // of records the right person is not cut off by the row cap.
  // Candidates are found in name_latin, the Latin-letter form stored with every record
  // (transliterated for Devanagari names), using the Latin form of the query. So
  // "आरती श्रेष्ठ" finds "Aarati Shrestha" and the reverse, at any database size.
  // name_latin is lower-case, so a plain substring test (strpos) is enough.
  const queryLatin = nameKeys(norm).nameLatin;
  const terms = candidateTerms(queryLatin, true);
  const has = (t: string) => sql`strpos(${persons.nameLatin}, ${t}) > 0`;
  const nameFilter = or(
    ...terms.map((t) => has(t)),
    ilike(persons.fullName, `%${escapeLike(q ?? "")}%`),
    // Rows from before the column existed (until `npm run db:migrate` fills it in).
    eq(persons.nameLatin, ""),
  )!;
  const termsMatched = sql<number>`(${sql.join(
    terms.map((t) => sql`(CASE WHEN strpos(${persons.nameLatin}, ${t}) > 0 THEN 1 ELSE 0 END)`),
    sql` + `,
  )})`;

  let candidates = await db
    .select()
    .from(persons)
    .where(and(...filters, nameFilter))
    .orderBy(desc(termsMatched), desc(persons.createdAt))
    .limit(1000);

  // Fallback for heavy typos that share no 3-gram token: rank recent records.
  if (candidates.length === 0) {
    candidates = await db
      .select()
      .from(persons)
      .where(and(...filters))
      .orderBy(desc(persons.createdAt))
      .limit(500);
  }

  const ranked = candidates
    .map((p) => ({ p, score: matchScore(norm, queryLatin, p) }))
    .filter((r) => r.score >= MATCH_THRESHOLD)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.p.createdAt.getTime() - a.p.createdAt.getTime(),
    )
    .slice(0, limit);

  return ranked.map((r) => toPublicPerson(r.p));
}

export async function recentPersons(limit = 12): Promise<PublicPerson[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(persons)
    .where(eq(persons.moderationState, "published"))
    .orderBy(desc(persons.createdAt))
    .limit(limit);
  return rows.map(toPublicPerson);
}

export async function getPersonPublic(
  id: string,
): Promise<{ person: PublicPerson; notes: PublicNote[] } | null> {
  const db = await getDb();
  const [p] = await db.select().from(persons).where(eq(persons.id, id)).limit(1);
  if (!p || p.moderationState === "hidden") return null;

  const ns = await db
    .select()
    .from(notes)
    .where(and(eq(notes.personId, id), eq(notes.moderationState, "published")))
    .orderBy(desc(notes.createdAt));

  return { person: toPublicPerson(p), notes: ns.map(toPublicNote) };
}

export interface Stats {
  seeking: number;
  reunited: number;
  totalRecords: number;
  updatedToday: number;
}

export async function stats(): Promise<Stats> {
  const db = await getDb();
  // Pass an ISO string, not a raw Date: the postgres.js driver rejects a Date
  // interpolated straight into an sql`` template ("Received an instance of Date").
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [row] = await db
    .select({
      seeking: sql<number>`count(*) filter (where ${persons.status} = 'missing')::int`,
      reunited: sql<number>`count(*) filter (where ${persons.status} in ('safe','seen_alive'))::int`,
      totalRecords: sql<number>`count(*)::int`,
      updatedToday: sql<number>`count(*) filter (where ${persons.updatedAt} >= ${since}::timestamptz)::int`,
    })
    .from(persons)
    .where(eq(persons.moderationState, "published"));

  return {
    seeking: row?.seeking ?? 0,
    reunited: row?.reunited ?? 0,
    totalRecords: row?.totalRecords ?? 0,
    updatedToday: row?.updatedToday ?? 0,
  };
}

// --- Moderation ---------------------------------------------------------------

export async function moderationQueue() {
  const db = await getDb();
  const pendingPersons = await db
    .select()
    .from(persons)
    .where(eq(persons.moderationState, "pending"))
    .orderBy(desc(persons.createdAt))
    .limit(100);

  const pendingNotes = await db
    .select()
    .from(notes)
    .where(eq(notes.moderationState, "pending"))
    .orderBy(desc(notes.createdAt))
    .limit(100);

  const openReports = await db
    .select()
    .from(abuseReports)
    .where(eq(abuseReports.resolved, false))
    .orderBy(desc(abuseReports.createdAt))
    .limit(100);

  return { pendingPersons, pendingNotes, openReports };
}

export async function setPersonModeration(
  id: string,
  state: Person["moderationState"],
) {
  const db = await getDb();
  await db
    .update(persons)
    .set({ moderationState: state, updatedAt: new Date() })
    .where(eq(persons.id, id));
}

export async function setNoteModeration(
  id: string,
  state: Note["moderationState"],
) {
  const db = await getDb();
  await db.update(notes).set({ moderationState: state }).where(eq(notes.id, id));
}

export async function resolveReport(id: string) {
  const db = await getDb();
  await db
    .update(abuseReports)
    .set({ resolved: true })
    .where(eq(abuseReports.id, id));
}

// --- PFIF export ------------------------------------------------------------

export async function allPublicForExport(since?: Date) {
  const db = await getDb();
  // Only Khoj's own records go out in the PFIF feed — never records pulled in
  // from another registry, so data can't loop between boards.
  const conds: SQL[] = [
    eq(persons.moderationState, "published"),
    sql`${persons.source} not like 'import:%'`,
  ];
  if (since) conds.push(gte(persons.updatedAt, since));
  const ps = await db
    .select()
    .from(persons)
    .where(and(...conds))
    .orderBy(desc(persons.createdAt))
    .limit(5000);

  const ids = ps.map((p) => p.id);
  const ns = ids.length
    ? await db
        .select()
        .from(notes)
        .where(
          and(
            eq(notes.moderationState, "published"),
            inArray(notes.personId, ids),
          ),
        )
    : [];

  return { persons: ps, notes: ns };
}

// --- Feed ingestion (official / partner sources) --------------------------

/**
 * Upsert a normalised record from an external feed. Keyed on
 * `import:<sourceId>:<externalId>` so re-running a feed updates in place.
 * These records are marked as a verified source and skip the moderation hold.
 */
export type ImportOutcome = "imported" | "updated" | "unchanged";

/** Does the stored row already hold exactly these values? Dates compare by instant. */
function sameContent(row: Person, values: Record<string, unknown>): boolean {
  return Object.entries(values).every(([key, value]) => {
    const stored = (row as Record<string, unknown>)[key];
    if (stored instanceof Date || value instanceof Date) {
      return stored instanceof Date && value instanceof Date && stored.getTime() === value.getTime();
    }
    return stored === value;
  });
}

/**
 * Add or refresh one record from a feed. A record whose content has not changed since
 * the last pull is left exactly as it is, so its updated_at keeps meaning "something
 * about this person changed" and not "we looked at it again".
 */
export async function upsertImported(
  rec: NormalizedRecord,
  sourceId: string,
): Promise<ImportOutcome> {
  const db = await getDb();
  const key = `${sourceId}:${rec.externalId}`.slice(0, 300);
  const src = `import:${sourceId}`;

  // Strip phone / email / passport / ID / DOB from feed free text, then hold the
  // record for a moderator if anything contact-shaped still slipped through.
  const description = scrubContacts(rec.description) ?? null;
  const screen = screenText(description);

  const personValues = {
    recordType: rec.recordType,
    fullName: rec.fullName,
    ...nameKeys(rec.fullName, rec.alsoKnownAs),
    alsoKnownAs: rec.alsoKnownAs ?? null,
    ageYears: rec.ageYears ?? null,
    ageIsApprox: rec.ageIsApprox ?? false,
    sex: rec.sex ?? ("unknown" as const),
    nationality: rec.nationality ?? null,
    homeLocation: rec.homeLocation ?? null,
    lastSeenLocation: rec.lastSeenLocation ?? null,
    lastSeenAt: rec.lastSeenAt ?? null,
    description,
    photoUrl: rec.photoUrl ?? null,
    status:
      rec.status ?? (rec.recordType === "seeking" ? "missing" : "unknown"),
    authorName: rec.authorName ?? null,
    // A feed that flags its rows as unverified is NOT a verified source.
    authorIsVerified: rec.unverified !== true,
    source: src,
    moderationState: (screen.hold ? "pending" : "published") as
      | "pending"
      | "published",
    updatedAt: new Date(),
  };

  const [existing] = await db
    .select()
    .from(persons)
    .where(eq(persons.pfifRecordId, key))
    .limit(1);

  let personId: string;
  let outcome: ImportOutcome;
  if (existing) {
    personId = existing.id;
    // Refresh the data but leave moderationState alone — a moderator may have
    // published or hidden this record since the last pull.
    const { moderationState: _omit, ...updatable } = personValues;
    void _omit;
    const { updatedAt: _stamp, ...content } = updatable;
    void _stamp;
    if (existing.feedMissingSince === null && sameContent(existing, content)) {
      outcome = "unchanged";
    } else {
      // The record is back in the feed: clear any "missing from feed" flag, and
      // if reconciliation had auto-held it, un-hold it.
      const recovered = {
        ...updatable,
        feedMissingSince: null,
        ...(existing.feedMissingSince && existing.moderationState === "pending"
          ? { moderationState: "published" as const }
          : {}),
      };
      await db.update(persons).set(recovered).where(eq(persons.id, personId));
      outcome = "updated";
    }
  } else {
    const [row] = await db
      .insert(persons)
      .values({
        ...personValues,
        pfifRecordId: key,
        editToken: randomUUID(),
        expiresAt: ttlDate(),
      })
      .returning({ id: persons.id });
    personId = row!.id;
    outcome = "imported";
  }

  let notesChanged = false;
  for (const n of rec.notes ?? []) {
    const noteKey = `${sourceId}:${n.externalId}`.slice(0, 300);
    const noteValues = {
      personId,
      noteType: "general" as const,
      text: n.text,
      statusReported: n.status ?? null,
      lastKnownLocation: n.lastKnownLocation ?? null,
      authorName: n.authorName ?? null,
      authorIsVerified: true,
      source: src,
      moderationState: "published" as const,
      pfifNoteId: noteKey,
      createdAt: n.createdAt ?? undefined,
    };
    const [exN] = await db
      .select({
        id: notes.id,
        text: notes.text,
        statusReported: notes.statusReported,
        lastKnownLocation: notes.lastKnownLocation,
        authorName: notes.authorName,
      })
      .from(notes)
      .where(eq(notes.pfifNoteId, noteKey))
      .limit(1);
    if (!exN) {
      await db.insert(notes).values(noteValues);
      notesChanged = true;
    } else if (
      exN.text !== noteValues.text ||
      exN.statusReported !== noteValues.statusReported ||
      exN.lastKnownLocation !== noteValues.lastKnownLocation ||
      exN.authorName !== noteValues.authorName
    ) {
      await db.update(notes).set(noteValues).where(eq(notes.id, exN.id));
      notesChanged = true;
    }
  }

  // A new or edited sighting means something about this person changed.
  if (notesChanged && outcome === "unchanged") {
    await db.update(persons).set({ updatedAt: new Date() }).where(eq(persons.id, personId));
    outcome = "updated";
  }

  return outcome;
}

export interface ReconcileResult {
  /** rows that just dropped out of the feed — grace period started */
  gracePeriodStarted: number;
  /** rows missing long enough that they were held for a moderator */
  heldForReview: number;
  /** reconciliation skipped because the feed looked broken/truncated */
  skipped: boolean;
}

/** Hours a record can be absent from its feed before it's held for review. */
const FEED_MISSING_GRACE_HOURS = 24;

/**
 * After a feed pull, deal with records that are no longer in the source:
 *  - first miss  -> stamp feed_missing_since (still public, grace period)
 *  - missing > FEED_MISSING_GRACE_HOURS -> move to 'pending' (out of public
 *    view, into the moderation queue). A moderator's own hide/publish is left
 *    untouched; a record that reappears is auto-restored (see upsertImported).
 *
 * Skips entirely if the pull returned nothing, or far fewer rows than we hold
 * for this source (a truncated / failed feed must not sweep records away).
 */
export async function reconcileImported(
  sourceId: string,
  seenExternalIds: Set<string>,
  fetchedCount: number,
): Promise<ReconcileResult> {
  const db = await getDb();
  const src = `import:${sourceId}`;
  const prefix = `${sourceId}:`;

  const rows = await db
    .select({
      id: persons.id,
      pfifRecordId: persons.pfifRecordId,
      moderationState: persons.moderationState,
      feedMissingSince: persons.feedMissingSince,
    })
    .from(persons)
    .where(eq(persons.source, src));

  if (fetchedCount === 0 || fetchedCount < rows.length * 0.5) {
    return { gracePeriodStarted: 0, heldForReview: 0, skipped: true };
  }

  const now = new Date();
  const graceCutoff = new Date(
    now.getTime() - FEED_MISSING_GRACE_HOURS * 3_600_000,
  );
  let gracePeriodStarted = 0;
  let heldForReview = 0;

  for (const r of rows) {
    const externalId = r.pfifRecordId?.startsWith(prefix)
      ? r.pfifRecordId.slice(prefix.length)
      : null;
    if (externalId == null || seenExternalIds.has(externalId)) continue;

    if (!r.feedMissingSince) {
      await db
        .update(persons)
        .set({ feedMissingSince: now })
        .where(eq(persons.id, r.id));
      gracePeriodStarted++;
    } else if (
      r.feedMissingSince < graceCutoff &&
      r.moderationState === "published"
    ) {
      await db
        .update(persons)
        .set({ moderationState: "pending", updatedAt: now })
        .where(eq(persons.id, r.id));
      heldForReview++;
    }
  }

  return { gracePeriodStarted, heldForReview, skipped: false };
}

export async function recordCountSince(minutes: number): Promise<number> {
  const db = await getDb();
  const since = new Date(Date.now() - minutes * 60_000);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(persons)
    .where(gte(persons.createdAt, since));
  return row?.n ?? 0;
}

// --- Live-update version stamps -------------------------------------------
// Each is a short string that changes iff something a viewer would care about
// changed. Clients poll these and call router.refresh() when the value moves.

/** Version for a single record page (header + status + sightings timeline). */
export async function personVersion(id: string): Promise<string | null> {
  const db = await getDb();
  const [p] = await db
    .select({
      updatedAt: persons.updatedAt,
      moderationState: persons.moderationState,
    })
    .from(persons)
    .where(eq(persons.id, id))
    .limit(1);
  if (!p) return null;

  const [n] = await db
    .select({
      count: sql<number>`count(*)::int`,
      latest: sql<string | null>`max(${notes.createdAt})`,
    })
    .from(notes)
    .where(and(eq(notes.personId, id), eq(notes.moderationState, "published")));

  return [
    p.updatedAt.toISOString(),
    p.moderationState,
    n?.count ?? 0,
    n?.latest ?? "",
  ].join("|");
}

/** Version for the public feed: home "recently added", counters, search list. */
export async function feedVersion(): Promise<string> {
  const db = await getDb();
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      maxUpdated: sql<string | null>`max(${persons.updatedAt})`,
    })
    .from(persons)
    .where(eq(persons.moderationState, "published"));
  return [row?.count ?? 0, row?.maxUpdated ?? ""].join("|");
}

/** Version for the moderation queue (pending records/notes + open reports). */
export async function moderationVersion(): Promise<string> {
  const db = await getDb();
  const [p] = await db
    .select({ c: sql<number>`count(*)::int`, m: sql<string | null>`max(${persons.createdAt})` })
    .from(persons)
    .where(eq(persons.moderationState, "pending"));
  const [n] = await db
    .select({ c: sql<number>`count(*)::int`, m: sql<string | null>`max(${notes.createdAt})` })
    .from(notes)
    .where(eq(notes.moderationState, "pending"));
  const [r] = await db
    .select({ c: sql<number>`count(*)::int`, m: sql<string | null>`max(${abuseReports.createdAt})` })
    .from(abuseReports)
    .where(eq(abuseReports.resolved, false));
  const [u] = await db
    .select({
      c: sql<number>`count(*)::int`,
      m: sql<string | null>`max(${situationUpdates.publishedAt})`,
    })
    .from(situationUpdates);
  return [
    p?.c ?? 0,
    p?.m ?? "",
    n?.c ?? 0,
    n?.m ?? "",
    r?.c ?? 0,
    r?.m ?? "",
    u?.c ?? 0,
    u?.m ?? "",
  ].join("|");
}

// --- Situation updates (aggregated event news) --------------------------

export interface PublicUpdate {
  id: string;
  source: string;
  trust: SituationUpdate["trust"];
  title: string;
  summary: string | null;
  url: string;
  publishedAt: string;
  pinned: boolean;
}

function toPublicUpdate(u: SituationUpdate): PublicUpdate {
  return {
    id: u.id,
    source: u.source,
    trust: u.trust,
    title: u.title,
    summary: u.summary,
    url: u.url,
    publishedAt: u.publishedAt.toISOString(),
    pinned: u.pinned,
  };
}

export function hashUrl(url: string): string {
  return createHash("sha256")
    .update(url.trim().toLowerCase())
    .digest("hex")
    .slice(0, 40);
}

/** Insert a fetched update; ignore if we already have that URL. Returns true if new. */
export async function upsertUpdate(u: {
  feed: string;
  source: string;
  trust: SituationUpdate["trust"];
  title: string;
  summary?: string;
  url: string;
  publishedAt: Date;
}): Promise<boolean> {
  const db = await getDb();
  const rows = await db
    .insert(situationUpdates)
    .values({
      feed: u.feed,
      source: u.source,
      trust: u.trust,
      title: u.title.slice(0, 500),
      summary: u.summary?.slice(0, 1000) ?? null,
      url: u.url,
      urlHash: hashUrl(u.url),
      publishedAt: u.publishedAt,
    })
    .onConflictDoNothing({ target: situationUpdates.urlHash })
    .returning({ id: situationUpdates.id });
  return rows.length > 0;
}

export interface RecentUpdatesOpts {
  limit?: number;
  trust?: SituationUpdate["trust"];
  includeHidden?: boolean;
}

export async function recentUpdates(
  opts: RecentUpdatesOpts = {},
): Promise<PublicUpdate[]> {
  const db = await getDb();
  const filters: SQL[] = [];
  if (!opts.includeHidden) filters.push(eq(situationUpdates.hidden, false));
  if (opts.trust) filters.push(eq(situationUpdates.trust, opts.trust));

  const rows = await db
    .select()
    .from(situationUpdates)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(situationUpdates.pinned), desc(situationUpdates.publishedAt))
    .limit(Math.min(opts.limit ?? 60, 200));
  return rows.map(toPublicUpdate);
}

export async function updatesVersion(): Promise<string> {
  const db = await getDb();
  const [row] = await db
    .select({
      c: sql<number>`count(*)::int`,
      m: sql<string | null>`max(${situationUpdates.publishedAt})`,
      p: sql<number>`count(*) filter (where ${situationUpdates.pinned})::int`,
    })
    .from(situationUpdates)
    .where(eq(situationUpdates.hidden, false));
  return [row?.c ?? 0, row?.m ?? "", row?.p ?? 0].join("|");
}

/** Newest fetched_at across all updates — used to decide if a re-pull is due. */
export async function lastUpdateFetch(): Promise<Date | null> {
  const db = await getDb();
  const [row] = await db
    .select({ m: sql<string | null>`max(${situationUpdates.fetchedAt})` })
    .from(situationUpdates);
  return row?.m ? new Date(row.m) : null;
}

export async function setUpdateFlags(
  id: string,
  flags: { pinned?: boolean; hidden?: boolean },
): Promise<void> {
  const db = await getDb();
  await db.update(situationUpdates).set(flags).where(eq(situationUpdates.id, id));
}

export async function moderationUpdates(): Promise<SituationUpdate[]> {
  const db = await getDb();
  return db
    .select()
    .from(situationUpdates)
    .orderBy(desc(situationUpdates.publishedAt))
    .limit(40);
}
