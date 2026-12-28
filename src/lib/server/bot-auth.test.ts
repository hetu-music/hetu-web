import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/db/supabase-auth", () => ({ signInForSession: vi.fn() }));

import { signInForSession } from "@/lib/db/supabase-auth";

const KEY = "k".repeat(64);
const HOUR = 60 * 60 * 1000;

function request(authorization?: string) {
  return new NextRequest("http://localhost/api/bot/songs", {
    headers: authorization ? { authorization } : {},
  });
}

function signedIn(accessToken: string, role = "bot", lifetime = HOUR) {
  return { accessToken, role, expiresAt: Date.now() + lifetime } as Awaited<
    ReturnType<typeof signInForSession>
  >;
}

/** The session is cached in the module, so each test loads a fresh copy */
async function setup(handler = vi.fn(async () => NextResponse.json({}))) {
  vi.resetModules();
  const { withBot } = await import("./bot-auth");
  return { handler, call: withBot("test", handler) };
}

beforeEach(() => {
  vi.stubEnv("BOT_API_KEY", KEY);
  vi.stubEnv("BOT_EMAIL", "bot@example.com");
  vi.stubEnv("BOT_PASSWORD", "secret-password");
  vi.mocked(signInForSession).mockReset().mockResolvedValue(signedIn("jwt-1"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("withBot", () => {
  it("passes the bot account's JWT to the handler", async () => {
    const { call, handler } = await setup();
    expect((await call(request(`Bearer ${KEY}`))).status).toBe(200);
    expect(handler).toHaveBeenCalledWith(expect.anything(), {
      accessToken: "jwt-1",
    });
  });

  it.each([
    ["no header", undefined],
    ["a wrong key", `Bearer ${"x".repeat(64)}`],
    ["a prefix of the key", `Bearer ${KEY.slice(0, 40)}`],
    ["another scheme", `Basic ${KEY}`],
    ["an empty key", "Bearer "],
  ])("rejects %s without signing in", async (_name, header) => {
    const { call, handler } = await setup();
    expect((await call(request(header))).status).toBe(401);
    expect(signInForSession).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects everything when the key is unset or too short", async () => {
    const { call } = await setup();
    vi.stubEnv("BOT_API_KEY", "");
    expect((await call(request("Bearer "))).status).toBe(401);
    vi.stubEnv("BOT_API_KEY", "short");
    expect((await call(request("Bearer short"))).status).toBe(401);
  });

  it.each(["user", "admin", "super"])(
    "refuses to run as a %s account",
    async (role) => {
      vi.mocked(signInForSession).mockResolvedValue(signedIn("jwt", role));
      const { call, handler } = await setup();
      expect((await call(request(`Bearer ${KEY}`))).status).toBe(503);
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("returns 503 without details when sign-in fails or is not configured", async () => {
    vi.mocked(signInForSession).mockResolvedValue({
      error: { message: "Invalid login credentials" },
    } as Awaited<ReturnType<typeof signInForSession>>);
    const { call } = await setup();
    const res = await call(request(`Bearer ${KEY}`));
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("credentials");

    vi.stubEnv("BOT_PASSWORD", "");
    expect((await call(request(`Bearer ${KEY}`))).status).toBe(503);
  });

  it("signs in once for concurrent and later requests, again near expiry", async () => {
    vi.useFakeTimers();
    vi.mocked(signInForSession).mockImplementation(async () => signedIn("jwt"));
    const { call } = await setup();
    await Promise.all([
      call(request(`Bearer ${KEY}`)),
      call(request(`Bearer ${KEY}`)),
    ]);
    await call(request(`Bearer ${KEY}`));
    expect(signInForSession).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(56 * 60 * 1000);
    await call(request(`Bearer ${KEY}`));
    expect(signInForSession).toHaveBeenCalledTimes(2);
  });

  it("maps handler errors, hiding unexpected ones", async () => {
    const { call, handler } = await setup();
    const { SongVersionError: Fresh } =
      await import("@/lib/server/service-versions");
    handler.mockRejectedValueOnce(new Fresh("歌曲不存在", 404));
    const known = await call(request(`Bearer ${KEY}`));
    expect(known.status).toBe(404);
    expect(await known.json()).toEqual({ error: "歌曲不存在" });

    handler.mockRejectedValueOnce(new Error('relation "songs" failed'));
    const unknown = await call(request(`Bearer ${KEY}`));
    expect(unknown.status).toBe(500);
    expect(await unknown.text()).not.toContain("relation");
  });
});
