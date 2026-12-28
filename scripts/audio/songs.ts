/* eslint-disable no-console */
/**
 * Prepares audio analysis: pairs published songs with local audio files and writes
 * <workdir>/songs.json for extract.py. Only reads the database. Pairing reuses the Navidrome
 * sync rules (planSync); uncertain matches are listed, never guessed.
 *
 * Usage: pnpm audio:songs [audio dir, default samples] [workdir, default samples/.analysis]
 * Needs SUPABASE_URL / SUPABASE_SECRET_API in .env.local, and ffprobe.
 */
import { createClient } from "@supabase/supabase-js";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { loadSyncState } from "../../src/lib/navidrome/store";
import { planSync, type NavSong } from "../../src/lib/navidrome/sync";

const run = promisify(execFile);
const [root = "samples", work = path.join("samples", ".analysis")] =
  process.argv.slice(2);

/** "3/12" → 3 */
const leading = (v?: string) => (v ? parseInt(v, 10) || undefined : undefined);

async function probe(file: string): Promise<NavSong> {
  const { stdout } = await run("ffprobe", [
    ...["-v", "error", "-of", "json"],
    ...["-show_entries", "format=duration:format_tags"],
    file,
  ]);
  const { duration, tags = {} } = JSON.parse(stdout).format as {
    duration: string;
    tags?: Record<string, string>;
  };
  // flac tag names are upper case, mp3 ones lower case
  const tag = Object.fromEntries(
    Object.entries(tags).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    id: file,
    title: tag.title ?? path.parse(file).name,
    album: tag.album,
    discNumber: leading(tag.disc),
    track: leading(tag.track),
    duration: Number(duration),
  };
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SECRET_API } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SECRET_API)
    throw new Error("Missing SUPABASE_URL / SUPABASE_SECRET_API");
  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_API, {
    auth: { persistSession: false },
  });

  const paths = fs
    .readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(flac|mp3|m4a|wav|ape|ogg)$/i.test(f))
    .map((f) => path.resolve(root, f));
  const files: NavSong[] = [];
  for (let i = 0; i < paths.length; i += 8)
    files.push(...(await Promise.all(paths.slice(i, i + 8).map(probe))));

  const { songs } = await loadSyncState(supabase);
  const plan = planSync(songs, files, []);

  const { data, error } = await supabase
    .from("published_songs")
    .select("id,artist,lyrics")
    .limit(songs.length);
  if (error) throw error;
  if (data.length !== songs.length)
    throw new Error(
      `Got lyrics for ${data.length} songs, expected ${songs.length}`,
    );
  const detail = new Map(data.map((d) => [d.id as number, d]));

  const out = plan.upserts.map(({ song, nav }) => {
    const { artist, lyrics } = detail.get(song.id) ?? {};
    return {
      id: song.id,
      title: song.title,
      file: nav.id,
      duration: nav.duration,
      solo: artist?.length === 1 && artist[0] === "河图",
      lyrics,
    };
  });
  out.sort((a, b) => b.id - a.id);
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, "songs.json"), JSON.stringify(out));

  console.log(`${files.length} audio files, ${songs.length} published songs`);
  console.log(
    `Paired ${out.length}, written to ${path.join(work, "songs.json")}`,
  );
  const loose = plan.upserts.filter((u) => u.loose);
  if (loose.length) {
    console.log(`\nPaired by duration, titles differ (${loose.length}):`);
    for (const { song, nav } of loose)
      console.log(`  #${song.id} ${song.title} ← ${path.basename(nav.id)}`);
  }
  if (plan.review.length) {
    console.log(`\nUncertain, not paired (${plan.review.length}):`);
    for (const { song, reason, candidates } of plan.review)
      console.log(
        `  #${song.id} ${song.title} (${song.length ?? "?"}s) ${reason}: ${candidates
          .map((c) => `${path.basename(c.id)} ${Math.round(c.duration ?? 0)}s`)
          .join("; ")}`,
      );
  }
  if (plan.missing.length)
    console.log(
      `\nNo audio (${plan.missing.length}): ${plan.missing.map((s) => s.title).join(", ")}`,
    );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
