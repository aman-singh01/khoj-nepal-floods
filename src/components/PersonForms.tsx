"use client";

import { useActionState, useState } from "react";
import {
  submitNote,
  submitContact,
  submitReport,
  removeOwnPerson,
} from "@/app/actions";
import type { ActionState } from "@/lib/forms";
import { Field, inputClass } from "./Field";
import { Callout } from "./Callout";
import { SubmitButton } from "./SubmitButton";
import { STATUSES, REPORT_REASONS } from "@/lib/validation";
import { useT } from "@/i18n/client";
import { translateServerMessage } from "@/i18n/translate";

const initial: ActionState = { ok: false };

function Honeypot() {
  const { t } = useT();
  return (
    <div aria-hidden className="hidden">
      <label>
        {t("honeypot")}
        <input name="company_website" tabIndex={-1} autoComplete="off" />
      </label>
    </div>
  );
}

function Result({ state }: { state: ActionState }) {
  const { t } = useT();
  if (!state.message) return null;
  return (
    <Callout tone={state.ok ? "success" : "danger"}>{translateServerMessage(t, state.message)}</Callout>
  );
}

/** Field errors from the server, shown in the visitor's language where we know the sentence. */
function useErrors(state: ActionState): Record<string, string> {
  const { t } = useT();
  return Object.fromEntries(
    Object.entries(state.errors ?? {}).map(([k, v]) => [k, translateServerMessage(t, v) ?? v]),
  );
}

export function AddNoteForm({ personId }: { personId: string }) {
  const [state, action] = useActionState(submitNote, initial);
  const { t } = useT();
  const err = useErrors(state);
  const v = state.values ?? {};

  if (state.ok) return <Result state={state} />;

  return (
    <form action={action} className="space-y-4">
      <Result state={state} />
      <input type="hidden" name="personId" value={personId} />

      <Field label={t("note.type")} name="noteType">
        <select name="noteType" defaultValue={v.noteType ?? "sighting"} className={inputClass}>
          <option value="sighting">{t("note.sighting")}</option>
          <option value="status_update">{t("note.statusUpdate")}</option>
          <option value="general">{t("note.general")}</option>
        </select>
      </Field>

      <Field
        label={t("note.whatKnow")}
        name="text"
        required
        error={err.text}
        hint={t("note.whatKnowHint")}
      >
        <textarea name="text" rows={3} required defaultValue={v.text} className={inputClass} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("note.statusNow")} name="statusReported">
          <select name="statusReported" defaultValue={v.statusReported ?? ""} className={inputClass}>
            <option value="">{t("note.dontChange")}</option>
            {STATUSES.filter((s) => s !== "missing").map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}` as never)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("note.location")} name="lastKnownLocation" error={err.lastKnownLocation}>
          <input name="lastKnownLocation" defaultValue={v.lastKnownLocation} className={inputClass} />
        </Field>
        <Field label={t("form.yourName")} name="authorName" required error={err.authorName}>
          <input name="authorName" required defaultValue={v.authorName} className={inputClass} />
        </Field>
        <Field label={t("note.role")} name="authorRelation">
          <input
            name="authorRelation"
            defaultValue={v.authorRelation}
            placeholder={t("note.roleExample")}
            className={inputClass}
          />
        </Field>
        <Field label={t("note.emailPrivate")} name="authorEmail" error={err.authorEmail}>
          <input name="authorEmail" type="email" defaultValue={v.authorEmail} className={inputClass} />
        </Field>
        <Field label={t("note.phonePrivate")} name="authorPhone">
          <input name="authorPhone" defaultValue={v.authorPhone} className={inputClass} />
        </Field>
      </div>

      <Honeypot />
      <SubmitButton pendingText={t("note.posting")}>{t("note.post")}</SubmitButton>
    </form>
  );
}

export function ContactForm({ personId }: { personId: string }) {
  const [state, action] = useActionState(submitContact, initial);
  const { t } = useT();
  const err = useErrors(state);
  const v = state.values ?? {};

  return (
    <form action={action} className="space-y-4">
      <Result state={state} />
      {!state.ok && (
        <>
          <input type="hidden" name="personId" value={personId} />
          <p className="text-sm text-muted">
            {t("contact.intro")}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("form.yourName")} name="fromName" required error={err.fromName}>
              <input name="fromName" required defaultValue={v.fromName} className={inputClass} />
            </Field>
            <Field
              label={t("contact.how")}
              name="fromContact"
              required
              error={err.fromContact}
              hint={t("contact.howHint")}
            >
              <input name="fromContact" required defaultValue={v.fromContact} className={inputClass} />
            </Field>
          </div>
          <Field label={t("contact.message")} name="message" required error={err.message}>
            <textarea name="message" rows={3} required defaultValue={v.message} className={inputClass} />
          </Field>
          <Honeypot />
          <SubmitButton pendingText={t("contact.sending")}>{t("contact.send")}</SubmitButton>
        </>
      )}
    </form>
  );
}

export function ReportRecordForm({ personId }: { personId: string }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(submitReport, initial);
  const { t } = useT();

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="text-sm text-muted underline hover:text-text"
      >
        {t("flag.open")}
      </button>
    );
  }

  return (
    <form action={action} className="space-y-3 rounded-lg border border-border p-4">
      <Result state={state} />
      {!state.ok && (
        <>
          <input type="hidden" name="personId" value={personId} />
          <Field label={t("flag.reason")} name="reason">
            <select name="reason" defaultValue="scam_or_fraud" className={inputClass}>
              {REPORT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`reason.${r}` as never)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("flag.detail")} name="detail">
            <textarea name="detail" rows={2} className={inputClass} />
          </Field>
          <div className="flex gap-2">
            <SubmitButton pendingText={t("contact.sending")}>{t("flag.send")}</SubmitButton>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md border border-border px-3 py-2 text-sm"
            >
              {t("flag.cancel")}
            </button>
          </div>
        </>
      )}
    </form>
  );
}

export function RemoveRecordForm({ personId }: { personId: string }) {
  const [state, action] = useActionState(removeOwnPerson, initial);
  const { t } = useT();
  return (
    <form action={action} className="space-y-2">
      <Result state={state} />
      {!state.ok && (
        <>
          <input type="hidden" name="personId" value={personId} />
          <SubmitButton
            pendingText={t("remove.removing")}
            className="rounded-md border border-rose-400 px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            {t("remove.button")}
          </SubmitButton>
        </>
      )}
    </form>
  );
}
