import { describe, it, expect, vi, afterEach } from "vitest";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

async function load(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) v === undefined ? vi.stubEnv(k, "") : vi.stubEnv(k, v);
  const auth = await import("./moderation-auth");
  const e = await import("./env");
  return { auth, e };
}

describe("production defaults fail closed", () => {
  it("rejects the documented dev token in production when no token is set", async () => {
    const { auth } = await load({ NODE_ENV: "production", MODERATION_TOKEN: "" });
    expect(auth.tokenValid("dev-moderator-token")).toBe(false);
    expect(auth.tokenValid("")).toBe(false);
  });
  it("accepts a configured token in production, and only that one", async () => {
    const { auth } = await load({ NODE_ENV: "production", MODERATION_TOKEN: "s3cret-value" });
    expect(auth.tokenValid("s3cret-value")).toBe(true);
    expect(auth.tokenValid("dev-moderator-token")).toBe(false);
  });
  it("keeps the dev token outside production", async () => {
    const { auth } = await load({ NODE_ENV: "development", MODERATION_TOKEN: "" });
    expect(auth.tokenValid("dev-moderator-token")).toBe(true);
  });
  it("never uses the published salt in production", async () => {
    const { e } = await load({ NODE_ENV: "production", IP_HASH_SALT: "" });
    expect(e.IP_HASH_SALT).not.toBe("dev-only-change-me");
    expect(e.IP_HASH_SALT.length).toBeGreaterThanOrEqual(16);
  });
});
