import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/server/parse-body";
import { withAuth } from "@/lib/server/server-auth";
import { serverErrorResponse } from "@/lib/server/server-utils";
import {
  getBotKeyStatus,
  issueBotKey,
  revokeBotKey,
} from "@/lib/server/service-bot-keys";
import { SongVersionError } from "@/lib/server/service-versions";

/** Keys for /api/bot/* (docs/BOT.md). Super admins only, checked again in the database */

const userId = z.uuid("用户 ID 格式无效");
const BodySchema = z.object({ user_id: userId });

function failed(scope: string, e: unknown) {
  if (e instanceof SongVersionError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  return serverErrorResponse(scope, e);
}

/** Whether an account has a key, never the key itself: GET ?user_id= */
export const GET = withAuth(
  async (request) => {
    const id = userId.safeParse(request.nextUrl.searchParams.get("user_id"));
    if (!id.success) {
      return NextResponse.json({ error: "用户 ID 格式无效" }, { status: 400 });
    }
    try {
      return NextResponse.json({ status: await getBotKeyStatus(id.data) });
    } catch (e) {
      return failed("GET /api/admin/bot-keys", e);
    }
  },
  { requireSuperAdmin: true },
);

/** Create or replace the key: POST { user_id } */
export const POST = withAuth(
  async (request, _user, { accessToken }) => {
    const { data, response } = await parseJsonBody(request, BodySchema);
    if (response) return response;
    try {
      const key = await issueBotKey(data.user_id, accessToken);
      return NextResponse.json({ key });
    } catch (e) {
      return failed("POST /api/admin/bot-keys", e);
    }
  },
  { requireSuperAdmin: true, requireCSRF: true },
);

/** Revoke the key: DELETE { user_id } */
export const DELETE = withAuth(
  async (request, _user, { accessToken }) => {
    const { data, response } = await parseJsonBody(request, BodySchema);
    if (response) return response;
    try {
      await revokeBotKey(data.user_id, accessToken);
      return NextResponse.json({ success: true });
    } catch (e) {
      return failed("DELETE /api/admin/bot-keys", e);
    }
  },
  { requireSuperAdmin: true, requireCSRF: true },
);
