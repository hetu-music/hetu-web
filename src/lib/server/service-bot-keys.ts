import "server-only";
import crypto from "crypto";
import { getServiceClient, TABLES } from "@/lib/db/supabase-server";
import { fromRpcError, userDb } from "@/lib/server/service-versions";
import type { BotKeyStatus } from "@/lib/types";

/** Keys for /api/bot/*, one per bot account (docs/BOT.md). Only the SHA-256 is stored. */

/** The fixed prefix makes a leaked key easy to recognise and to scan for */
const KEY_PATTERN = /^hetu_bot_[A-Za-z0-9_-]{43}$/;

function hashKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex");
}

function serviceDb() {
  const db = getServiceClient();
  if (!db) throw new Error("Supabase client unavailable");
  return db;
}

/** Creates or replaces an account's key and returns it. This is the only time it is readable */
export async function issueBotKey(
  userId: string,
  accessToken: string,
): Promise<string> {
  const key = `hetu_bot_${crypto.randomBytes(32).toString("base64url")}`;
  const { error } = await userDb(accessToken).rpc("set_bot_key", {
    p_user_id: userId,
    p_key_hash: hashKey(key),
  });
  if (error) throw fromRpcError(error);
  return key;
}

export async function revokeBotKey(
  userId: string,
  accessToken: string,
): Promise<void> {
  const { error } = await userDb(accessToken).rpc("revoke_bot_key", {
    p_user_id: userId,
  });
  if (error) throw fromRpcError(error);
}

/** Null when the account has no key. Callers must have checked for a super admin */
export async function getBotKeyStatus(
  userId: string,
): Promise<BotKeyStatus | null> {
  const { data, error } = await serviceDb()
    .from(TABLES.BOT_KEYS)
    .select("created_at,last_used_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data as BotKeyStatus | null;
}

/**
 * The bot account a key belongs to, or null. Asked on every request, so revoking the key
 * or changing the account's role takes effect at once.
 */
export async function findBotByKey(key: string): Promise<string | null> {
  if (!KEY_PATTERN.test(key)) return null;
  const { data, error } = await serviceDb()
    .from(TABLES.BOT_KEYS)
    .update({ last_used_at: new Date().toISOString() })
    .eq("key_hash", hashKey(key))
    // Two foreign keys point at users, so the one to follow has to be named
    .select("user_id,user:users!bot_keys_user_id_fkey(role)")
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as {
    user_id: string;
    user: { role: string } | null;
  } | null;
  return row?.user?.role === "bot" ? row.user_id : null;
}
