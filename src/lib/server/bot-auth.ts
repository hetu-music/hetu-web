import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { exchangeTokenHash } from "@/lib/db/supabase-auth";
import { getServiceClient } from "@/lib/db/supabase-server";
import { serverErrorResponse } from "@/lib/server/server-utils";
import { findBotByKey } from "@/lib/server/service-bot-keys";
import { SongVersionError } from "@/lib/server/service-versions";

/**
 * Auth for /api/bot/* (docs/BOT.md).
 *
 * The agent holds a key that is only accepted here. It never sees the bot account's
 * password or JWT, so a leaked key cannot reach /api/admin/*.
 * The server opens a session for the account the key belongs to and writes with that JWT:
 * RLS, the audit log and the "bot cannot publish" checks in the database all still apply.
 */

/** Open a new session when the cached JWT has less than this left */
const RENEW_BEFORE_MS = 5 * 60 * 1000;

const BEARER_PATTERN = /^Bearer (\S+)$/;

const sessions = new Map<string, { accessToken: string; expiresAt: number }>();
const pending = new Map<string, Promise<string>>();

/**
 * Signs in as the account without its password: the service role issues a one-time login
 * token (no mail is sent) and exchanges it right away.
 */
async function openSession(userId: string): Promise<string> {
  const admin = getServiceClient()?.auth.admin;
  if (!admin) throw new Error("Supabase client unavailable");
  const { data: found, error: findError } = await admin.getUserById(userId);
  if (findError) throw findError;
  if (!found.user.email) throw new Error(`bot account ${userId} has no email`);
  const { data: link, error: linkError } = await admin.generateLink({
    type: "magiclink",
    email: found.user.email,
  });
  if (linkError) throw linkError;

  const session = await exchangeTokenHash(link.properties.hashed_token);
  // The database checks the role in the JWT, so make sure it is the limited one
  if (session.role !== "bot") {
    throw new Error(`bot account ${userId} got a "${session.role}" session`);
  }
  sessions.set(userId, session);
  return session.accessToken;
}

async function accessTokenFor(userId: string): Promise<string> {
  const cached = sessions.get(userId);
  if (cached && cached.expiresAt - Date.now() > RENEW_BEFORE_MS) {
    return cached.accessToken;
  }
  // Concurrent requests share one sign-in: a new login token voids the previous one
  let opening = pending.get(userId);
  if (!opening) {
    opening = openSession(userId).finally(() => pending.delete(userId));
    pending.set(userId, opening);
  }
  return opening;
}

/**
 * Wraps a /api/bot/* handler. The key is checked before the body is read.
 * Cookies are ignored, so there is no CSRF exposure.
 */
export function withBot(
  scope: string,
  handler: (
    request: NextRequest,
    auth: { accessToken: string },
  ) => Promise<NextResponse>,
) {
  return async (request: NextRequest): Promise<NextResponse> => {
    try {
      const key = request.headers
        .get("authorization")
        ?.match(BEARER_PATTERN)?.[1];
      const userId = key ? await findBotByKey(key) : null;
      if (!userId) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      return await handler(request, {
        accessToken: await accessTokenFor(userId),
      });
    } catch (e) {
      if (e instanceof SongVersionError) {
        return NextResponse.json({ error: e.message }, { status: e.status });
      }
      return serverErrorResponse(scope, e);
    }
  };
}
