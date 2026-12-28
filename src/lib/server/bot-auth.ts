import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { signInForSession } from "@/lib/db/supabase-auth";
import {
  safeCompareSecret,
  serverErrorResponse,
} from "@/lib/server/server-utils";
import { SongVersionError } from "@/lib/server/service-versions";

/**
 * Auth for /api/bot/* (docs/BOT.md).
 *
 * The agent holds BOT_API_KEY, which is only accepted here. It never sees the bot
 * account's password or JWT, so a leaked key cannot reach /api/admin/*.
 * The server signs in as the bot account and writes with that JWT: RLS, the audit log
 * and the "bot cannot publish" checks in the database all still apply.
 */

/** Refuse to run with a guessable key; `openssl rand -hex 32` gives 64 characters */
const MIN_KEY_LENGTH = 32;
/** Sign in again when the cached JWT has less than this left */
const RENEW_BEFORE_MS = 5 * 60 * 1000;

const BEARER_PATTERN = /^Bearer ([A-Za-z0-9-._~+/]+=*)$/;

/** Thrown when the server side is misconfigured or the bot account cannot sign in */
class BotUnavailableError extends Error {}

let session: { accessToken: string; expiresAt: number } | null = null;
let pending: Promise<string> | null = null;

async function signIn(): Promise<string> {
  const email = process.env.BOT_EMAIL;
  const password = process.env.BOT_PASSWORD;
  if (!email || !password) {
    throw new BotUnavailableError("BOT_EMAIL / BOT_PASSWORD not configured");
  }
  const result = await signInForSession(email, password);
  if ("error" in result) {
    throw new BotUnavailableError(`sign-in failed: ${result.error.message}`);
  }
  // Exactly "bot": with an admin account configured by mistake, the key could publish
  if (result.role !== "bot") {
    throw new BotUnavailableError(
      `BOT_EMAIL must be an account with role "bot", got "${result.role}"`,
    );
  }
  session = { accessToken: result.accessToken, expiresAt: result.expiresAt };
  return result.accessToken;
}

async function botAccessToken(): Promise<string> {
  if (session && session.expiresAt - Date.now() > RENEW_BEFORE_MS) {
    return session.accessToken;
  }
  // Concurrent requests share one sign-in
  pending ??= signIn().finally(() => {
    pending = null;
  });
  return pending;
}

function isAuthorized(request: NextRequest): boolean {
  const expected = process.env.BOT_API_KEY;
  if (!expected) return false;
  if (expected.length < MIN_KEY_LENGTH) {
    console.error(
      `[bot-auth] BOT_API_KEY is shorter than ${MIN_KEY_LENGTH} characters, refusing all requests`,
    );
    return false;
  }
  const match = request.headers.get("authorization")?.match(BEARER_PATTERN);
  return safeCompareSecret(match?.[1], expected);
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
    if (!isAuthorized(request)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    try {
      return await handler(request, { accessToken: await botAccessToken() });
    } catch (e) {
      if (e instanceof SongVersionError) {
        return NextResponse.json({ error: e.message }, { status: e.status });
      }
      if (e instanceof BotUnavailableError) {
        return serverErrorResponse(scope, e, "bot 接口暂不可用", 503);
      }
      return serverErrorResponse(scope, e);
    }
  };
}
