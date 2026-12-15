/**
 * Pull the configured event-update feeds now. Run on a schedule for a livelier
 * stream than the on-page-load refresh:
 *
 *   npm run updates:pull
 */
import "@/db/load-env";
import { refreshUpdates } from "@/lib/updates";
import { enabledUpdateFeeds } from "@/config/update-feeds";
import { updatesPullFailed } from "@/lib/pull-health";

/** Returns false when the pull did not do its job, so the process (and a scheduled run) fails. */
async function main(): Promise<boolean> {
  const feeds = enabledUpdateFeeds();
  console.log(`Feeds enabled: ${feeds.map((f) => f.id).join(", ") || "(none)"}`);
  const r = await refreshUpdates();
  const shown = r.errors.slice(0, 5);
  console.log(
    `fetched ${r.fetched}, inserted ${r.inserted}, skipped ${r.skipped}` +
      (r.errors.length
        ? `\nerrors (${r.errors.length}):\n  ${shown.join("\n  ")}` +
          (r.errors.length > shown.length ? `\n  … and ${r.errors.length - shown.length} more` : "")
        : ""),
  );
  if (updatesPullFailed(r)) {
    console.error("FAILED: the pull could not store its results. See the errors above.");
    return false;
  }
  return true;
}

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
