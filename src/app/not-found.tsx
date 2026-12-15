import Link from "next/link";
import { getT } from "@/i18n/server";

export default async function NotFound() {
  const { t } = await getT();
  return (
    <div className="mx-auto max-w-md space-y-4 py-16 text-center">
      <h1 className="font-display text-3xl font-semibold">{t("notfound.title")}</h1>
      <p className="text-muted">
        {t("notfound.body")}
      </p>
      <div className="flex justify-center gap-3 pt-2">
        <Link href="/persons" className="btn-primary">
          {t("search.button")}
        </Link>
        <Link href="/" className="btn-secondary">
          {t("notfound.home")}
        </Link>
      </div>
    </div>
  );
}
