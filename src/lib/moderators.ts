import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { moderationToken } from "./env";
import {
  moderators,
  moderatorLoginTokens,
  moderatorSessions,
  moderationActions,
  persons,
  situationUpdates,
  type Moderator,
  type ModerationAction,
} from "@/db/schema";

/**
 * Moderator accounts: invite-only people who sign in with an emailed one-time link.
 *
 * Everything here is plain database code (no cookies, no request context) so it can be
 * tested directly. src/lib/moderation-auth.ts and src/app/moderation/actions.ts add the
 * cookie and form handling on top.
 *
 * Link tokens and session tokens are 256 random bits. Only their SHA-256 hash is stored,
 * so a copy of the database cannot be used to sign in.
 */

export type Role = "admin" | "moderator";

/** Who is acting. `id` is null for a session opened with the shared token. */
export interface Actor {
  id: string | null;
  email: string | null;
  role: Role;
  /** What the audit log shows: the email, or "shared token". */
  label: string;
}

export const SHARED_TOKEN_LABEL = "shared token";

export const LOGIN_LINK_MINUTES = 15;
export const SESSION_HOURS = 8;
/** At most this many links per moderator, and per requesting address, in the window. */
export const LINKS_PER_MODERATOR = 3;
export const LINKS_PER_IP = 10;
export const LINK_WINDOW_MINUTES = 10;
/** Failed shared-token attempts allowed per address in the same window. */
export const TOKEN_FAILURES_PER_IP = 10;

export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const newToken = () => randomBytes(32).toString("base64url");

/**
 * A shared-token session is bound to the token's value when it was opened, so rotating or
 * unsetting MODERATION_TOKEN ends those sessions instead of leaving them valid for hours.
 */
const sharedSessionHash = (session: string, sharedToken: string) =>
  hashToken(`${session}|shared|${sharedToken}`);

/** The hashes a presented session token could be stored under. */
function sessionHashes(session: string): string[] {
  const shared = moderationToken();
  return shared ? [hashToken(session), sharedSessionHash(session, shared)] : [hashToken(session)];
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

// --- Email -------------------------------------------------------------------

/** Lower-cased, trimmed address, or null if it does not look like one. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? "").trim().toLowerCase();
  if (e.length < 3 || e.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** Addresses that become administrators on their first sign-in request (bootstrap). */
export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => normalizeEmail(e))
    .filter((e): e is string => e !== null);
}

function actorOf(m: Moderator): Actor {
  return { id: m.id, email: m.email, role: m.role, label: m.email };
}

const sharedTokenActor = (): Actor => ({
  id: null,
  email: null,
  role: "admin",
  label: SHARED_TOKEN_LABEL,
});

// --- Sign-in links -----------------------------------------------------------

/**
 * Make a one-time sign-in link for an address, or return null (and create nothing) when
 * the address is not an active moderator or a limit is hit. The caller answers the same
 * way either way, so the form cannot be used to find out who is a moderator.
 */
export async function createLoginLink(
  rawEmail: string,
  ipHash: string | null,
): Promise<{ token: string; email: string } | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const db = await getDb();

  let [m] = await db.select().from(moderators).where(eq(moderators.email, email)).limit(1);

  // Bootstrap: an address listed in ADMIN_EMAILS becomes an admin the first time it asks.
  if (!m && adminEmails().includes(email)) {
    await db
      .insert(moderators)
      .values({ email, role: "admin" })
      .onConflictDoNothing({ target: moderators.email });
    [m] = await db.select().from(moderators).where(eq(moderators.email, email)).limit(1);
  }
  if (!m || !m.active) return null;

  const since = minutesAgo(LINK_WINDOW_MINUTES);
  const [mine] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(moderatorLoginTokens)
    .where(and(eq(moderatorLoginTokens.moderatorId, m.id), gte(moderatorLoginTokens.createdAt, since)));
  if ((mine?.n ?? 0) >= LINKS_PER_MODERATOR) return null;

  if (ipHash) {
    const [fromIp] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(moderatorLoginTokens)
      .where(and(eq(moderatorLoginTokens.requestedIpHash, ipHash), gte(moderatorLoginTokens.createdAt, since)));
    if ((fromIp?.n ?? 0) >= LINKS_PER_IP) return null;
  }

  const token = newToken();
  await db.insert(moderatorLoginTokens).values({
    moderatorId: m.id,
    tokenHash: hashToken(token),
    requestedIpHash: ipHash,
    expiresAt: new Date(Date.now() + LOGIN_LINK_MINUTES * 60_000),
  });
  return { token, email };
}

