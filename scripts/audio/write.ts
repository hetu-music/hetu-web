/* eslint-disable no-console */
/**
 * Writes measure.py results to song_audio_analysis. Previews by default: rows are public as soon
 * as they are written, with no review step, so read the preview first.
 *
 * Only adds songs that have no row yet. Existing rows may have been corrected by hand, so they are
 * overwritten only when named with --ids.
 *
 * Usage: pnpm audio:write [--apply] [--ids 363,338] [workdir, default samples/.analysis]
 *   --apply  write to the database
 *   --ids    only these songs, overwriting existing rows
 * Needs SUPABASE_URL / SUPABASE_SECRET_API in .env.local.
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const TABLE = "song_audio_analysis";
const FIELDS = ["bpm", "key_do", "key_mode"] as const;

type Values = {
  bpm: number | null;
  key_do: string | null;
  key_mode: "major" | "minor" | null;
};
type Result = Values & {
  song_id: number;
  title: string;
  energy_curve: number[];
};

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { apply: { type: "boolean" }, ids: { type: "string" } },
});
const work = positionals[0] ?? path.join("samples", ".analysis");

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SECRET_API } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_API)
    throw new Error("Missing SUPABASE_URL / SUPABASE_SECRET_API");
  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_API, {
    auth: { persistSession: false },
  });

  const data = readJson<{
    analyzer_version: string;
    analyzed_at: string;
    songs: Result[];
  }>(path.join(work, "results.json"));
  const ids = args.ids?.split(",").map(Number);
  const picked = data.songs.filter((s) => !ids || ids.includes(s.song_id));
  if (ids && picked.length !== ids.length)
    throw new Error("Some --ids are not in results.json");

  const titles = new Map(picked.map((s) => [s.song_id, s.title]));
  const rows = picked.map((s) => ({
    song_id: s.song_id,
    bpm: s.bpm,
    key_do: s.key_do,
    key_mode: s.key_mode,
    // Range is not accurate enough yet (docs/AUDIO.md, section 6), so always store null
    vocal_low_midi: null,
    vocal_median_midi: null,
    vocal_high_midi: null,
    vocal_low_at: null,
    vocal_high_at: null,
    energy_curve: s.energy_curve,
    analyzer_version: data.analyzer_version,
    analyzed_at: data.analyzed_at,
  }));

  const { data: existing, error } = await supabase
    .from(TABLE)
    .select("song_id,bpm,key_do,key_mode,energy_curve,analyzer_version");
  if (error) throw error;
  const before = new Map(existing.map((r) => [r.song_id as number, r]));

  const added = rows.filter((r) => !before.has(r.song_id));
  // Skip rows whose values did not change, so analyzed_at stays as it was
  const changed = rows.filter((r) => {
    const old = before.get(r.song_id);
    return (
      old &&
      (FIELDS.some((f) => old[f] !== r[f]) ||
        old.analyzer_version !== r.analyzer_version ||
        JSON.stringify(old.energy_curve) !== JSON.stringify(r.energy_curve))
    );
  });

  const show = (v: Values) =>
    `${v.bpm ?? "-"} BPM, 1=${v.key_do ?? "-"}, ${v.key_mode ?? "-"}`;
  console.log(
    `${rows.length} songs: ${added.length} new, ${changed.length} changed, ${rows.length - added.length - changed.length} unchanged`,
  );
  for (const r of added)
    console.log(`  + #${r.song_id} ${titles.get(r.song_id)}: ${show(r)}`);
  for (const r of changed) {
    const old = before.get(r.song_id) as unknown as Values;
    const same = FIELDS.every((f) => old[f] === r[f]);
    console.log(
      `  ~ #${r.song_id} ${titles.get(r.song_id)}: ${same ? "only energy curve or version changed" : `${show(old)} → ${show(r)}`}`,
    );
  }

  if (changed.length && !ids)
    console.log(
      "\nChanged songs (~) are skipped. Name them with --ids to overwrite",
    );
  if (!args.apply) {
    console.log("\nPreview only, nothing written. Add --apply to write");
    return;
  }
  const writes = ids ? [...added, ...changed] : added;
  if (writes.length) {
    const { error } = await supabase
      .from(TABLE)
      .upsert(writes, { onConflict: "song_id" });
    if (error) throw error;
  }
  console.log(`\nWrote ${writes.length} songs`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
