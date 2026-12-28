import { createHash } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMockSupabaseClient,
  makeQueryBuilder,
} from "@/test/mockSupabase";

vi.mock("@/lib/db/supabase-server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/supabase-server")>()),
  getServiceClient: vi.fn(),
  getUserClient: vi.fn(),
}));

import { getServiceClient, getUserClient } from "@/lib/db/supabase-server";
import {
  findBotByKey,
  getBotKeyStatus,
  issueBotKey,
  revokeBotKey,
} from "./service-bot-keys";

const KEY = `hetu_bot_${"a".repeat(43)}`;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function mockUser(error: unknown = null) {
  const client = createMockSupabaseClient([], {
    rpc: {
      set_bot_key: { data: null, error },
      revoke_bot_key: { data: null, error },
    },
  });
  vi.mocked(getUserClient).mockReturnValue(client);
  return client;
}

function mockService(data: unknown, error: unknown = null) {
  const builder = makeQueryBuilder({ data, error });
  vi.mocked(getServiceClient).mockReturnValue(
    createMockSupabaseClient([builder]),
  );
  return builder;
}

beforeEach(() => vi.clearAllMocks());

describe("issueBotKey", () => {
  it("returns a fresh key and hands only its hash to the database", async () => {
    const client = mockUser();
    const first = await issueBotKey("u1", "jwt");
    const second = await issueBotKey("u1", "jwt");
    expect(first).toMatch(/^hetu_bot_[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
    expect(client.rpc).toHaveBeenNthCalledWith(1, "set_bot_key", {
      p_user_id: "u1",
      p_key_hash: sha256(first),
    });
    expect(getUserClient).toHaveBeenCalledWith("jwt");
  });

  it("passes on why the database refused", async () => {
    mockUser({ code: "P0001", message: "只能给机器人账号生成密钥" });
    await expect(issueBotKey("u1", "jwt")).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe("revokeBotKey", () => {
  it("revokes, and reports a missing key as 404", async () => {
    const client = mockUser();
    await revokeBotKey("u1", "jwt");
    expect(client.rpc).toHaveBeenCalledWith("revoke_bot_key", {
      p_user_id: "u1",
    });
    mockUser({ code: "P0002", message: "这个账号没有密钥" });
    await expect(revokeBotKey("u1", "jwt")).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("getBotKeyStatus", () => {
  it("never selects the hash", async () => {
    const builder = mockService({ created_at: "t", last_used_at: null });
    expect(await getBotKeyStatus("u1")).toEqual({
      created_at: "t",
      last_used_at: null,
    });
    expect(builder.select).toHaveBeenCalledWith("created_at,last_used_at");
  });
});

describe("findBotByKey", () => {
  it("looks the key up by hash and records the use", async () => {
    const builder = mockService({ user_id: "u1", user: { role: "bot" } });
    expect(await findBotByKey(KEY)).toBe("u1");
    expect(builder.eq).toHaveBeenCalledWith("key_hash", sha256(KEY));
    expect(builder.update).toHaveBeenCalledWith({
      last_used_at: expect.any(String),
    });
  });

  it.each(["user", "admin", "super"])(
    "ignores a key whose account is now %s",
    async (role) => {
      mockService({ user_id: "u1", user: { role } });
      expect(await findBotByKey(KEY)).toBeNull();
    },
  );

  it("returns null for an unknown key, without a query for a malformed one", async () => {
    mockService(null);
    expect(await findBotByKey(KEY)).toBeNull();
    vi.mocked(getServiceClient).mockClear();
    expect(await findBotByKey("nope")).toBeNull();
    expect(await findBotByKey(`${KEY}x`)).toBeNull();
    expect(getServiceClient).not.toHaveBeenCalled();
  });

  it("throws on database errors instead of treating them as a bad key", async () => {
    mockService(null, new Error("down"));
    await expect(findBotByKey(KEY)).rejects.toThrow("down");
  });
});
