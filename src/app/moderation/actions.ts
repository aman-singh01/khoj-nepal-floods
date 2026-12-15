"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { after } from "next/server";

import { requestIpHash, type ActionState } from "@/lib/forms";
import { SITE_URL } from "@/lib/env";
import { mailConfigured, sendMail } from "@/lib/mail";
import {
  SESSION_COOKIE,
  getModerator,
  sessionCookieOptions,
  tokenValid,
} from "@/lib/moderation-auth";
import * as team from "@/lib/moderators";
import * as repo from "@/lib/repo";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Signing in -------------------------------------------------------------

const LINK_SENT =
  "If that address belongs to a moderator, a sign-in link is on its way. It works once and for 15 minutes.";

/** Step 1: ask for a link. The answer is the same whether or not the address is known. */
export async function requestSignIn(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (!mailConfigured()) {
    return {
      ok: false,
      message: "Email sign-in is not set up on this site yet. Ask the site operator.",
    };
  }
  const raw = String(formData.get("email") ?? "");
  const email = team.normalizeEmail(raw);
  if (!email) {
    return {
      ok: false,
      message: "Enter a valid email address.",
      errors: { email: "Enter a valid email address." },
      values: { email: raw },
    };
  }

  const link = await team.createLoginLink(email, await requestIpHash());
  if (link) {
    // The link points at SITE_URL, never at the request's Host header, so a forged Host
    // cannot turn a real moderator's email into a link to somewhere else.
    const url = `${SITE_URL}/moderation/verify?token=${encodeURIComponent(link.token)}`;
    // Sent after the response, so answering takes the same time for known and unknown addresses.
    after(async () => {
      const sent = await sendMail({
        to: link.email,
        subject: "Your Khoj moderator sign-in link",
        text:
          `Open this link to sign in to Khoj moderation:\n\n${url}\n\n` +
          `It works once and expires in ${team.LOGIN_LINK_MINUTES} minutes. ` +
          `If you did not ask for it, ignore this email; nothing happens until the link is opened and confirmed.`,
      });
      if (!sent.sent) console.error("[mail] sign-in link not sent:", sent.reason);
    });
  }
  return { ok: true, message: LINK_SENT, values: { email } };
}

/** Step 2: the person confirms on the page the link opens. Opening the link alone does nothing. */
export async function confirmSignIn(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await team.consumeLoginLink(String(formData.get("token") ?? ""));
  if (!actor) {
    return { ok: false, message: "This link has expired or was already used. Ask for a new one." };
  }
  const session = await team.createSession(actor.id);
  (await cookies()).set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expires));
  await team.recordAction(actor, "auth.signin");
  redirect("/moderation");
}

/** Break-glass: the shared token, only while no administrator has signed in yet. */
export async function tokenSignIn(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (!(await team.tokenLoginAllowed())) {
    return { ok: false, message: "Shared-token sign-in is turned off. Sign in with your email." };
  }
  const ip = `ip:${(await requestIpHash())?.slice(0, 12) ?? "unknown"}`;
  if (await team.tokenAttemptsBlocked(ip)) {
    return { ok: false, message: "Too many attempts. Wait a few minutes and try again." };
  }
  if (!tokenValid(String(formData.get("token") ?? ""))) {
    await team.recordAction({ id: null, label: ip }, "auth.token_failed");
    return { ok: false, message: "Incorrect moderator token." };
  }
  const session = await team.createSession(null);
  (await cookies()).set(SESSION_COOKIE, session.token, sessionCookieOptions(session.expires));
  await team.recordAction({ id: null, label: team.SHARED_TOKEN_LABEL }, "auth.signin_token");
  redirect("/moderation");
}

export async function moderatorLogout(): Promise<void> {
  const jar = await cookies();
  const value = jar.get(SESSION_COOKIE)?.value;
  if (value) {
    const actor = await team.getActorForSession(value);
    if (actor) await team.recordAction(actor, "auth.signout");
    await team.destroySession(value);
  }
  jar.delete(SESSION_COOKIE);
  redirect("/");
}

// --- Queue actions ----------------------------------------------------------

type Target = "person" | "note" | "report" | "update";

const OPS: Record<string, { type: Target; run: (id: string) => Promise<void> }> = {
  person_publish: { type: "person", run: (id) => repo.setPersonModeration(id, "published") },
  person_hide: { type: "person", run: (id) => repo.setPersonModeration(id, "hidden") },
  note_publish: { type: "note", run: (id) => repo.setNoteModeration(id, "published") },
  note_hide: { type: "note", run: (id) => repo.setNoteModeration(id, "hidden") },
  report_resolve: { type: "report", run: (id) => repo.resolveReport(id) },
  update_pin: { type: "update", run: (id) => repo.setUpdateFlags(id, { pinned: true, hidden: false }) },
  update_unpin: { type: "update", run: (id) => repo.setUpdateFlags(id, { pinned: false }) },
  update_hide: { type: "update", run: (id) => repo.setUpdateFlags(id, { hidden: true, pinned: false }) },
  update_show: { type: "update", run: (id) => repo.setUpdateFlags(id, { hidden: false }) },
};

export async function moderate(formData: FormData): Promise<void> {
  const actor = await getModerator();
  if (!actor) return;

  const op = String(formData.get("op") ?? "");
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id) || !Object.hasOwn(OPS, op)) return;
  const spec = OPS[op];

  const label = await team.describeTarget(spec.type, id);
  await spec.run(id);
  await team.recordAction(actor, op, { type: spec.type, id }, label ?? undefined);

  revalidatePath("/moderation");
  revalidatePath("/moderation/team");
  revalidatePath("/updates");
  revalidatePath("/");
}

// --- Team (administrators only) ---------------------------------------------

async function requireAdmin() {
  const actor = await getModerator();
  return actor && actor.role === "admin" ? actor : null;
}

export async function inviteMember(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireAdmin();
  if (!actor) return { ok: false, message: "Only administrators can invite people." };
  const role = formData.get("role") === "admin" ? "admin" : "moderator";
  const res = await team.inviteModerator(actor, { email: String(formData.get("email") ?? ""), role });
  revalidatePath("/moderation/team");
  return { ok: res.ok, message: res.message };
}

export async function setMemberActive(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!actor || !UUID.test(id)) return { ok: false, message: "Only administrators can do that." };
  const res = await team.setModeratorActive(actor, id, formData.get("active") === "1");
  revalidatePath("/moderation/team");
  return res;
}

export async function setMemberRole(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!actor || !UUID.test(id)) return { ok: false, message: "Only administrators can do that." };
  const res = await team.setModeratorRole(actor, id, formData.get("role") === "admin" ? "admin" : "moderator");
  revalidatePath("/moderation/team");
  return res;
}