/** Is this link still usable? Does not use it up (mail scanners open links first). */
export async function peekLoginLink(token: string): Promise<boolean> {
  if (!token) return false;
  const db = await getDb();
  const [row] = await db
    .select({ id: moderatorLoginTokens.id })
    .from(moderatorLoginTokens)
    .where(
      and(
        eq(moderatorLoginTokens.tokenHash, hashToken(token)),
        isNull(moderatorLoginTokens.usedAt),
        gt(moderatorLoginTokens.expiresAt, sql`now()`),
      ),
    )
    .limit(1);
  return !!row;
}

/**
 * Use a link up. The single UPDATE ... RETURNING is the whole check, so two requests with
 * the same link cannot both succeed.
 */
export async function consumeLoginLink(token: string): Promise<Actor | null> {
  if (!token) return null;
  const db = await getDb();
  const [used] = await db
    .update(moderatorLoginTokens)
    .set({ usedAt: sql`now()` })
    .where(
      and(
        eq(moderatorLoginTokens.tokenHash, hashToken(token)),
        isNull(moderatorLoginTokens.usedAt),
        gt(moderatorLoginTokens.expiresAt, sql`now()`),
      ),
    )
    .returning({ moderatorId: moderatorLoginTokens.moderatorId });
  if (!used) return null;

  const [m] = await db.select().from(moderators).where(eq(moderators.id, used.moderatorId)).limit(1);
  if (!m || !m.active) return null;
  await db.update(moderators).set({ lastLoginAt: sql`now()` }).where(eq(moderators.id, m.id));
  return actorOf(m);
}

// --- Sessions ----------------------------------------------------------------

/** Open a session. `moderatorId` null means the shared-token break-glass session. */
export async function createSession(
  moderatorId: string | null,
): Promise<{ token: string; expires: Date }> {
  const db = await getDb();
  // Housekeeping: drop what has expired, so these tables do not grow forever.
  await db.delete(moderatorSessions).where(lt(moderatorSessions.expiresAt, sql`now()`));
  await db
    .delete(moderatorLoginTokens)
    .where(lt(moderatorLoginTokens.expiresAt, sql`now() - interval '1 day'`));

  const token = newToken();
  const expires = new Date(Date.now() + SESSION_HOURS * 3_600_000);
  const tokenHash = moderatorId === null ? sharedSessionHash(token, moderationToken()) : hashToken(token);
  await db.insert(moderatorSessions).values({ moderatorId, tokenHash, expiresAt: expires });
  return { token, expires };
}

export async function getActorForSession(token: string): Promise<Actor | null> {
  if (!token) return null;
  const db = await getDb();
  const [row] = await db
    .select({ moderatorId: moderatorSessions.moderatorId, moderator: moderators })
    .from(moderatorSessions)
    .leftJoin(moderators, eq(moderatorSessions.moderatorId, moderators.id))
    .where(
      and(
        inArray(moderatorSessions.tokenHash, sessionHashes(token)),
        gt(moderatorSessions.expiresAt, sql`now()`),
      ),
    )
    .limit(1);
  if (!row) return null;
  if (row.moderatorId === null) {
    // A break-glass session lasts only while the shared token is still allowed to sign in:
    // once an administrator has an account, it ends (the token is retired).
    return (await tokenLoginAllowed()) ? sharedTokenActor() : null;
  }
  if (!row.moderator || !row.moderator.active) return null;
  return actorOf(row.moderator);
}

export async function destroySession(token: string): Promise<void> {
  if (!token) return;
  const db = await getDb();
  await db.delete(moderatorSessions).where(inArray(moderatorSessions.tokenHash, sessionHashes(token)));
}

// --- The shared token (break-glass) ---------------------------------------------

/**
 * The shared MODERATION_TOKEN may open a moderator session only while it is needed: until
 * an administrator has signed in with their own account, or when ALLOW_TOKEN_LOGIN=1 is set
 * deliberately. After that the shared token is not offered at all.
 */
export async function tokenLoginAllowed(): Promise<boolean> {
  if (process.env.ALLOW_TOKEN_LOGIN === "1") return true;
  const db = await getDb();
  const [row] = await db
    .select({ id: moderators.id })
    .from(moderators)
    .where(and(eq(moderators.role, "admin"), eq(moderators.active, true), sql`${moderators.lastLoginAt} is not null`))
    .limit(1);
  return !row;
}

