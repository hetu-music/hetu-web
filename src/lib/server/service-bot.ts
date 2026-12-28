import "server-only";
import { fetchAll, TABLES } from "@/lib/db/supabase-server";
import { updateSong } from "@/lib/server/service-songs";
import { uploadScoreFile } from "@/lib/server/service-upload";
import {
  SongVersionError,
  userDb,
  type Db,
} from "@/lib/server/service-versions";

/** What the agent needs to look a song up and tell versions apart */
const LOOKUP_FIELDS =
  "id,title,artist,lyricist,composer,album,date,length,nelink,qmlink,kugolink";

export type SongLookup = { id: number; title: string } & Record<
  string,
  unknown
>;

/** Songs with a score in neither the working nor the live version */
export async function listSongsMissingScore(
  accessToken: string,
): Promise<SongLookup[]> {
  const db = userDb(accessToken);
  const [working, live] = await Promise.all([
    fetchAll<SongLookup & { nmn_status: boolean | null }>(
      db,
      TABLES.WORKING_SONGS,
      `${LOOKUP_FIELDS},nmn_status`,
      (q) => q.order("id"),
    ),
    fetchAll<{ id: number }>(db, TABLES.PUBLISHED_SONGS, "id", (q) =>
      q.eq("nmn_status", true).order("id"),
    ),
  ]);
  const liveIds = new Set(live.map((s) => s.id));
  return working
    .filter((s) => s.nmn_status !== true && !liveIds.has(s.id))
    .map(({ nmn_status: _, ...song }) => song);
}

async function hasScore(
  db: Db,
  view: string,
  songId: number,
): Promise<boolean | null> {
  const { data, error } = await db
    .from(view)
    .select("nmn_status")
    .eq("id", songId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return (data as { nmn_status: boolean | null }).nmn_status === true;
}

/**
 * Adds a score to a song that has none: upload the image, then mark it on the draft.
 * Readers see it only after a person publishes the song.
 *
 * nmn_status alone decides whether a song has a score. The image lives at a fixed address
 * outside the versions, so replacing a marked one would change the live page without
 * review: refused if either version is marked. An unmarked image is not shown anywhere
 * and gets overwritten, which also lets a request that failed halfway be sent again.
 */
export async function addScore(
  songId: number,
  image: Buffer,
  accessToken: string,
): Promise<void> {
  const db = userDb(accessToken);
  const [working, live] = await Promise.all([
    hasScore(db, TABLES.WORKING_SONGS, songId),
    hasScore(db, TABLES.PUBLISHED_SONGS, songId),
  ]);
  if (working === null) throw new SongVersionError("歌曲不存在", 404);
  if (working || live) throw new SongVersionError("这首歌已有乐谱", 409);

  const uploaded = await uploadScoreFile(image, String(songId));
  if (!uploaded.success) throw new Error(`score upload: ${uploaded.error}`);

  try {
    await updateSong(songId, { nmn_status: true }, accessToken);
  } catch (e) {
    if (e instanceof SongVersionError && e.status === 409) {
      throw new SongVersionError("歌曲资料刚被改动，请原样重试", 503);
    }
    throw e;
  }
}
