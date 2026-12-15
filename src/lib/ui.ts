import { STATUS_LABELS } from "./validation";
import type { PublicPerson } from "./repo";
import { makeT, type TFunction } from "@/i18n/translate";
import type { Locale } from "@/i18n/locales";

export { STATUS_LABELS };

export const STATUS_CLASSES: Record<string, string> = {
  missing: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  seen_alive:
    "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  safe: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  injured:
    "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  deceased: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  unknown: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

export function formatAge(
  p: Pick<PublicPerson, "ageYears" | "ageIsApprox">,
  t: TFunction = makeT("en"),
): string | null {
  if (p.ageYears == null) return null;
  return `${p.ageIsApprox ? "~" : ""}${t("ui.yrs", { n: p.ageYears })}`;
}

export function relativeTime(iso: string, locale: Locale = "en"): string {
  const then = new Date(iso).getTime();
  const secs = Math.round((Date.now() - then) / 1000);
  const table: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [3600, "minute"],
    [86400, "hour"],
    [2592000, "day"],
    [31536000, "month"],
    [Infinity, "year"],
  ];
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  let unitSecs = 1;
  for (const [limit, unit] of table) {
    if (Math.abs(secs) < limit) {
      const value = Math.round(secs / unitSecs);
      return rtf.format(-value, unit);
    }
    unitSecs = limit;
  }
  return new Date(iso).toLocaleDateString(locale);
}

/**
 * Deterministic hue (0-359) for an initial-avatar, derived from the name.
 * Pair with the `.avatar` class, which turns it into theme-aware colours:
 *   <span className="avatar" style={{ "--av-h": avatarHue(name) }} />
 */
export function avatarHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(hash) % 360;
}

export function personSummaryLine(p: PublicPerson, t: TFunction = makeT("en")): string {
  return [
    formatAge(p, t),
    p.sex !== "unknown" ? t(`sex.${p.sex}` as never) : null,
    p.nationality,
    p.lastSeenLocation ? t("ui.lastSeen", { place: p.lastSeenLocation }) : p.homeLocation,
  ]
    .filter(Boolean)
    .join(" · ");
}