/** Too many wrong shared-token guesses from this address recently? */
export async function tokenAttemptsBlocked(ipLabel: string): Promise<boolean> {
  const db = await getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(moderationActions)
    .where(
      and(
        eq(moderationActions.action, "auth.token_failed"),
        eq(moderationActions.actorLabel, ipLabel),
        gte(moderationActions.createdAt, minutesAgo(LINK_WINDOW_MINUTES)),
      ),
    );
  return (row?.n ?? 0) >= TOKEN_FAILURES_PER_IP;
}

// --- Team --------------------------------------------------------------------

export interface TeamResult {
  ok: boolean;
  message: string;
}

export async function listModerators(): Promise<Moderator[]> {
  const db = await getDb();
  return db.select().from(moderators).orderBy(asc(moderators.createdAt));
}

async function otherActiveAdmins(exceptId: string): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(moderators)
    .where(and(eq(moderators.role, "admin"), eq(moderators.active, true), ne(moderators.id, exceptId)));
  return row?.n ?? 0;
}

export async function inviteModerator(
  by: Actor,
  input: { email: string; role: Role },
): Promise<TeamResult> {
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, message: "Enter a valid email address." };
  const db = await getDb();
  const [existing] = await db.select().from(moderators).where(eq(moderators.email, email)).limit(1);
  if (existing) return { ok: false, message: "That address is already on the team." };

  const [created] = await db
    .insert(moderators)
    .values({ email, role: input.role, invitedBy: by.id })
    .returning({ id: moderators.id });
  await recordAction(by, "team.invite", { type: "moderator", id: created?.id }, `${email} as ${input.role}`);
  return { ok: true, message: `${email} can now sign in with an emailed link.` };
}

export async function setModeratorActive(
  by: Actor,
  id: string,
  active: boolean,
): Promise<TeamResult> {
  const db = await getDb();
  const [m] = await db.select().from(moderators).where(eq(moderators.id, id)).limit(1);
  if (!m) return { ok: false, message: "That account no longer exists." };
  if (!active && m.id === by.id) {
    return { ok: false, message: "You cannot deactivate your own account. Ask another administrator." };
  }
  if (!active && m.role === "admin" && m.active && (await otherActiveAdmins(m.id)) === 0) {
    return { ok: false, message: "That is the last active administrator." };
  }
  await db.update(moderators).set({ active }).where(eq(moderators.id, id));
  // Turning an account off also ends its sessions straight away.
  if (!active) await db.delete(moderatorSessions).where(eq(moderatorSessions.moderatorId, id));
  await recordAction(by, active ? "team.reactivate" : "team.deactivate", { type: "moderator", id }, m.email);
  return { ok: true, message: `${m.email} ${active ? "reactivated" : "deactivated"}.` };
}

export async function setModeratorRole(by: Actor, id: string, role: Role): Promise<TeamResult> {
  const db = await getDb();
  const [m] = await db.select().from(moderators).where(eq(moderators.id, id)).limit(1);
  if (!m) return { ok: false, message: "That account no longer exists." };
  if (m.role === role) return { ok: true, message: `${m.email} is already ${role}.` };
  if (role !== "admin" && m.role === "admin" && m.active && (await otherActiveAdmins(m.id)) === 0) {
    return { ok: false, message: "That is the last active administrator." };
  }
  await db.update(moderators).set({ role }).where(eq(moderators.id, id));
  await recordAction(by, "team.role", { type: "moderator", id }, `${m.email} is now ${role}`);
  return { ok: true, message: `${m.email} is now ${role}.` };
}

// --- Audit log -----------------------------------------------------------------

export async function recordAction(
  actor: Pick<Actor, "id" | "label">,
  action: string,
  target?: { type: string; id?: string },
  summary?: string,
): Promise<void> {
  const db = await getDb();
  await db.insert(moderationActions).values({
    actorId: actor.id,
    actorLabel: actor.label,
    action,
    targetType: target?.type ?? null,
    targetId: target?.id ?? null,
    summary: summary ?? null,
  });
}

export async function recentActions(limit = 50): Promise<ModerationAction[]> {
  const db = await getDb();
  return db
    .select()
    .from(moderationActions)
    .orderBy(desc(moderationActions.createdAt))
    .limit(Math.min(limit, 200));
}

/** A short human label for what an action touched, for the audit log. */
export async function describeTarget(type: string, id: string): Promise<string | null> {
  const db = await getDb();
  if (type === "person") {
    const [r] = await db.select({ t: persons.fullName }).from(persons).where(eq(persons.id, id)).limit(1);
    return r?.t ?? null;
  }
  if (type === "update") {
    const [r] = await db
      .select({ t: situationUpdates.title })
      .from(situationUpdates)
      .where(eq(situationUpdates.id, id))
      .limit(1);
    return r?.t ?? null;
  }
  return null;
}
