import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/db/supabase-auth", () => ({ exchangeTokenHash: vi.fn() }));
vi.mock("@/lib/db/supabase-server", () => ({
  getServiceClient: vi.fn(),
  TABLES: {},
}));
vi.mock("@/lib/server/service-bot-keys", () => ({ findBotByKey: vi.fn() }));

import { exchangeTokenHash } from "@/lib/db/supabase-auth";
import { getServiceClient } from "@/lib/db/supabase-server";
import { findBotByKey } from "@/lib/server/service-bot-keys";

const HOUR = 60 * 60 * 1000;
const generateLink = vi.fn();

function request(authorization = "Bearer the-key") {
  return new NextRequest("http://localhost/api/bot/songs", {
    headers: authorization ? { authorization } : {},
  });
}

/** Sessions are cached in the module, so each test loads a fresh copy */
async function setup() {
  vi.resetModules();
  const { withBot } = await import("./bot-auth");
  const handler = vi.fn(async () => NextResponse.json({}));
  return { handler, call: withBot("test", handler) };
}

beforeEach(() => {
  vi.mocked(findBotByKey).mockReset().mockResolvedValue("bot-1");
  vi.mocked(exchangeTokenHash)
    .mockReset()
    .mockImplementation(async (hash) => ({
      accessToken: `jwt:${hash}`,
      role: "bot",
      expiresAt: Date.now() + HOUR,
    }));
  generateLink.mockReset().mockImplementation(async ({ email }) => ({
    data: { properties: { hashed_token: email } },
    error: null,
  }));
  vi.mocked(getServiceClient).mockReturnValue({
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: { email: `${id}@example.com` } },
          error: null,
        }),
        generateLink,
      },
    },
  } as never);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("withBot", () => {
  it("runs the handler as the account the key belongs to", async () => {
    const { call, handler } = await setup();
    expect((await call(request())).status).toBe(200);
    expect(findBotByKey).toHaveBeenCalledWith("the-key");
    expect(handler).toHaveBeenCalledWith(expect.anything(), {
      accessToken: "jwt:bot-1@example.com",
    });
  });

  it.each([
    ["no header", ""],
    ["another scheme", "Basic the-key"],
    ["an empty key", "Bearer "],
  ])("rejects %s without a lookup", async (_name, header) => {
    const { call, handler } = await setup();
    expect((await call(request(header))).status).toBe(401);
    expect(findBotByKey).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it("stops at once when the key is revoked, despite the cached session", async () => {
    const { call, handler } = await setup();
    await call(request());
    vi.mocked(findBotByKey).mockResolvedValue(null);
    expect((await call(request())).status).toBe(401);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it.each(["user", "admin", "super"] as const)(
    "refuses to work with a %s session",
    async (role) => {
      vi.mocked(exchangeTokenHash).mockResolvedValue({
        accessToken: "jwt",
        role,
        expiresAt: Date.now() + HOUR,
      });
      const { call, handler } = await setup();
      expect((await call(request())).status).toBe(500);
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("keeps the sessions of different accounts apart", async () => {
    const { call, handler } = await setup();
    await call(request());
    vi.mocked(findBotByKey).mockResolvedValue("bot-2");
    await call(request());
    expect(handler).toHaveBeenLastCalledWith(expect.anything(), {
      accessToken: "jwt:bot-2@example.com",
    });
  });

  it("signs in once for concurrent and later requests, again near expiry", async () => {
    vi.useFakeTimers();
    const { call } = await setup();
    await Promise.all([call(request()), call(request())]);
    await call(request());
    expect(generateLink).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(56 * 60 * 1000);
    await call(request());
    expect(generateLink).toHaveBeenCalledTimes(2);
  });

  it("recovers after a failed sign-in", async () => {
    generateLink.mockResolvedValueOnce({
      data: null,
      error: new Error("auth is down"),
    });
    const { call } = await setup();
    const failed = await call(request());
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("auth is down");
    expect((await call(request())).status).toBe(200);
  });

  it("maps handler errors, hiding unexpected ones", async () => {
    const { call, handler } = await setup();
    const { SongVersionError } = await import("@/lib/server/service-versions");
    handler.mockRejectedValueOnce(new SongVersionError("歌曲不存在", 404));
    const known = await call(request());
    expect(known.status).toBe(404);
    expect(await known.json()).toEqual({ error: "歌曲不存在" });

    handler.mockRejectedValueOnce(new Error('relation "songs" failed'));
    const unknown = await call(request());
    expect(unknown.status).toBe(500);
    expect(await unknown.text()).not.toContain("relation");
  });
});
