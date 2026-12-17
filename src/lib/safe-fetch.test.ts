import { describe, it, expect, vi, afterEach } from "vitest";
import { assertPublicHttpUrl, fetchPublicText, readLimited } from "./safe-fetch";

afterEach(() => vi.unstubAllGlobals());

describe("assertPublicHttpUrl", () => {
  it("accepts public http and https hosts", () => {
    expect(assertPublicHttpUrl("https://example.org/feed.xml").hostname).toBe("example.org");
    expect(assertPublicHttpUrl("http://93.184.216.34/x").hostname).toBe("93.184.216.34");
    expect(assertPublicHttpUrl("http://172.32.0.1/").hostname).toBe("172.32.0.1"); // just outside 172.16/12
  });

  it.each([
    "http://localhost/x",
    "http://foo.localhost/x",
    "http://printer.local/x",
    "http://db.internal/x",
    "http://127.0.0.1/x",
    "http://127.1.2.3/x",
    "http://10.0.0.5/x",
    "http://172.16.0.1/x",
    "http://172.31.255.255/x",
    "http://192.168.1.1/x",
    "http://169.254.169.254/latest/meta-data",
    "http://100.64.0.1/x",
    "http://0.0.0.0/x",
    "http://[::1]/x",
    "http://[::]/x",
    "http://[fd00::1]/x",
    "http://[fe80::1]/x",
    "http://[::ffff:127.0.0.1]/x",
  ])("rejects %s", (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow();
  });

  it("rejects other schemes, credentials and junk", () => {
    expect(() => assertPublicHttpUrl("file:///etc/passwd")).toThrow(/http/);
    expect(() => assertPublicHttpUrl("ftp://example.org/x")).toThrow(/http/);
    expect(() => assertPublicHttpUrl("https://user:pw@example.org/")).toThrow(/credentials/);
    expect(() => assertPublicHttpUrl("not a url")).toThrow(/valid/);
  });
});

describe("readLimited", () => {
  it("returns a body within the limit", async () => {
    expect(await readLimited(new Response("hello"), 100)).toBe("hello");
  });

  it("stops a body that grows past the limit without reading it all", async () => {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024));
        if (pulled > 10_000) controller.close();
      },
    });
    await expect(readLimited(new Response(body), 4096)).rejects.toThrow(/too large/);
    expect(pulled).toBeLessThan(50);
  });

  it("rejects early on a declared content-length over the limit", async () => {
    const res = new Response("x", { headers: { "content-length": "999999" } });
    await expect(readLimited(res, 1000)).rejects.toThrow(/too large/);
  });
});

describe("fetchPublicText", () => {
  it("does not call fetch for a private address", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    await expect(fetchPublicText("http://169.254.169.254/", { maxBytes: 100, timeoutMs: 1000 })).rejects.toThrow();
    expect(spy).not.toHaveBeenCalled();
  });

  it("returns the body and reports a failing status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<rss/>", { status: 200 })));
    expect(await fetchPublicText("https://example.org/f", { maxBytes: 100, timeoutMs: 1000 })).toBe("<rss/>");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 503, statusText: "Unavailable" })));
    await expect(fetchPublicText("https://example.org/f", { maxBytes: 100, timeoutMs: 1000 })).rejects.toThrow(/503/);
  });
});
