import { describe, it, expect } from "vitest";
import { updatesPullFailed, feedPullFailed } from "./pull-health";
import type { RefreshResult } from "@/lib/updates/types";
import type { IngestResult } from "@/lib/feeds/types";

const news = (over: Partial<RefreshResult> = {}): RefreshResult => ({
  fetched: 0, inserted: 0, skipped: 0, stored: 0, failedFeeds: 0, failedWrites: 0, errors: [], ...over,
});
const feed = (over: Partial<IngestResult> = {}): IngestResult => ({
  sourceId: "s", imported: 0, updated: 0, unchanged: 0, skipped: 0, reconcileGrace: 0, reconcileHeld: 0, errors: [], ...over,
});

describe("news pull: when the run should fail", () => {
  it("fails when every write fails: the situation of the 30 August run, which reported success", () => {
    // 130 fetched, 27 filtered out, the other 103 all failed with "Invalid URL".
    expect(updatesPullFailed(news({ fetched: 130, skipped: 27, failedWrites: 103, stored: 0, errors: ["x"] }))).toBe(true);
  });

  it("passes a normal run where everything was already stored", () => {
    expect(updatesPullFailed(news({ fetched: 129, skipped: 129, stored: 129 }))).toBe(false);
  });

  it("passes a run with one bad item among many", () => {
    expect(updatesPullFailed(news({ fetched: 100, inserted: 5, skipped: 94, stored: 99, failedWrites: 1, errors: ["x"] }))).toBe(false);
  });

  it("fails when writes fail at least as often as they work", () => {
    expect(updatesPullFailed(news({ fetched: 10, stored: 3, failedWrites: 3, errors: ["x"] }))).toBe(true);
    expect(updatesPullFailed(news({ fetched: 10, stored: 4, failedWrites: 3, errors: ["x"] }))).toBe(false);
  });

  it("passes when one feed is down but another delivered items", () => {
    expect(updatesPullFailed(news({ fetched: 40, skipped: 40, stored: 40, failedFeeds: 1, errors: ["gnews: 503"] }))).toBe(false);
  });

  it("fails when every feed was unreachable", () => {
    expect(updatesPullFailed(news({ fetched: 0, failedFeeds: 2, errors: ["a", "b"] }))).toBe(true);
  });

  it("passes a quiet run with nothing to do and nothing wrong", () => {
    expect(updatesPullFailed(news())).toBe(false);
  });
});

describe("record pull: when the run should fail", () => {
  it("fails when every record failed to store (the 30 August run: 154 of 154)", () => {
    expect(feedPullFailed(feed({ skipped: 154, errors: ["Ankit Ranjan: Invalid URL"] }))).toBe(true);
  });

  it("passes when everything was already stored and nothing changed", () => {
    expect(feedPullFailed(feed({ unchanged: 157 }))).toBe(false);
  });

  it("passes when a few records fail among many", () => {
    expect(feedPullFailed(feed({ unchanged: 150, skipped: 3, errors: ["a", "b", "c"] }))).toBe(false);
  });

  it("fails when failures are at least as many as successes", () => {
    expect(feedPullFailed(feed({ imported: 2, skipped: 2, errors: ["a", "b"] }))).toBe(true);
    expect(feedPullFailed(feed({ imported: 3, skipped: 2, errors: ["a", "b"] }))).toBe(false);
  });

  it("fails when the feed could not be fetched or read at all", () => {
    expect(feedPullFailed(feed({ errors: ["fetch failed: 503"] }))).toBe(true);
    expect(feedPullFailed(feed({ errors: ["parse failed: not xml"] }))).toBe(true);
  });

  it("does not fail a run just because reconciliation was skipped for a truncated feed", () => {
    expect(feedPullFailed(feed({ unchanged: 40, errors: ["reconciliation skipped — feed looked truncated"] }))).toBe(false);
  });
});
