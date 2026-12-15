import Link from "next/link";
import type { CSSProperties } from "react";
import type { PublicPerson } from "@/lib/repo";
import { StatusBadge } from "./StatusBadge";
import { avatarHue, personSummaryLine, relativeTime } from "@/lib/ui";
import { getT } from "@/i18n/server";

export async function PersonCard({ person }: { person: PublicPerson }) {
  const { t, locale } = await getT();
  return (
    <Link
      href={`/persons/${person.id}`}
      className="group flex gap-3.5 rounded-2xl border border-border bg-surface p-3.5 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-md"
    >
      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl">
        {person.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={person.photoUrl}
            alt=""
            width={80}
            height={80}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span
            className="avatar flex h-full w-full items-center justify-center font-display text-2xl font-semibold"
            style={{ "--av-h": avatarHue(person.fullName) } as CSSProperties}
            aria-hidden
          >
            {person.fullName.slice(0, 1).toUpperCase()}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="truncate font-display text-base font-semibold">
            {person.fullName}
          </h3>
          <StatusBadge status={person.status} />
          {person.importedFrom && !person.authorIsVerified && (
            <span className="badge bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-400/20">
              {t("card.unverified")}
            </span>
          )}
        </div>
        {person.alsoKnownAs && (
          <p className="truncate text-sm text-muted">{t("card.alsoKnown", { name: person.alsoKnownAs })}</p>
        )}
        <p className="mt-0.5 line-clamp-2 text-sm text-muted">
          {personSummaryLine(person, t) || t("card.noDetails")}
        </p>
        <p className="mt-1.5 text-xs text-muted">
          {person.recordType === "seeking" ? t("card.beingSought") : t("card.infoPosted")}
          {" · "}
          {t("card.updated", { time: relativeTime(person.updatedAt, locale) })}
          {person.importedFrom
            ? ` · ${t("card.via", { source: person.importedFrom })}`
            : person.authorIsVerified && ` · ${t("card.verified")}`}
        </p>
      </div>
    </Link>
  );
}
