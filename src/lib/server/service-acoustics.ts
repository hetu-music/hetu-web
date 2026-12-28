import { getServiceClient, TABLES } from "@/lib/db/supabase-server";
import type { SongAcoustics, SongKey } from "@/lib/types";

interface AnalysisRow {
  bpm: number | null;
  key_do: string | null;
  key_mode: SongKey["mode"];
  vocal_low_midi: number | null;
  vocal_high_midi: number | null;
  vocal_low_at: number | null;
  vocal_high_at: number | null;
  energy_curve: number[] | null;
}

interface KeyChangeRow {
  start_at: number;
  key_do: string;
  key_mode: SongKey["mode"];
}

/**
 * Tempo, keys, vocal range and energy curve of a live song (see docs/AUDIO.md).
 * Null when the song has not been measured, or when the read fails: the page should not go down
 * with this section.
 */
export async function getSongAcoustics(
  songId: number,
): Promise<SongAcoustics | null> {
  const db = getServiceClient();
  if (!db) return null;
  const [analysis, changes] = await Promise.all([
    db
      .from(TABLES.PUBLISHED_SONG_AUDIO_ANALYSIS)
      .select(
        "bpm, key_do, key_mode, vocal_low_midi, vocal_high_midi, vocal_low_at, vocal_high_at, energy_curve",
      )
      .eq("song_id", songId)
      .maybeSingle(),
    db
      .from(TABLES.PUBLISHED_SONG_KEY_CHANGES)
      .select("start_at, key_do, key_mode")
      .eq("song_id", songId)
      .order("start_at"),
  ]);
  const error = analysis.error ?? changes.error;
  if (error) {
    console.error("[getSongAcoustics]", error);
    return null;
  }
  const row = analysis.data as AnalysisRow | null;
  if (!row) return null;

  const keys: SongKey[] = row.key_do
    ? [
        { at: 0, tonic: row.key_do, mode: row.key_mode },
        ...((changes.data ?? []) as KeyChangeRow[]).map((c) => ({
          at: Number(c.start_at),
          tonic: c.key_do,
          mode: c.key_mode,
        })),
      ]
    : [];
  const at = (v: number | null) => (v === null ? null : Number(v));
  const result: SongAcoustics = {
    bpm: at(row.bpm),
    keys,
    range:
      row.vocal_low_midi !== null && row.vocal_high_midi !== null
        ? {
            low: { midi: row.vocal_low_midi, at: at(row.vocal_low_at) },
            high: { midi: row.vocal_high_midi, at: at(row.vocal_high_at) },
          }
        : null,
    energy: row.energy_curve ?? [],
  };
  const empty =
    result.bpm === null &&
    keys.length === 0 &&
    !result.range &&
    result.energy.length === 0;
  return empty ? null : result;
}
