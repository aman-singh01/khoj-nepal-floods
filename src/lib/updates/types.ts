import type { UpdateTrust } from "@/config/update-feeds";

/** One item after a feed adapter has normalised it, before the DB. */
export interface NormalizedUpdate {
  feed: string;
  source: string;
  trust: UpdateTrust;
  title: string;
  summary?: string;
  url: string;
  publishedAt: Date;
}

export interface RefreshResult {
  fetched: number;
  inserted: number;
  /** Filtered out (too old, off-topic) or already stored. Not errors. */
  skipped: number;
  /** Items the database accepted: the new ones plus the ones it already had. */
  stored: number;
  /** Feeds that could not be fetched or parsed. */
  failedFeeds: number;
  /** Items that could not be written. */
  failedWrites: number;
  errors: string[];
}
