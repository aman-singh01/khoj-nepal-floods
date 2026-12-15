import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mailConfigured, sendMail } from "./mail";

const mail = {
  to: "mod@example.org",
  subject: "Your Khoj moderator sign-in link",
  text: "Open https://khoj.example/moderation/verify?token=abc",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("which transport is used", () => {
  it("is not configured in production when nothing is set, and sends nothing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("MAIL_FROM", "");
    vi.stubEnv("MAIL_OUTBOX_DIR", "");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(mailConfigured()).toBe(false);
    expect(await sendMail(mail)).toEqual({ sent: false, reason: "no mail transport configured" });
    expect(log).not.toHaveBeenCalled(); // the link must not end up in a production log
  });

  it("needs both the Resend key and a from address", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAIL_OUTBOX_DIR", "");
    vi.stubEnv("RESEND_API_KEY", "re_key");
    vi.stubEnv("MAIL_FROM", "");
    expect(mailConfigured()).toBe(false);
    vi.stubEnv("MAIL_FROM", "Khoj <khoj@example.org>");
    expect(mailConfigured()).toBe(true);
  });

  it("falls back to the server log outside production only", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("MAIL_OUTBOX_DIR", "");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(mailConfigured()).toBe(true);
    expect(await sendMail(mail)).toEqual({ sent: true });
    expect(log.mock.calls.flat().join(" ")).toContain("token=abc");
  });
});

describe("Resend", () => {
  function configure() {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("MAIL_FROM", "Khoj <khoj@example.org>");
    vi.stubEnv("MAIL_OUTBOX_DIR", "");
  }

  it("posts the message to Resend's API with the key", async () => {
    configure();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await sendMail(mail)).toEqual({ sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer re_test_key");
    expect(JSON.parse(init.body as string)).toEqual({
      from: "Khoj <khoj@example.org>",
      to: ["mod@example.org"],
      subject: mail.subject,
      text: mail.text,
    });
  });

  it("reports a refusal without leaking the body or the key", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("domain not verified re_test_key", { status: 422 })));
    const res = await sendMail(mail);
    expect(res).toEqual({ sent: false, reason: "resend answered 422" });
    expect(JSON.stringify(res)).not.toContain("re_test_key");
  });

  it("reports a network failure instead of throwing", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const res = await sendMail(mail);
    expect(res.sent).toBe(false);
  });

  it("is chosen over the test outbox when both are set", async () => {
    configure();
    vi.stubEnv("MAIL_OUTBOX_DIR", "/should/not/be/used");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendMail(mail);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("test outbox", () => {
  it("writes each message to a file, even in production mode", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "khoj-outbox-"));
    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("RESEND_API_KEY", "");
      vi.stubEnv("MAIL_OUTBOX_DIR", dir);
      expect(mailConfigured()).toBe(true);
      expect(await sendMail(mail)).toEqual({ sent: true });
      await sendMail({ ...mail, to: "other@example.org" });

      const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
      expect(files).toHaveLength(2);
      const first = JSON.parse(await readFile(path.join(dir, files[0]!), "utf8"));
      expect(first).toEqual(mail);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
