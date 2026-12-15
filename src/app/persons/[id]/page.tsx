import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { getPersonPublic, personVersion } from "@/lib/repo";
import { StatusBadge } from "@/components/StatusBadge";
import { Callout } from "@/components/Callout";
import { LiveRefresh } from "@/components/LiveRefresh";
import {
  AddNoteForm,
  ContactForm,
  ReportRecordForm,
  RemoveRecordForm,
} from "@/components/PersonForms";
import { OfficialResources } from "@/components/OfficialResources";
import { avatarHue, formatAge, relativeTime } from "@/lib/ui";
import { getT } from "@/i18n/server";
import { SITE_URL } from "@/lib/env";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;
type SP = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { id } = await params;
  const data = await getPersonPublic(id).catch(() => null);
  const { t } = await getT();
  if (!data) return { title: t("rec.notFoundTitle") };
  return {
    title: `${data.person.fullName} — ${t(`status.${data.person.status}` as never)}`,
    description: data.person.description ?? undefined,
  };
}

export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SP;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { t, locale } = await getT();
  const [data, version] = await Promise.all([
    getPersonPublic(id).catch(() => null),
    personVersion(id).catch(() => null),
  ]);
  if (!data) notFound();

  const { person, notes } = data;
  const jar = await cookies();
  const isOwner = Boolean(jar.get(`khoj_edit_${id}`)?.value);
  const justCreated = sp.created === "1";
  const pending = sp.pending === "1";
  const photoErr = sp.photo === "err";

  const details: [string, string | null][] = [
    [t("rec.akaLabel"), person.alsoKnownAs],
    [t("rec.ageLabel"), formatAge(person, t)],
    [t("rec.sexLabel"), person.sex === "unknown" ? null : t(`sex.${person.sex}` as never)],
    [t("rec.nationalityLabel"), person.nationality],
    [t("rec.homeLabel"), person.homeLocation],
    [t("rec.lastSeenLabel"), person.lastSeenLocation],
    [
      t("rec.lastSeenOnLabel"),
      person.lastSeenAt ? new Date(person.lastSeenAt).toLocaleDateString(locale) : null,
    ],
  ];

  const shareUrl = `${SITE_URL}/persons/${person.id}`;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <p className="text-sm">
        <Link
          href="/persons"
          className="inline-flex items-center gap-1 text-muted transition hover:text-text"
        >
          <span aria-hidden>←</span> {t("rec.back")}
        </Link>
      </p>

      {justCreated && (
        <Callout tone={pending ? "warn" : "success"} title={t("rec.submitted")}>
          {pending ? (
            <p>{t("rec.pendingBody")}</p>
          ) : (
            <p>{t("rec.publicBody")}</p>
          )}
          {photoErr && <p className="mt-1">{t("rec.photoErr")}</p>}
          <p className="mt-2">
            {t("rec.saveLink")}
            <br />
            <code className="break-all text-xs">{shareUrl}</code>
          </p>
        </Callout>
      )}

      <header className="card overflow-hidden">
        <div className="flex flex-col gap-5 bg-gradient-to-br from-accent-weak/60 to-surface p-5 sm:flex-row sm:p-6">
          <div className="h-36 w-36 shrink-0 overflow-hidden rounded-2xl shadow-sm">
            {person.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={person.photoUrl}
                alt={t("rec.photoAlt", { name: person.fullName })}
                width={144}
                height={144}
                className="h-full w-full object-cover"
              />
            ) : (
              <span
                className="avatar flex h-full w-full items-center justify-center font-display text-5xl font-semibold"
                style={{ "--av-h": avatarHue(person.fullName) } as CSSProperties}
                aria-hidden
              >
                {person.fullName.slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <div className="flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-semibold">
                {person.fullName}
              </h1>
              <StatusBadge status={person.status} />
            </div>
            <p className="text-sm text-muted">
              {person.recordType === "seeking"
                ? t("rec.seekingLine")
                : t("rec.infoLine")}
              {person.authorIsVerified && ` ${t("rec.verifiedResponder")}`}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-sm">
              {details
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted">{k}</dt>
                    <dd className="font-medium">{v}</dd>
                  </div>
                ))}
            </dl>
          </div>
        </div>
        <p className="border-t border-border px-5 py-2.5 text-xs text-muted sm:px-6">
          {t("rec.addedUpdated", {
            added: relativeTime(person.createdAt, locale),
            updated: relativeTime(person.updatedAt, locale),
          })}
          {person.importedFrom
            ? ` · ${t("rec.importedFrom", { source: person.importedFrom })}`
            : person.authorName && ` · ${t("rec.byAuthor", { name: person.authorName })}`}
          {!person.importedFrom &&
            person.authorRelation &&
            ` (${person.authorRelation})`}
        </p>
      </header>

      {person.importedFrom && !person.authorIsVerified && (
        <Callout tone="warn" title={t("rec.unverifiedTitle")}>
          {t("rec.unverifiedBody", { source: person.importedFrom })}
        </Callout>
      )}

      {person.description && (
        <section>
          <h2 className="mb-2 font-display text-lg font-semibold">{t("rec.description")}</h2>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {person.description}
          </p>
        </section>
      )}

      <OfficialResources nationality={person.nationality} />

      <section>
        <div className="mb-4 flex items-baseline gap-3">
          <h2 className="font-display text-lg font-semibold">
            {t("rec.updatesTitle")}
          </h2>
          <LiveRefresh
            key={`/api/live/person/${person.id}`}
            src={`/api/live/person/${person.id}`}
            initialVersion={version}
          />
        </div>
        {notes.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted">
            {t("rec.noUpdates")}
          </p>
        ) : (
          <ol className="space-y-5 border-l-2 border-border pl-5">
            {notes.map((n) => (
              <li key={n.id} className="relative">
                <span className="absolute -left-[1.6rem] top-1 h-3 w-3 rounded-full border-2 border-surface bg-accent" />
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">
                    {n.noteType === "sighting"
                      ? t("rec.noteSighting")
                      : n.noteType === "status_update"
                        ? t("rec.noteStatus")
                        : t("rec.noteNote")}
                  </span>
                  {n.statusReported && <StatusBadge status={n.statusReported} />}
                  <span className="text-xs text-muted">
                    {relativeTime(n.createdAt, locale)}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">
                  {n.text}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {n.lastKnownLocation && `📍 ${n.lastKnownLocation} · `}
                  {n.authorName ?? t("rec.anonymous")}
                  {n.authorRelation && ` (${n.authorRelation})`}
                  {n.authorIsVerified && ` · ${t("rec.verified")}`}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card p-5">
        <h2 className="mb-4 font-display text-lg font-semibold">
          {t("rec.addUpdate")}
        </h2>
        <AddNoteForm personId={person.id} />
      </section>

      <section className="card p-5">
        <h2 className="mb-2 font-display text-lg font-semibold">
          {t("rec.contactTitle")}
        </h2>
        <ContactForm personId={person.id} />
      </section>

      {isOwner && (
        <section className="rounded-2xl border border-rose-300 bg-surface p-5 shadow-sm dark:border-rose-900/70">
          <h2 className="mb-2 font-display text-lg font-semibold">
            {t("rec.manageTitle")}
          </h2>
          <p className="mb-3 text-sm text-muted">
            {t("rec.manageBody")}
          </p>
          <RemoveRecordForm personId={person.id} />
        </section>
      )}

      <div>
        <ReportRecordForm personId={person.id} />
      </div>
    </div>
  );
}
