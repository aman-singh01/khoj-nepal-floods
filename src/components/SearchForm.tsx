import { STATUSES } from "@/lib/validation";
import { getT } from "@/i18n/server";

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      className="h-5 w-5 text-muted"
    >
      <circle cx="9" cy="9" r="6" stroke="currentColor" strokeWidth="2" />
      <path
        d="m14 14 4 4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Plain GET form - no JavaScript required, shareable/bookmarkable result URLs,
 * and it works on the slowest connection.
 */
export async function SearchForm({
  defaults,
  compact = false,
}: {
  defaults?: { q?: string; status?: string; nationality?: string };
  compact?: boolean;
}) {
  const { t } = await getT();
  return (
    <form
      action="/persons"
      method="get"
      className={
        compact
          ? "flex flex-wrap items-end gap-2"
          : "card grid gap-3 p-4 sm:p-5"
      }
    >
      <div className={compact ? "min-w-[12rem] flex-1" : "sm:col-span-2"}>
        <label htmlFor="q" className="sr-only">
          {t("search.name")}
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center">
            <SearchIcon />
          </span>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={defaults?.q ?? ""}
            placeholder={t("search.placeholder")}
            className="field py-3 pl-11 text-base"
            autoComplete="off"
          />
        </div>
      </div>

      {!compact && (
        <div className="flex flex-wrap gap-3 sm:col-span-2">
          <div className="min-w-[9rem] flex-1">
            <label htmlFor="status" className="mb-1 block text-xs font-medium text-muted">
              {t("search.status")}
            </label>
            <select
              id="status"
              name="status"
              defaultValue={defaults?.status ?? ""}
              className="field"
            >
              <option value="">{t("search.any")}</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`status.${value}` as never)}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-[9rem] flex-1">
            <label
              htmlFor="nationality"
              className="mb-1 block text-xs font-medium text-muted"
            >
              {t("search.nationality")}
            </label>
            <input
              id="nationality"
              name="nationality"
              defaultValue={defaults?.nationality ?? ""}
              placeholder={t("search.nationalityExample")}
              className="field"
            />
          </div>
        </div>
      )}

      <button type="submit" className={`btn-primary ${compact ? "" : "sm:col-span-2"}`}>
        {t("search.button")}
      </button>
    </form>
  );
}
