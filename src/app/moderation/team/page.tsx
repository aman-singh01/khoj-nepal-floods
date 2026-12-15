import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getModerator } from "@/lib/moderation-auth";
import { listModerators, recentActions } from "@/lib/moderators";
import { InviteForm, MemberButton } from "@/components/TeamActions";
import { Callout } from "@/components/Callout";
import { relativeTime } from "@/lib/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Moderation team", robots: { index: false } };

const ACTION_LABELS: Record<string, string> = {
  "auth.signin": "signed in",
  "auth.signin_token": "signed in with the shared token",
  "auth.signout": "signed out",
  "auth.token_failed": "failed a shared-token sign-in",
  person_publish: "published a record",
  person_hide: "hid a record",
  note_publish: "published an update",
  note_hide: "hid an update",
  report_resolve: "resolved a report",
  update_pin: "pinned a news item",
  update_unpin: "unpinned a news item",
  update_hide: "hid a news item",
  update_show: "showed a news item",
  "team.invite": "invited",
  "team.deactivate": "deactivated",
  "team.reactivate": "reactivated",
  "team.role": "changed the role of",
};

export default async function TeamPage() {
  const me = await getModerator();
  if (!me) redirect("/moderation");

  if (me.role !== "admin") {
    return (
      <div className="max-w-lg space-y-4">
        <h1 className="font-display text-2xl font-semibold">Moderation team</h1>
        <Callout tone="warn">
          Only administrators can manage the team.{" "}
          <Link href="/moderation" className="underline underline-offset-2">
            Back to the queue
          </Link>
          .
        </Callout>
      </div>
    );
  }

  const [members, actions] = await Promise.all([listModerators(), recentActions(50)]);

  return (
    <div className="space-y-10">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-display text-2xl font-semibold">Moderation team</h1>
        <Link href="/moderation" className="text-sm underline underline-offset-2">
          Back to the queue
        </Link>
      </div>

      <section className="space-y-3" aria-labelledby="team-heading">
        <h2 id="team-heading" className="font-semibold">
          People ({members.length})
        </h2>
        {members.length === 0 ? (
          <p className="text-sm text-muted">
            Nobody has an account yet. The shared token is in use. Invite yourself
            below, then sign in with your email.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">Email</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Role</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Last sign-in</th>
                  <th scope="col" className="py-2 font-medium">Change</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const you = m.id === me.id;
                  return (
                    <tr key={m.id} className="border-b border-border align-top">
                      <td className="py-2 pr-4">
                        {m.email}
                        {you && <span className="ml-2 text-xs text-muted">(you)</span>}
                      </td>
                      <td className="py-2 pr-4">{m.role}</td>
                      <td className="py-2 pr-4">{m.active ? "active" : "deactivated"}</td>
                      <td className="py-2 pr-4">
                        {m.lastLoginAt ? relativeTime(m.lastLoginAt.toISOString()) : "never"}
                      </td>
                      <td className="py-2">
                        {you ? (
                          <span className="text-xs text-muted">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <MemberButton
                              kind="role"
                              id={m.id}
                              value={m.role === "admin" ? "moderator" : "admin"}
                            >
                              {m.role === "admin" ? "Make moderator" : "Make administrator"}
                            </MemberButton>
                            <MemberButton
                              kind="active"
                              id={m.id}
                              value={m.active ? "0" : "1"}
                              danger={m.active}
                            >
                              {m.active ? "Deactivate" : "Reactivate"}
                            </MemberButton>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="invite-heading">
        <h2 id="invite-heading" className="font-semibold">
          Invite someone
        </h2>
        <p className="text-sm text-muted">
          They sign in at <code>/moderation</code> with this address; we email them a
          one-time link. Nothing is sent when you invite.
        </p>
        <InviteForm />
      </section>

      <section className="space-y-3" aria-labelledby="activity-heading">
        <h2 id="activity-heading" className="font-semibold">
          Recent activity
        </h2>
        {actions.length === 0 ? (
          <p className="text-sm text-muted">Nothing yet.</p>
        ) : (
          <ol className="space-y-1 text-sm">
            {actions.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-x-2">
                <span className="text-muted">{relativeTime(a.createdAt.toISOString())}</span>
                <span>
                  <strong>{a.actorLabel}</strong> {ACTION_LABELS[a.action] ?? a.action}
                  {a.summary ? `: ${a.summary}` : ""}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
