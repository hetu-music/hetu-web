/* eslint-disable no-console */
/**
 * Writes measure.py results to song_audio_analysis and song_audio_parts, one song per transaction.
 * Previews by default: tempo, key and range are public as soon as they are written, with no review
 * step, so read the preview first.
 *
 * Machine results are replaced as a whole. Hand corrections live in song_audio_corrections, which
 * this script only reads. Songs already holding this run are skipped, so an interrupted run
 * picks up where it left off.
 *
 * Usage: pnpm audio:write [--apply] [--ids 363,338] [workdir, default samples/.analysis]
 *   --apply  write to the database
 *   --ids    only these songs
 * Needs SUPABASE_URL / SUPABASE_SECRET_API in .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

type Conclusions = {
  bpm: number | null;
  key_start_ms: number[] | null;
  key_do: string[] | null;
  key_mode: ("major" | "minor" | null)[] | null;
  // Missing from the results for duets and songs without vocals
  vocal_low_midi?: number | null;
  vocal_median_midi?: number | null;
  vocal_high_midi?: number | null;
  vocal_low_ms?: number | null;
  vocal_high_ms?: number | null;
};
type Result = Conclusions & {
  song_id: number;
  title: string;
  /** Note count of each part */
  notes: Record<string, number>;
};
type Row = Conclusions & {
  song_id: number;
  analyzer_version: string;
  analyzed_at: string;
};
type Correction = Pick<Conclusions, "bpm" | "key_do" | "vocal_low_midi"> & {
  song_id: number;
};

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { apply: { type: "boolean" }, ids: { type: "string" } },
});
const work = positionals[0] ?? path.join("samples", ".analysis");

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

/** Everything the preview shows, so equal text means equal conclusions */
function show(v: Conclusions): string {
  const keys = v.key_do?.map((k, i) => {
    const at = v.key_start_ms?.[i] ?? 0;
    return `1=${k} ${v.key_mode?.[i] ?? "-"}${at ? ` from ${at / 1000}s` : ""}`;
  });
  return `${v.bpm ?? "-"} BPM, ${keys?.join(", ") ?? "1=-"}, range ${v.vocal_low_midi ?? "-"}..${v.vocal_high_midi ?? "-"}`;
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SECRET_API } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_API)
    throw new Error("Missing SUPABASE_URL / SUPABASE_SECRET_API");
  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_API, {
    auth: { persistSession: false },
  });

  const run = readJson<{
    analyzer_version: string;
    analyzed_at: string;
    songs: Result[];
  }>(path.join(work, "results.json"));
  const ids = args.ids?.split(",").map(Number);
  const picked = run.songs.filter((s) => !ids || ids.includes(s.song_id));
  if (ids && picked.length !== ids.length)
    throw new Error("Some --ids are not in results.json");

  const [rows, fixes] = await Promise.all([
    supabase.from("song_audio_analysis").select("*").overrideTypes<Row[]>(),
    supabase
      .from("song_audio_corrections")
      .select("song_id,bpm,key_do,vocal_low_midi")
      .overrideTypes<Correction[]>(),
  ]);
  if (rows.error) throw rows.error;
  if (fixes.error) throw fixes.error;
  const before = new Map(rows.data.map((r) => [r.song_id, r]));
  const corrected = new Map(fixes.data.map((r) => [r.song_id, r]));

  const isWritten = (id: number) => {
    const old = before.get(id);
    return (
      old?.analyzer_version === run.analyzer_version &&
      Date.parse(old.analyzed_at) === Date.parse(run.analyzed_at)
    );
  };
  const todo = picked.filter((s) => !isWritten(s.song_id));
  console.log(
    `${picked.length} songs, ${todo.length} to write, ${picked.length - todo.length} already hold this run`,
  );
  for (const s of todo) {
    const old = before.get(s.song_id);
    const was = old && show(old);
    const now = show(s);
    console.log(
      `  ${old ? "~" : "+"} #${s.song_id} ${s.title}: ${was && was !== now ? `${was} → ${now}` : now}`,
    );
    console.log(
      `      notes: ${Object.entries(s.notes)
        .filter(([part]) => part !== "mix")
        .map(([part, n]) => `${part} ${n}`)
        .join(", ")}`,
    );
    const fix = corrected.get(s.song_id);
    const kept = [
      fix?.bpm != null && "tempo",
      fix?.key_do != null && "key",
      fix?.vocal_low_midi != null && "range",
    ].filter(Boolean);
    if (kept.length)
      console.log(`      corrected by hand, stays as is: ${kept.join(", ")}`);
  }

  if (!args.apply) {
    console.log("\nPreview only, nothing written. Add --apply to write");
    return;
  }
  let failed = 0;
  for (const { title, notes: _, ...song } of todo) {
    const { error } = await supabase.rpc("replace_song_audio", {
      p_analysis: {
        ...song,
        analyzer_version: run.analyzer_version,
        analyzed_at: run.analyzed_at,
      },
      p_parts: readJson(path.join(work, "parts", `${song.song_id}.json`)),
    });
    if (error) {
      failed++;
      console.error(`failed #${song.song_id} ${title}: ${error.message}`);
    }
  }
  console.log(`\nWrote ${todo.length - failed} songs, failed ${failed}`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
