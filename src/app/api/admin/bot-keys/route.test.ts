import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let role = "super";
let csrfValid = true;

vi.mock("@/lib/db/supabase-auth", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: "jwt" } } }),
      getUser: async () => ({
        data: { user: { id: "me", app_metadata: { role } } },
      }),
    },
  })),
}));
vi.mock("@/lib/server/server-utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/server-utils")>()),
  verifyCSRFToken: vi.fn(async () => csrfValid),
}));
vi.mock("@/lib/server/service-bot-keys", () => ({
  getBotKeyStatus: vi.fn(async () => null),
  issueBotKey: vi.fn(async () => "hetu_bot_new"),
  revokeBotKey: vi.fn(),
}));

import {
  getBotKeyStatus,
  issueBotKey,
  revokeBotKey,
} from "@/lib/server/service-bot-keys";
import { SongVersionError } from "@/lib/server/service-versions";
import { DELETE, GET, POST } from "./route";

const ID = "123e4567-e89b-12d3-a456-426614174000";
const URL = "http://localhost/api/admin/bot-keys";
const get = (id = ID) => GET(new NextRequest(`${URL}?user_id=${id}`));
const send = (
  handler: typeof POST,
  method: string,
  body: unknown = { user_id: ID },
) => handler(new NextRequest(URL, { method, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  role = "super";
  csrfValid = true;
});

describe("/api/admin/bot-keys", () => {
  it.each(["user", "bot", "admin"])("is closed to %s accounts", async (r) => {
    role = r;
    expect((await get()).status).toBe(403);
    expect((await send(POST, "POST")).status).toBe(403);
    expect((await send(DELETE, "DELETE")).status).toBe(403);
    expect(getBotKeyStatus).not.toHaveBeenCalled();
    expect(issueBotKey).not.toHaveBeenCalled();
    expect(revokeBotKey).not.toHaveBeenCalled();
  });

  it("needs a CSRF token to write", async () => {
    csrfValid = false;
    expect((await send(POST, "POST")).status).toBe(403);
    expect((await send(DELETE, "DELETE")).status).toBe(403);
  });

  it("creates, reports and revokes a key as the signed-in super admin", async () => {
    expect(await (await send(POST, "POST")).json()).toEqual({
      key: "hetu_bot_new",
    });
    expect(issueBotKey).toHaveBeenCalledWith(ID, "jwt");
    expect(await (await get()).json()).toEqual({ status: null });
    expect((await send(DELETE, "DELETE")).status).toBe(200);
    expect(revokeBotKey).toHaveBeenCalledWith(ID, "jwt");
  });

  it("rejects invalid ids and passes on refusals", async () => {
    expect((await get("x")).status).toBe(400);
    expect((await send(POST, "POST", { user_id: "x" })).status).toBe(400);
    vi.mocked(issueBotKey).mockRejectedValue(
      new SongVersionError("只能给机器人账号生成密钥", 409),
    );
    expect((await send(POST, "POST")).status).toBe(409);
  });
});
