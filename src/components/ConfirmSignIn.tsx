"use client";

import { useActionState } from "react";
import { confirmSignIn } from "@/app/moderation/actions";
import type { ActionState } from "@/lib/forms";
import { Callout } from "./Callout";
import { SubmitButton } from "./SubmitButton";

const initial: ActionState = { ok: false };

/**
 * The page a sign-in link opens. Signing in needs this click, so a mail scanner that
 * fetches the link in advance cannot use it up or sign anyone in.
 */
export function ConfirmSignIn({ token }: { token: string }) {
  const [state, action] = useActionState(confirmSignIn, initial);
  return (
    <form action={action} className="max-w-sm space-y-3">
      {state.message && (
        <div role="alert">
          <Callout tone="danger">{state.message}</Callout>
        </div>
      )}
      <input type="hidden" name="token" value={token} />
      <SubmitButton pendingText="Signing in…">Sign in to moderation</SubmitButton>
    </form>
  );
}
