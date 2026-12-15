import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import {
  moderators,
  moderatorLoginTokens,
  moderatorSessions,
  moderationActions,
} from "@/db/schema";
import * as m from "./moderators";
import { createPerson } from "./repo";
import type { PersonInput } from "./validation";

async function clean() {
  const db = await getDb();
  await db.delete(moderationActions);
  await db.delete(moderatorSessions);
  await db.delete(moderatorLoginTokens);
  await db.delete(moderators);
}

async function count(table: PgTable) {
  const db = await getDb();
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
  return row?.n ?? 0;
}

/** An admin account that already exists, as if invited. */
async function makeAdmin(email: string): Promise<m.Actor> {
  const db = await getDb();
  const [row] = await db.insert(moderators).values({ email, role: "admin" }).returning();
  return { id: row!.id, email, role: "admin", label: email };
}

async function invite(by: m.Actor, email: string, role: m.Role = "moderator") {
  const res = await m.inviteModerator(by, { email, role });
  expect(res.ok).toBe(true);
}

/** Request a link for an address and use it up, returning who signed in. */
async function signIn(email: string): Promise<m.Actor> {
  const link = await m.createLoginLink(email, null);
  expect(link).not.toBeNull();
  const actor = await m.consumeLoginLink(link!.token);
  expect(actor).not.toBeNull();
  return actor!;
}

beforeEach(clean);
afterEach(() => vi.unstubAllEnvs());

describe("email handling", () => {
  it("trims and lower-cases, and refuses things that are not addresses", () => {
    expect(m.normalizeEmail("  Ada@Example.ORG ")).toBe("ada@example.org");
    for (const bad of ["", "   ", "plain", "a@b", "a b@c.de", "@x.io", null, undefined]) {
      expect(m.normalizeEmail(bad as string | null | undefined)).toBeNull();
    }
    expect(m.normalizeEmail("a".repeat(250) + "@x.io")).toBeNull(); // over 254 characters
  });

  it("reads ADMIN_EMAILS as a list and ignores entries that are not addresses", () => {
    vi.stubEnv("ADMIN_EMAILS", " Boss@Example.org , nonsense,, second@example.org ");
    expect(m.adminEmails()).toEqual(["boss@example.org", "second@example.org"]);
    vi.stubEnv("ADMIN_EMAILS", "");
    expect(m.adminEmails()).toEqual([]);
  });
});

describe("sign-in links", () => {
  it("makes no link, and stores nothing, for an address that is not a moderator", async () => {
    expect(await m.createLoginLink("stranger@example.org", "ip1")).toBeNull();
    expect(await m.createLoginLink("not an email", "ip1")).toBeNull();
    expect(await count(moderatorLoginTokens)).toBe(0);
    expect(await count(moderators)).toBe(0);
  });

  it("stores only a hash of the link token, never the token", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    const link = await m.createLoginLink("MOD@example.org", "ip1");
    expect(link).not.toBeNull();
    expect(link!.token.length).toBeGreaterThanOrEqual(43); // 256 bits, base64url

    const db = await getDb();
    const [row] = await db.select().from(moderatorLoginTokens);
    expect(row!.tokenHash).toBe(m.hashToken(link!.token));
    expect(JSON.stringify(row)).not.toContain(link!.token);
    expect(row!.requestedIpHash).toBe("ip1");
  });

  it("works once: looking does not use it up, using it does", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    const { token } = (await m.createLoginLink("mod@example.org", null))!;

    expect(await m.peekLoginLink(token)).toBe(true);
    expect(await m.peekLoginLink(token)).toBe(true); // a mail scanner opening it changes nothing
    const actor = await m.consumeLoginLink(token);
    expect(actor).toMatchObject({ email: "mod@example.org", role: "moderator" });
    expect(await m.consumeLoginLink(token)).toBeNull(); // replay
    expect(await m.peekLoginLink(token)).toBe(false);
  });

  it("cannot be used twice even by simultaneous requests", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    const { token } = (await m.createLoginLink("mod@example.org", null))!;
    const results = await Promise.all(Array.from({ length: 6 }, () => m.consumeLoginLink(token)));
    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it("stops working after it expires", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    const { token } = (await m.createLoginLink("mod@example.org", null))!;
    const db = await getDb();
    await db.update(moderatorLoginTokens).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await m.peekLoginLink(token)).toBe(false);
    expect(await m.consumeLoginLink(token)).toBeNull();
  });

  it("is refused for a link that was never issued", async () => {
    expect(await m.consumeLoginLink("made-up")).toBeNull();
    expect(await m.consumeLoginLink("")).toBeNull();
    expect(await m.peekLoginLink("")).toBe(false);
  });

  it("is not issued to a deactivated moderator, and a link issued earlier stops working", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    const { token } = (await m.createLoginLink("mod@example.org", null))!;
    const db = await getDb();
    const [mod] = await db.select().from(moderators).where(eq(moderators.email, "mod@example.org"));
    await m.setModeratorActive(admin, mod!.id, false);

    expect(await m.consumeLoginLink(token)).toBeNull();
    expect(await m.createLoginLink("mod@example.org", null)).toBeNull();
  });

  it("limits how many links one address and one requester can get in ten minutes", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    for (let i = 0; i < m.LINKS_PER_MODERATOR; i++) {
      expect(await m.createLoginLink("mod@example.org", null)).not.toBeNull();
    }
    expect(await m.createLoginLink("mod@example.org", null)).toBeNull(); // would mail-bomb the inbox

    // Many addresses from one requester.
    for (let i = 0; i < 4; i++) await invite(admin, `p${i}@example.org`);
    let issued = 0;
    for (let round = 0; round < m.LINKS_PER_MODERATOR; round++) {
      for (let i = 0; i < 4; i++) {
        if (await m.createLoginLink(`p${i}@example.org`, "same-ip")) issued++;
      }
    }
    expect(issued).toBe(m.LINKS_PER_IP);
  });
});

