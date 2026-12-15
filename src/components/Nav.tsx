import Link from "next/link";
import { getT } from "@/i18n/server";
import { LOCALES, LOCALE_NAMES } from "@/i18n/locales";
import { setLocale } from "@/i18n/actions";

export async function Nav() {
  const { t, locale } = await getT();
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="group flex items-center gap-2.5">
          <span
            aria-hidden
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accent-strong text-[13px] font-semibold text-accent-fg shadow-sm"
          >
            खो
          </span>
          <span className="flex flex-col leading-none">
            <span className="font-display text-lg font-semibold tracking-tight">
              Khoj
            </span>
            <span className="hidden text-[11px] text-muted sm:block">
              {t("nav.tagline")}
            </span>
          </span>
        </Link>
        <nav className="ml-auto flex items-center gap-1 text-sm sm:gap-1.5">
          <Link
            href="/persons"
            className="rounded-lg px-2.5 py-1.5 font-medium text-muted transition hover:bg-surface-2 hover:text-text"
          >
            {t("nav.search")}
          </Link>
          <Link
            href="/updates"
            className="hidden rounded-lg px-2.5 py-1.5 font-medium text-muted transition hover:bg-surface-2 hover:text-text sm:block"
          >
            {t("nav.updates")}
          </Link>
          <Link
            href="/official"
            className="hidden rounded-lg px-2.5 py-1.5 font-medium text-muted transition hover:bg-surface-2 hover:text-text md:block"
          >
            {t("nav.official")}
          </Link>
          <Link
            href="/about"
            className="hidden rounded-lg px-2.5 py-1.5 font-medium text-muted transition hover:bg-surface-2 hover:text-text sm:block"
          >
            {t("nav.about")}
          </Link>
          <Link href="/report" className="btn-primary ml-1 px-3.5 py-2 text-sm">
            {t("nav.report")}
          </Link>
          <form action={setLocale} className="ml-1 flex items-center gap-0.5" aria-label={t("lang.label")}>
            {LOCALES.map((l) => (
              <button
                key={l}
                type="submit"
                name="locale"
                value={l}
                lang={l}
                aria-current={l === locale ? "true" : undefined}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                  l === locale ? "bg-surface-2 text-text" : "text-muted hover:bg-surface-2 hover:text-text"
                }`}
              >
                {LOCALE_NAMES[l]}
              </button>
            ))}
          </form>
        </nav>
      </div>
    </header>
  );
}
