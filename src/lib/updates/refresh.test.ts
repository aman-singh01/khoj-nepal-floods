import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { refreshUpdates } from "./index";
import { upsertUpdate } from "@/lib/repo";
import { updatesPullFailed } from "@/lib/pull-health";

// Keep the real repository, but let each test decide whether storing an item works.
vi.mock("@/lib/repo", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/repo")>()),
  upsertUpdate: vi.fn(),
}));

const DAY = 86_400_000;
const rss = (items: { title: string; link: string; ageDays: number }[]) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items
    .map(
      (i) =>
        `<item><title>${i.title}</title><link>${i.link}</link><pubDate>${new Date(Date.now() - i.ageDays * DAY).toUTCString()}</pubDate></item>`,
    )
    .join("")}</channel></rss>`;

const FRESH = [
  { title: "Nepal flood: search continues - Example News", link: "https://example.org/1", ageDays: 1 },
  { title: "Nepal rescue update - Example News", link: "https://example.org/2", ageDays: 2 },
];
const OLD = { title: "Nepal flood: early report - Example News", link: "https://example.org/old", ageDays: 90 };

/** Both configured feeds answer with these items, unless `down` matches the URL. */
function network(items: typeof FRESH, down?: (url: string) => boolean) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (down?.(String(url))) throw new Error("503");
      return new Response(rss(items));
    }),
  );
}

const store = vi.mocked(upsertUpdate);

// Braces matter: a function returned from beforeEach is run as cleanup, and mockReset() returns the mock.
beforeEach(() => {
  store.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("refreshUpdates counts what failed apart from what was merely skipped", () => {
  it("a normal run: items already stored are skipped, not failures", async () => {
    network(FRESH);
    store.mockResolvedValue(false); // already in the database
    const r = await refreshUpdates();
    expect(r).toMatchObject({ fetched: 4, inserted: 0, skipped: 4, stored: 4, failedFeeds: 0, failedWrites: 0, errors: [] });
    expect(updatesPullFailed(r)).toBe(false);
  });

  it("counts new items as inserted", async () => {
    network(FRESH);
    store.mockResolvedValue(true);
    const r = await refreshUpdates();
    expect(r).toMatchObject({ inserted: 4, stored: 4, failedWrites: 0 });
  });

  it("the 30 August failure: every write fails, some items are filtered out, and the run is a failure", async () => {
    network([...FRESH, OLD]);
    store.mockRejectedValue(new Error("Invalid URL"));
    const r = await refreshUpdates();
    expect(r.skipped).toBe(2); // the two 90-day-old items: filtered, not failures
    expect(r).toMatchObject({ stored: 0, failedWrites: 4, failedFeeds: 0 });
    expect(r.errors).toHaveLength(4);
    expect(updatesPullFailed(r)).toBe(true);
  });

  it("one bad item among good ones does not fail the run", async () => {
    network(FRESH);
    store.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(true);
    const r = await refreshUpdates();
    expect(r).toMatchObject({ stored: 3, failedWrites: 1, inserted: 3 });
    expect(updatesPullFailed(r)).toBe(false);
  });

  it("one feed being down does not fail the run while another delivers", async () => {
    network(FRESH, (url) => url.includes("news.google.com"));
    store.mockResolvedValue(false);
    const r = await refreshUpdates();
    expect(r).toMatchObject({ failedFeeds: 1, fetched: 2, stored: 2 });
    expect(r.errors[0]).toContain("gnews-event");
    expect(updatesPullFailed(r)).toBe(false);
  });

  it("every feed being down is a failure", async () => {
    network(FRESH, () => true);
    const r = await refreshUpdates();
    expect(r).toMatchObject({ fetched: 0, failedFeeds: 2 });
    expect(updatesPullFailed(r)).toBe(true);
    expect(store).not.toHaveBeenCalled();
  });
});
