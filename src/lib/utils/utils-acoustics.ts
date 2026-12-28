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

/** Width of the scroll at its smallest; long lyrics make it wider rather than tighter */
const SCROLL_WIDTH = 1104;
/** Room one line takes sideways, in px: ordinary lines, and the two set larger */
const COLUMN = 16;
const COLUMN_LARGE = 44;
/** Curve height in px, and how far loud and quiet are apart */
const CURVE_TOP = 8;
const CURVE_RISE = 150;
/** Space between the curve and the first character */
const HANG = 12;
/** Height one character takes, letter spacing included, by font size */
const ADVANCE = 1.15;
/** Room under the two marked lines for the name of the note */
const NOTE_ROOM = 84;

export interface ScrollColumn {
  /** Index into the lyric lines */
  line: number;
  /** Centre of the column, px from the start of the song */
  x: number;
  /** Top of the text, clear of the curve across the whole column */
  y: number;
  /** Font size, px */
  size: number;
  /** 0 quiet, 1 loud, within this song */
  force: number;
  mark: "high" | "low" | null;
}

export interface LyricScroll {
  width: number;
  /** Fits the longest column */
  height: number;
  /** SVG path of the curve, in px */
  path: string;
  columns: ScrollColumn[];
}

/**
 * Sets the whole lyric along the energy curve: one column per line, placed by time and hung from
 * the curve. Neighbours that would touch are pushed apart, so x is close to, not exactly, the time.
 * Distances run from the start of the song; the component draws them right to left.
 */
export function layoutScroll(
  lines: readonly FolioLine[],
  energy: readonly number[],
  duration: number,
  marks: { high: number; low: number },
): LyricScroll {
  const sung = lines.flatMap((l, line) =>
    l.time !== null && l.time < duration ? [{ line, time: l.time }] : [],
  );
  const markOf = (line: number) =>
    line === marks.high ? "high" : line === marks.low ? "low" : null;
  const sizes = sung.map((s) => (markOf(s.line) ? COLUMN_LARGE : COLUMN));
  const width = Math.max(
    SCROLL_WIDTH,
    Math.ceil(sizes.reduce((a, b) => a + b, 0) * 1.08),
  );

  const xs = sung.map((s, i) => (s.time / duration) * width + sizes[i] / 2);
  const gap = (i: number) => (sizes[i - 1] + sizes[i]) / 2;
  for (let i = 1; i < xs.length; i++)
    xs[i] = Math.max(xs[i], xs[i - 1] + gap(i));
  // Pushing may run past the end; walk back from there
  let limit = width;
  for (let i = xs.length - 1; i >= 0; i--) {
    limit -= i === xs.length - 1 ? sizes[i] / 2 : gap(i + 1);
    xs[i] = Math.min(xs[i], limit);
    limit = xs[i];
  }

  const curve = forceCurve(energy);
  const at = (x: number) => {
    const p = Math.min(1, Math.max(0, x / width)) * (curve.length - 1);
    const a = Math.floor(p);
    const b = Math.min(curve.length - 1, a + 1);
    return curve[a] + (curve[b] - curve[a]) * (p - a);
  };
  const top = (force: number) => CURVE_TOP + (1 - force) * CURVE_RISE;

  const columns = sung.map(({ line }, i): ScrollColumn => {
    const x = xs[i];
    const mark = markOf(line);
    // A long marked line at full size would run far below the rest
    const size = !mark ? 13 : lines[line].text.length > 12 ? 18 : 24;
    // On a slope the lower side of the column decides, or the curve would cut through the text
    const lowest = Math.min(at(x - size / 2), at(x), at(x + size / 2));
    return { line, x, y: top(lowest) + HANG, size, force: at(x), mark };
  });

  return {
    width,
    height: Math.ceil(
      Math.max(
        CURVE_TOP + CURVE_RISE,
        ...columns.map(
          (c) =>
            c.y +
            lines[c.line].text.length * c.size * ADVANCE +
            (c.mark ? NOTE_ROOM : 0),
        ),
      ),
    ),
    path: curve
      .map(
        (f, i) =>
          `${i ? "L" : "M"}${((i / (curve.length - 1)) * width).toFixed(1)} ${top(f).toFixed(1)}`,
      )
      .join(""),
    columns,
  };
}

/**
 * Energy as 0-1 within the song. Averaged over some seconds, since raw values jump with every drum
 * hit; stretched between the quiet and loud ends, since most songs sit in a narrow band. The
 * quietest tenth (fade-in, fade-out) shares the bottom, or the rest would be squeezed flat.
 */
function forceCurve(energy: readonly number[]): number[] {
  const REACH = 4;
  const smooth = energy.map((_, i) => {
    let sum = 0;
    let weight = 0;
    for (let d = -REACH; d <= REACH; d++) {
      const v = energy[i + d];
      if (v === undefined) continue;
      const w = REACH + 1 - Math.abs(d);
      sum += v * w;
      weight += w;
    }
    return sum / weight;
  });
  const sorted = [...smooth].sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * 0.1)];
  const high = sorted[sorted.length - 1];
  return smooth.map((v) =>
    high > low ? Math.min(1, Math.max(0, (v - low) / (high - low))) : 0.5,
  );
}
