import Link from "next/link";
import { getT } from "@/i18n/server";

export async function Footer() {
  const { t } = await getT();
  return (
    <footer className="mt-20 border-t border-border bg-surface">
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-12 text-sm sm:grid-cols-3 sm:px-6">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span
              aria-hidden
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-accent-strong text-[11px] font-semibold text-accent-fg"
            >
              खो
            </span>
            <span className="font-display font-semibold">Khoj</span>
          </div>
          <p className="text-muted">
            {t("footer.about")}
          </p>
        </div>

        <div>
          <h2 className="mb-2 font-display text-sm font-semibold">{t("footer.tracing")}</h2>
          <p className="text-muted">
            {t("footer.tracing1")}{" "}
            <Link
              href="/official"
              className="font-medium text-accent-strong underline underline-offset-2"
            >
              {t("nav.official")}
            </Link>{" "}
            {t("footer.tracing2")}{" "}
            <a
              className="underline underline-offset-2"
              href="https://familylinks.icrc.org/"
              target="_blank"
              rel="noopener noreferrer"
            >
              ICRC Restoring Family Links
            </a>{" "}
            {t("footer.tracing3")}
          </p>
        </div>

        <div>
          <h2 className="mb-2 font-display text-sm font-semibold">{t("footer.onSite")}</h2>
          <ul className="flex flex-col gap-1.5 text-muted">
            <li>
              <Link href="/updates" className="underline underline-offset-2 hover:text-text">
                {t("footer.live")}
              </Link>
            </li>
            <li>
              <Link href="/official" className="underline underline-offset-2 hover:text-text">
                {t("nav.official")}
              </Link>
            </li>
            <li>
              <Link href="/about" className="underline underline-offset-2 hover:text-text">
                {t("footer.safety")}
              </Link>
            </li>
            <li>
              <Link
                href="/about#privacy"
                className="underline underline-offset-2 hover:text-text"
              >
                {t("footer.privacy")}
              </Link>
            </li>
            <li>
              <a
                href="/api/pfif"
                className="underline underline-offset-2 hover:text-text"
              >
                {t("footer.pfif")}
              </a>
            </li>
            <li>
              <Link
                href="/moderation"
                className="underline underline-offset-2 hover:text-text"
              >
                {t("footer.mod")}
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
