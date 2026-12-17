import type { Metadata } from "next";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("about.metaTitle") };
}

export default async function AboutPage() {
  const { t } = await getT();
  const link = "text-accent-strong underline underline-offset-2";
  return (
    <div className="mx-auto max-w-2xl space-y-10">
      <section className="space-y-3">
        <h1 className="font-display text-2xl font-semibold">{t("about.title")}</h1>
        <p className="leading-relaxed text-muted">
          {t("about.p1a")}{" "}
          <a className={link} href="https://web.archive.org/web/20260718113026/http://zesty.ca/pfif/1.4/">
            PFIF
          </a>{" "}
          {t("about.p1b")}
        </p>
        <p className="rounded-xl border border-border bg-surface p-4 text-sm font-medium shadow-sm">
          {t("about.notOfficial1")}{" "}
          <a
            className={link}
            href="https://familylinks.icrc.org/"
            target="_blank"
            rel="noopener noreferrer"
          >
            ICRC Restoring Family Links
          </a>{" "}
          {t("about.notOfficial2")}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">{t("about.safeTitle")}</h2>
        <ul className="list-disc space-y-2 pl-5 text-muted marker:text-accent">
          <li>
            <strong className="text-text">{t("about.s1a")}</strong> {t("about.s1b")}
          </li>
          <li>
            <strong className="text-text">{t("about.s2a")}</strong> {t("about.s2b")}
          </li>
          <li>{t("about.s3")}</li>
          <li>{t("about.s4")}</li>
          <li>{t("about.s5")}</li>
        </ul>
      </section>

      <section id="privacy" className="space-y-3 scroll-mt-20">
        <h2 className="font-display text-xl font-semibold">{t("about.privTitle")}</h2>
        <ul className="list-disc space-y-2 pl-5 text-muted marker:text-accent">
          <li>{t("about.pv1")}</li>
          <li>{t("about.pv2")}</li>
          <li>{t("about.pv3")}</li>
          <li>{t("about.pv4")}</li>
          <li>{t("about.pv5")}</li>
          <li>{t("about.pv6")}</li>
        </ul>
      </section>
    </div>
  );
}
