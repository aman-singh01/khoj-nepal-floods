/**
 * Pull every enabled feed in src/config/official-sources.ts and merge the
 * records into Khoj. Run on a schedule (cron / GitHub Actions / Vercel Cron):
 *
 *   npm run feeds:pull
 *
 * Feeds are disabled by default; nothing happens until the operator sets a real
 * URL and `enabled: true` on a source.
 */
import "@/db/load-env";
import { enabledFeeds } from "@/config/official-sources";
import { ingestFeed } from "@/lib/feeds";
import { feedPullFailed } from "@/lib/pull-health";

/** Returns false when any feed pull did not do its job, so the process (and a scheduled run) fails. */
async function main(): Promise<boolean> {
  const feeds = enabledFeeds();
  if (feeds.length === 0) {
    console.log("No enabled feeds. Configure one in src/config/official-sources.ts.");
    return true;
  }
  let ok = true;
  for (const feed of feeds) {
    process.stdout.write(`Pulling ${feed.id} (${feed.name}) … `);
    const r = await ingestFeed(feed);
    console.log(
      `imported ${r.imported}, updated ${r.updated}, unchanged ${r.unchanged}, ` +
        `failed ${r.skipped}, flagged-missing ${r.reconcileGrace}, held-for-review ${r.reconcileHeld}` +
        (r.errors.length ? `, errors (${r.errors.length}): ${r.errors.slice(0, 3).join("; ")}` : ""),
    );
    if (feedPullFailed(r)) {
      console.error(`FAILED: ${feed.id} could not be stored. See the errors above.`);
      ok = false;
    }
  }
  return ok;
}

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
