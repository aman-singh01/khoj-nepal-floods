import type { RefreshResult } from "@/lib/updates/types";
import type { IngestResult } from "@/lib/feeds/types";

/**
 * Did a scheduled pull actually do its job? The scripts used to exit 0 whatever happened, so a
 * run where every database write failed was reported as a success. These rules decide when the
 * run should fail instead, while one flaky item or one feed that is down for a day does not.
 */

/** News pull: every feed was unreachable, or writes are failing at least as often as they work. */
export function updatesPullFailed(r: RefreshResult): boolean {
  const everyFeedFailed = r.failedFeeds > 0 && r.fetched === 0;
  const writesFailing = r.failedWrites > 0 && r.failedWrites >= r.stored;
  return everyFeedFailed || writesFailing;
}

/** Record pull: nothing could be fetched or stored, or failures are at least as many as successes. */
export function feedPullFailed(r: IngestResult): boolean {
  const stored = r.imported + r.updated + r.unchanged;
  if (stored === 0 && r.errors.length > 0) return true;
  return r.skipped > 0 && r.skipped >= stored;
}