describe("bootstrap with ADMIN_EMAILS", () => {
  it("makes a listed address an administrator the first time it asks", async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@example.org");
    const link = await m.createLoginLink("Owner@Example.org", null);
    expect(link).not.toBeNull();
    const actor = await m.consumeLoginLink(link!.token);
    expect(actor).toMatchObject({ email: "owner@example.org", role: "admin" });
  });

  it("does not make an address that is not listed anything", async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@example.org");
    expect(await m.createLoginLink("other@example.org", null)).toBeNull();
    expect(await count(moderators)).toBe(0);
  });

  it("does not bring back an administrator who was deactivated", async () => {
    vi.stubEnv("ADMIN_EMAILS", "owner@example.org,second@example.org");
    const owner = await signIn("owner@example.org");
    await signIn("second@example.org");
    const db = await getDb();
    const [second] = await db.select().from(moderators).where(eq(moderators.email, "second@example.org"));
    expect((await m.setModeratorActive(owner, second!.id, false)).ok).toBe(true);
    expect(await m.createLoginLink("second@example.org", null)).toBeNull();
  });
});

describe("sessions", () => {
  it("identifies the moderator from the session token, and stores only its hash", async () => {
    const admin = await makeAdmin("admin@example.org");
    const { token, expires } = await m.createSession(admin.id);
    expect(expires.getTime()).toBeGreaterThan(Date.now() + 7 * 3_600_000);

    expect(await m.getActorForSession(token)).toMatchObject({ id: admin.id, role: "admin", email: "admin@example.org" });
    expect(await m.getActorForSession("wrong")).toBeNull();
    expect(await m.getActorForSession("")).toBeNull();

    const db = await getDb();
    const [row] = await db.select().from(moderatorSessions);
    expect(row!.tokenHash).toBe(m.hashToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("ends on sign-out and on expiry", async () => {
    const admin = await makeAdmin("admin@example.org");
    const a = await m.createSession(admin.id);
    await m.destroySession(a.token);
    expect(await m.getActorForSession(a.token)).toBeNull();

    const b = await m.createSession(admin.id);
    const db = await getDb();
    await db.update(moderatorSessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await m.getActorForSession(b.token)).toBeNull();
  });

  it("ends straight away when the account is deactivated", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    const mod = await signIn("mod@example.org");
    const { token } = await m.createSession(mod.id);
    expect(await m.getActorForSession(token)).not.toBeNull();

    expect((await m.setModeratorActive(admin, mod.id!, false)).ok).toBe(true);
    expect(await m.getActorForSession(token)).toBeNull();
    expect(await count(moderatorSessions)).toBe(0);
  });

  it("gives a shared-token session an actor that is labelled as such", async () => {
    const { token } = await m.createSession(null);
    expect(await m.getActorForSession(token)).toEqual({
      id: null,
      email: null,
      role: "admin",
      label: m.SHARED_TOKEN_LABEL,
    });
  });

  it("ends a shared-token session once an administrator has signed in with an account", async () => {
    const { token } = await m.createSession(null);
    expect(await m.getActorForSession(token)).not.toBeNull();
    await makeAdmin("admin@example.org");
    await signIn("admin@example.org"); // the shared token is now retired
    expect(await m.getActorForSession(token)).toBeNull();

    vi.stubEnv("ALLOW_TOKEN_LOGIN", "1"); // break-glass switched on deliberately: the session is honoured again
    expect(await m.getActorForSession(token)).not.toBeNull();
  });

  it("ends a shared-token session when the shared token is changed", async () => {
    vi.stubEnv("MODERATION_TOKEN", "token-a");
    const { token } = await m.createSession(null);
    expect(await m.getActorForSession(token)).not.toBeNull();

    vi.stubEnv("MODERATION_TOKEN", "token-b"); // rotated after a leak
    expect(await m.getActorForSession(token)).toBeNull();

    vi.stubEnv("MODERATION_TOKEN", "token-a"); // and it is bound to the value, not just "some token"
    expect(await m.getActorForSession(token)).not.toBeNull();
  });

  it("signs a shared-token session out", async () => {
    const { token } = await m.createSession(null);
    await m.destroySession(token);
    expect(await m.getActorForSession(token)).toBeNull();
    expect(await count(moderatorSessions)).toBe(0);
  });

  it("does not let an account session's token open a shared-token session or the reverse", async () => {
    const admin = await makeAdmin("admin@example.org");
    const acct = await m.createSession(admin.id);
    const shared = await m.createSession(null);
    expect((await m.getActorForSession(acct.token))?.id).toBe(admin.id);
    expect((await m.getActorForSession(shared.token))?.id).toBeNull();
    expect(await m.getActorForSession(`${acct.token}|shared|${acct.token}`)).toBeNull();
  });

  it("clears out expired sessions and old links when a new session opens", async () => {
    const admin = await makeAdmin("admin@example.org");
    await m.createSession(admin.id);
    await m.createLoginLink("admin@example.org", null);
    const db = await getDb();
    await db.update(moderatorSessions).set({ expiresAt: new Date(Date.now() - 1000) });
    await db.update(moderatorLoginTokens).set({ expiresAt: new Date(Date.now() - 2 * 86_400_000) });

    await m.createSession(admin.id);
    expect(await count(moderatorSessions)).toBe(1); // only the new one
    expect(await count(moderatorLoginTokens)).toBe(0);
  });
});

describe("the shared token", () => {
  it("is allowed until an administrator has signed in with an account", async () => {
    expect(await m.tokenLoginAllowed()).toBe(true); // nobody yet

    const admin = await makeAdmin("admin@example.org");
    expect(await m.tokenLoginAllowed()).toBe(true); // invited, but has never signed in
    await invite(admin, "mod@example.org");
    await signIn("mod@example.org");
    expect(await m.tokenLoginAllowed()).toBe(true); // a plain moderator does not count

    await signIn("admin@example.org");
    expect(await m.tokenLoginAllowed()).toBe(false); // an admin has: the shared token is retired
  });

  it("can be switched back on on purpose with ALLOW_TOKEN_LOGIN=1", async () => {
    await makeAdmin("admin@example.org");
    await signIn("admin@example.org");
    expect(await m.tokenLoginAllowed()).toBe(false);
    vi.stubEnv("ALLOW_TOKEN_LOGIN", "1");
    expect(await m.tokenLoginAllowed()).toBe(true);
    vi.stubEnv("ALLOW_TOKEN_LOGIN", "yes"); // only exactly 1 counts
    expect(await m.tokenLoginAllowed()).toBe(false);
  });

  it("blocks an address after too many wrong guesses, and only that address", async () => {
    for (let i = 0; i < m.TOKEN_FAILURES_PER_IP; i++) {
      expect(await m.tokenAttemptsBlocked("ip:aaa")).toBe(false);
      await m.recordAction({ id: null, label: "ip:aaa" }, "auth.token_failed");
    }
    expect(await m.tokenAttemptsBlocked("ip:aaa")).toBe(true);
    expect(await m.tokenAttemptsBlocked("ip:bbb")).toBe(false);
  });
});

describe("the team", () => {
  it("invites by address, once, with the chosen role", async () => {
    const admin = await makeAdmin("admin@example.org");
    expect((await m.inviteModerator(admin, { email: " New@Example.org ", role: "moderator" })).ok).toBe(true);
    expect((await m.inviteModerator(admin, { email: "new@example.org", role: "admin" })).ok).toBe(false); // already there
    expect((await m.inviteModerator(admin, { email: "nope", role: "moderator" })).ok).toBe(false);

    const list = await m.listModerators();
    expect(list.map((x) => [x.email, x.role])).toEqual([
      ["admin@example.org", "admin"],
      ["new@example.org", "moderator"],
    ]);
    expect(list[1]!.invitedBy).toBe(admin.id);
    expect(list[1]!.lastLoginAt).toBeNull();
  });

  it("never lets the last active administrator be deactivated or demoted", async () => {
    const a = await makeAdmin("a@example.org");
    const b = await makeAdmin("b@example.org");
    const db = await getDb();

    // Two admins: one may go.
    expect((await m.setModeratorActive(a, b.id!, false)).ok).toBe(true);
    // Now a is the only active admin. Someone else (a shared-token session) tries to remove them.
    const shared: m.Actor = { id: null, email: null, role: "admin", label: m.SHARED_TOKEN_LABEL };
    const deactivate = await m.setModeratorActive(shared, a.id!, false);
    expect(deactivate.ok).toBe(false);
    expect(deactivate.message).toMatch(/last active administrator/);
    const demote = await m.setModeratorRole(shared, a.id!, "moderator");
    expect(demote.ok).toBe(false);

    const [row] = await db.select().from(moderators).where(eq(moderators.id, a.id!));
    expect(row).toMatchObject({ active: true, role: "admin" });
  });

  it("does not let you deactivate yourself", async () => {
    const a = await makeAdmin("a@example.org");
    await makeAdmin("b@example.org");
    const res = await m.setModeratorActive(a, a.id!, false);
    expect(res.ok).toBe(false);
  });

  it("changes roles and reactivates", async () => {
    const a = await makeAdmin("a@example.org");
    await invite(a, "mod@example.org");
    const db = await getDb();
    const [mod] = await db.select().from(moderators).where(eq(moderators.email, "mod@example.org"));

    expect((await m.setModeratorRole(a, mod!.id, "admin")).ok).toBe(true);
    expect((await db.select().from(moderators).where(eq(moderators.id, mod!.id)))[0]!.role).toBe("admin");
    expect((await m.setModeratorActive(a, mod!.id, false)).ok).toBe(true);
    expect((await m.setModeratorActive(a, mod!.id, true)).ok).toBe(true);
    expect((await db.select().from(moderators).where(eq(moderators.id, mod!.id)))[0]!.active).toBe(true);
    expect((await m.setModeratorRole(a, "00000000-0000-0000-0000-000000000000", "admin")).ok).toBe(false);
  });
});

describe("audit log", () => {
  it("records who did what, newest first, and keeps the label if the account is removed", async () => {
    const admin = await makeAdmin("admin@example.org");
    await invite(admin, "mod@example.org");
    await new Promise((r) => setTimeout(r, 10)); // distinct timestamps, so "newest first" is unambiguous
    await m.recordAction(admin, "person_hide", { type: "person", id: "x" }, "Some Person");

    const log = await m.recentActions();
    expect(log.map((a) => a.action)).toEqual(["person_hide", "team.invite"]);
    expect(log[0]).toMatchObject({ actorLabel: "admin@example.org", actorId: admin.id, summary: "Some Person" });

    const db = await getDb();
    await db.delete(moderators).where(eq(moderators.id, admin.id!));
    const after = await m.recentActions();
    expect(after).toHaveLength(2);
    expect(after[0]).toMatchObject({ actorLabel: "admin@example.org", actorId: null });
  });

  it("describes what a record action touched", async () => {
    const person = await createPerson(
      {
        recordType: "seeking",
        fullName: "Test Person",
        ageIsApprox: false,
        sex: "unknown",
        status: "missing",
        authorName: "Relative",
        consent: true,
      } as PersonInput,
      { ipHash: "h" },
    );
    expect(await m.describeTarget("person", person.id)).toBe("Test Person");
    expect(await m.describeTarget("person", "00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(await m.describeTarget("note", person.id)).toBeNull();
  });
});
