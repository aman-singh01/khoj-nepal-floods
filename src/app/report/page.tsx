import type { Metadata } from "next";
import { ReportForm } from "@/components/ReportForm";
import { Callout } from "@/components/Callout";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t("report.title") };
}

type SP = Record<string, string | string[] | undefined>;

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const sp = await searchParams;
  const { t } = await getT();
  const typeParam = Array.isArray(sp.type) ? sp.type[0] : sp.type;
  const nameParam = Array.isArray(sp.name) ? sp.name[0] : sp.name;
  const defaultType = typeParam === "info" ? "info" : "seeking";

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold">{t("report.title")}</h1>
        <p className="mt-1 text-muted">
          {t("report.lead")}
        </p>
      </div>

      <Callout tone="info">
        {t("report.warn")}
      </Callout>

      <ReportForm defaultType={defaultType} defaultName={nameParam ?? ""} />
    </div>
  );
}
