export const LOCALES = ["en", "ne"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "khoj_lang";

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** Locale from an Accept-Language header, used only when the visitor has not chosen one. */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  if (!header) return DEFAULT_LOCALE;
  const first = header.split(",")[0]?.trim().toLowerCase() ?? "";
  return first === "ne" || first.startsWith("ne-") ? "ne" : DEFAULT_LOCALE;
}

export const LOCALE_NAMES: Record<Locale, string> = { en: "English", ne: "नेपाली" };
