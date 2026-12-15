"use client";

import { useActionState, useState } from "react";
import { submitPerson } from "@/app/actions";
import type { ActionState } from "@/lib/forms";
import { Field, inputClass } from "./Field";
import { Callout } from "./Callout";
import { SubmitButton } from "./SubmitButton";
import { SEXES, STATUSES } from "@/lib/validation";
import { useT } from "@/i18n/client";
import { translateServerMessage } from "@/i18n/translate";

const initial: ActionState = { ok: false };

export function ReportForm({
  defaultType = "seeking",
  defaultName = "",
}: {
  defaultType?: "seeking" | "info";
  defaultName?: string;
}) {
  const [state, action] = useActionState(submitPerson, initial);
  const [type, setType] = useState<"seeking" | "info">(defaultType);
  const { t } = useT();
  const v = state.values ?? {};
  const err = Object.fromEntries(
    Object.entries(state.errors ?? {}).map(([k, v]) => [k, translateServerMessage(t, v) ?? v]),
  );

  return (
    <form action={action} className="space-y-5">
      {state.message && !state.ok && (
        <Callout tone="danger">{translateServerMessage(t, state.message)}</Callout>
      )}

      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t("form.thisRecordIs")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["seeking", t("form.seekingHead"), t("form.seekingSub")],
              ["info", t("form.infoHead"), t("form.infoSub")],
            ] as const
          ).map(([value, heading, sub]) => (
            <label
              key={value}
              className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${
                type === value
                  ? "border-accent bg-accent-weak shadow-sm"
                  : "border-border bg-surface hover:border-border-strong"
              }`}
            >
              <input
                type="radio"
                name="recordType"
                value={value}
                checked={type === value}
                onChange={() => setType(value)}
                className="mt-1 accent-[color:var(--accent)]"
              />
              <span>
                <strong className="block text-sm">{heading}</strong>
                <span className="mt-0.5 block text-sm text-muted">{sub}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("form.fullName")} name="fullName" required error={err.fullName}>
          <input
            id="fullName"
            name="fullName"
            defaultValue={v.fullName ?? defaultName}
            required
            className={inputClass}
          />
        </Field>
        <Field
          label={t("form.alsoKnownAs")}
          name="alsoKnownAs"
          error={err.alsoKnownAs}
        >
          <input id="alsoKnownAs" name="alsoKnownAs" defaultValue={v.alsoKnownAs} className={inputClass} />
        </Field>

        <Field label={t("form.age")} name="ageYears" error={err.ageYears}>
          <div className="flex items-center gap-3">
            <input
              id="ageYears"
              name="ageYears"
              type="number"
              min={0}
              max={130}
              defaultValue={v.ageYears}
              className={inputClass}
            />
            <label className="flex shrink-0 items-center gap-1 text-sm text-muted">
              <input type="checkbox" name="ageIsApprox" value="on" defaultChecked={v.ageIsApprox === "on"} /> {t("form.approx")}
            </label>
          </div>
        </Field>
        <Field label={t("form.sex")} name="sex" error={err.sex}>
          <select id="sex" name="sex" defaultValue={v.sex ?? "unknown"} className={inputClass}>
            {SEXES.map((s) => (
              <option key={s} value={s}>
                {t(`sexOpt.${s}` as never)}
              </option>
            ))}
          </select>
        </Field>

        <Field label={t("form.nationality")} name="nationality" error={err.nationality}>
          <input
            id="nationality"
            name="nationality"
            defaultValue={v.nationality}
            placeholder={t("form.nationalityExample")}
            className={inputClass}
          />
        </Field>
        <Field
          label={t("form.home")}
          name="homeLocation"
          error={err.homeLocation}
        >
          <input id="homeLocation" name="homeLocation" defaultValue={v.homeLocation} className={inputClass} />
        </Field>

        <Field
          label={t("form.lastSeenPlace")}
          name="lastSeenLocation"
          error={err.lastSeenLocation}
        >
          <input
            id="lastSeenLocation"
            name="lastSeenLocation"
            defaultValue={v.lastSeenLocation}
            placeholder={t("form.lastSeenPlaceExample")}
            className={inputClass}
          />
        </Field>
        <Field label={t("form.lastSeenDate")} name="lastSeenAt" error={err.lastSeenAt}>
          <input
            id="lastSeenAt"
            name="lastSeenAt"
            defaultValue={v.lastSeenAt}
            type="date"
            className={inputClass}
          />
        </Field>
      </div>

      {type === "info" && (
        <Field
          label={t("form.whatKnow")}
          name="status"
          error={err.status}
          hint={t("form.whatKnowHint")}
        >
          <select id="status" name="status" defaultValue={v.status ?? "seen_alive"} className={inputClass}>
            {STATUSES.filter((s) => s !== "missing").map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}` as never)}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field
        label={t("form.description")}
        name="description"
        error={err.description}
        hint={t("form.descriptionHint")}
      >
        <textarea
          id="description"
          name="description"
          rows={4}
          defaultValue={v.description}
          className={inputClass}
        />
      </Field>

      <Field
        label={t("form.photo")}
        name="photo"
        error={err.photo}
        hint={t("form.photoHint")}
      >
        <input
          id="photo"
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="block w-full text-sm text-muted file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-accent-weak file:px-3 file:py-2 file:text-sm file:font-medium file:text-accent-strong"
        />
      </Field>

      <fieldset className="grid gap-4 rounded-2xl border border-border bg-surface-2/60 p-5 shadow-sm sm:grid-cols-2">
        <legend className="rounded-md bg-surface px-2 py-0.5 text-sm font-medium">
          {t("form.yourDetails")}
        </legend>
        <p className="text-sm text-muted sm:col-span-2">
          {t("form.privateNote")}
        </p>
        <Field label={t("form.yourName")} name="authorName" required error={err.authorName}>
          <input
            id="authorName"
            name="authorName"
            defaultValue={v.authorName}
            required
            className={inputClass}
          />
        </Field>
        <Field
          label={t("form.relationship")}
          name="authorRelation"
          error={err.authorRelation}
        >
          <input
            id="authorRelation"
            name="authorRelation"
            defaultValue={v.authorRelation}
            placeholder={t("form.relationshipExample")}
            className={inputClass}
          />
        </Field>
        <Field label={t("form.yourEmail")} name="authorEmail" error={err.authorEmail}>
          <input
            id="authorEmail"
            name="authorEmail"
            defaultValue={v.authorEmail}
            type="email"
            className={inputClass}
          />
        </Field>
        <Field label={t("form.yourPhone")} name="authorPhone" error={err.authorPhone}>
          <input id="authorPhone" name="authorPhone" defaultValue={v.authorPhone} className={inputClass} />
        </Field>
      </fieldset>

      {/* Honeypot: hidden from humans, tempting to bots. */}
      <div aria-hidden className="hidden">
        <label>
          {t("honeypot")}
          <input name="company_website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <Field label="" name="consent" error={err.consent}>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="consent" value="on" defaultChecked={v.consent === "on"} className="mt-1" />
          <span>
            {t("form.consent")}
          </span>
        </label>
      </Field>

      <SubmitButton pendingText={t("form.submitting")}>{t("form.submit")}</SubmitButton>
    </form>
  );
}
