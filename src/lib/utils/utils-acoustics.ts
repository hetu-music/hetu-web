import type { SongKey } from "@/lib/types";
import type { FolioLine } from "@/lib/utils/utils-folio";

const SHARP = ["C", "♯C", "D", "♯D", "E", "F", "♯F", "G", "♯G", "A", "♯A", "B"];
const FLAT = ["C", "♭D", "D", "♭E", "E", "F", "♭G", "G", "♭A", "A", "♭B", "B"];
/** Keys written with flats; notes in them are spelled the same way */
const FLAT_KEYS = new Set(["Db", "Eb", "F", "Ab", "Bb"]);

/** "Ab" → "♭A", the way Chinese scores print it */
export function keyName(tonic: string): string {
  const accidental = { b: "♭", "#": "♯" }[tonic[1] ?? ""] ?? "";
  return accidental + tonic[0];
}

/** 60 → "C4" */
export function noteName(midi: number, tonic?: string): string {
  const names = tonic && FLAT_KEYS.has(tonic) ? FLAT : SHARP;
  return `${names[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

const TONICS = "C Db D Eb E F F# G Ab A Bb B".split(" ");

/**
 * The note a key is named after. Keys are stored by their "1=", so a minor key is named after
 * degree 6: 1=D in minor is B minor, not D minor.
 */
export function modeTonic(tonic: string, mode: "major" | "minor"): string {
  if (mode === "major") return keyName(tonic);
  const names = FLAT_KEYS.has(tonic) ? FLAT : SHARP;
  return names[(TONICS.indexOf(tonic) + 9) % 12];
}

/** How wide a range is, in words a reader without musical training can follow */
export function octaveSpan(semitones: number): {
  kind: "exact" | "over" | "half" | "under";
  octaves: number;
} | null {
  const whole = Math.floor(semitones / 12);
  const rest = semitones % 12;
  if (rest >= 9) return { kind: "under", octaves: whole + 1 };
  if (whole === 0) return null;
  if (rest === 0) return { kind: "exact", octaves: whole };
  return { kind: rest <= 4 ? "over" : "half", octaves: whole };
}

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A note this close before a line's timestamp is that line's first note: timestamps run late */
const EARLY = 0.25;
/** Past this long after a line starts, the voice has stopped and it is an interlude */
const LINE_MAX = 12;

/** Index of the line being sung at a moment, or -1 */
export function lineIndexAt(
  lines: readonly FolioLine[],
  seconds: number,
): number {
  let found = -1;
  for (let i = 0; i < lines.length; i++) {
    const time = lines[i].time;
    if (time === null) continue;
    if (time > seconds + EARLY) break;
    found = i;
  }
  if (found < 0 || seconds - (lines[found].time ?? 0) > LINE_MAX) return -1;
  return found;
}

/** The key in force at a moment */
export function keyAt(keys: readonly SongKey[], seconds: number) {
  return keys.findLast((k) => k.at <= seconds) ?? null;
}

/**
 * SVG path of the energy curve in a 1000 × 100 box, lightly smoothed: raw values jump with every
 * drum hit and hide the shape of the song.
 */
export function energyPath(values: readonly number[]): string {
  if (values.length < 2) return "";
  const dx = 1000 / (values.length - 1);
  return smooth(values)
    .map(
      (v, i) =>
        `${i ? "L" : "M"}${(i * dx).toFixed(1)} ${(100 - v).toFixed(1)}`,
    )
    .join("");
}

function smooth(values: readonly number[]): number[] {
  return values.map((v, i) => {
    const prev = values[i - 1] ?? v;
    const next = values[i + 1] ?? v;
    return (prev + 2 * v + next) / 4;
  });
}
