"use client";

import { useActionState } from "react";
import { requestSignIn, tokenSignIn } from "@/app/moderation/actions";
import type { ActionState } from "@/lib/forms";
import { Callout } from "./Callout";
import { SubmitButton } from "./SubmitButton";
import { inputClass } from "./Field";

const initial: ActionState = { ok: false };

/**
 * Sign-in for moderators: an emailed one-time link. While no administrator has signed in
 * yet, the shared token is offered too (`tokenLogin`), tucked away as the break-glass way in.
 */
export function ModLogin({ tokenLogin }: { tokenLogin: boolean }) {
  const [mail, sendLink] = useActionState(requestSignIn, initial);
  const [tok, signInWithToken] = useActionState(tokenSignIn, initial);

  return (
    <div className="max-w-sm space-y-6">
      <form action={sendLink} className="space-y-3">
        {mail.message && (
          <div role="status">
            <Callout tone={mail.ok ? "success" : "danger"}>{mail.message}</Callout>
          </div>
        )}
        <label htmlFor="email" className="block text-sm font-medium">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={mail.values?.email}
          className={inputClass}
        />
        <SubmitButton pendingText="Sending…">Email me a sign-in link</SubmitButton>
      </form>

      {tokenLogin && (
        <details open={tok.message ? true : undefined} className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            No account yet? Use the shared token
          </summary>
          <form action={signInWithToken} className="mt-3 space-y-3">
            {tok.message && (
              <div role="alert">
                <Callout tone="danger">{tok.message}</Callout>
              </div>
            )}
            <label htmlFor="token" className="block text-sm font-medium">
              Shared moderator token
            </label>
            <input
              id="token"
              name="token"
              type="password"
              autoComplete="off"
              className={inputClass}
            />
            <SubmitButton pendingText="Checking…" className="btn-secondary">
              Sign in with the token
            </SubmitButton>
          </form>
        </details>
      )}
    </div>
  );
}
