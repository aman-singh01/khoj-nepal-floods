"use client";

import { useActionState } from "react";
import { inviteMember, setMemberActive, setMemberRole } from "@/app/moderation/actions";
import type { ActionState } from "@/lib/forms";
import { Callout } from "./Callout";
import { SubmitButton } from "./SubmitButton";
import { inputClass } from "./Field";

const initial: ActionState = { ok: false };

export function InviteForm() {
  const [state, action] = useActionState(inviteMember, initial);
  return (
    <form action={action} className="max-w-md space-y-3">
      {state.message && (
        <div role="status">
          <Callout tone={state.ok ? "success" : "danger"}>{state.message}</Callout>
        </div>
      )}
      <div>
        <label htmlFor="invite-email" className="block text-sm font-medium">
          Email address
        </label>
        <input
          id="invite-email"
          name="email"
          type="email"
          autoComplete="off"
          required
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="invite-role" className="block text-sm font-medium">
          Role
        </label>
        <select id="invite-role" name="role" defaultValue="moderator" className={inputClass}>
          <option value="moderator">Moderator: review the queue</option>
          <option value="admin">Administrator: also manage the team</option>
        </select>
      </div>
      <SubmitButton pendingText="Inviting…">Invite</SubmitButton>
    </form>
  );
}

/** One small button on a team member's row. Shows why it failed (for example, last admin). */
export function MemberButton({
  kind,
  id,
  value,
  children,
  danger,
}: {
  kind: "active" | "role";
  id: string;
  value: string;
  children: React.ReactNode;
  danger?: boolean;
}) {
  const [state, run] = useActionState(kind === "active" ? setMemberActive : setMemberRole, initial);
  return (
    <form action={run} className="inline-flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name={kind === "active" ? "active" : "role"} value={value} />
      <button
        className={`rounded border px-2 py-1 text-xs font-medium ${
          danger
            ? "border-rose-400 text-rose-600 dark:text-rose-400"
            : "border-emerald-400 text-emerald-700 dark:text-emerald-400"
        }`}
      >
        {children}
      </button>
      {state.message && !state.ok && (
        <span role="alert" className="text-xs text-rose-700 dark:text-rose-400">
          {state.message}
        </span>
      )}
    </form>
  );
}
