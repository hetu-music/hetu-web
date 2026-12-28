import { describe, expect, it } from "vitest";
import type { FolioLine } from "@/lib/utils/utils-folio";
import {
  clock,
  keyAt,
  keyName,
  layoutScroll,
  lineIndexAt,
  modeTonic,
  noteName,
  octaveSpan,
} from "./utils-acoustics";

const line = (time: number | null): FolioLine => ({
  time,
  text: "x",
  stanzaStart: false,
});

describe("names", () => {
  it("prints accidentals before the letter", () => {
    expect(["C", "Ab", "F#"].map(keyName)).toEqual(["C", "♭A", "♯F"]);
  });
  it("spells notes with the accidentals of the key", () => {
    expect(noteName(60)).toBe("C4");
    expect(noteName(70, "Bb")).toBe("♭B4");
    expect(noteName(70, "B")).toBe("♯A4");
    expect(noteName(59, "Bb")).toBe("B3");
  });
  it("names a minor key after degree 6", () => {
    expect(modeTonic("Bb", "major")).toBe("♭B");
    expect(modeTonic("D", "minor")).toBe("B");
    expect(modeTonic("A", "minor")).toBe("♯F");
    expect(modeTonic("Db", "minor")).toBe("♭B");
  });
  it("formats seconds as m:ss", () => {
    expect([0, 59.9, 191.2].map(clock)).toEqual(["0:00", "0:59", "3:11"]);
  });
});

describe("octaveSpan", () => {
  it.each([
    [8, null],
    [10, { kind: "under", octaves: 1 }],
    [12, { kind: "exact", octaves: 1 }],
    [15, { kind: "over", octaves: 1 }],
    [19, { kind: "half", octaves: 1 }],
    [21, { kind: "under", octaves: 2 }],
    [24, { kind: "exact", octaves: 2 }],
    [31, { kind: "half", octaves: 2 }],
  ])("%i semitones", (semitones, expected) => {
    expect(octaveSpan(semitones)).toEqual(expected);
  });
});

describe("lineIndexAt", () => {
  const lines = [line(null), line(10), line(15), line(60)];
  it("finds the line being sung", () => {
    expect(lineIndexAt(lines, 12)).toBe(1);
    expect(lineIndexAt(lines, 16)).toBe(2);
  });
  it("gives a note just before a timestamp to the line that follows", () => {
    expect(lineIndexAt(lines, 14.8)).toBe(2);
    expect(lineIndexAt(lines, 14.6)).toBe(1);
  });
  it("finds nothing before the first line or in an interlude", () => {
    expect(lineIndexAt(lines, 5)).toBe(-1);
    expect(lineIndexAt(lines, 40)).toBe(-1);
    expect(lineIndexAt([line(null)], 5)).toBe(-1);
  });
});

describe("keyAt", () => {
  it("returns the key in force", () => {
    const keys = [
      { at: 0, tonic: "F", mode: null },
      { at: 36.5, tonic: "Ab", mode: null },
    ];
    expect(keyAt(keys, 36)?.tonic).toBe("F");
    expect(keyAt(keys, 36.5)?.tonic).toBe("Ab");
    expect(keyAt([], 3)).toBeNull();
  });
});

describe("layoutScroll", () => {
  const energy = [0, 0, 0, 50, 50, 100, 100, 100, 100, 100];
  const none = { high: -1, low: -1 };

  it("keeps columns in order, apart, and inside the scroll", () => {
    // Everything crowded into the last seconds
    const lines = Array.from({ length: 80 }, (_, i) => line(90 + i * 0.1));
    const { width, columns } = layoutScroll(lines, energy, 100, none);
    expect(columns).toHaveLength(80);
    expect(columns[0].x).toBeGreaterThan(0);
    expect(columns[79].x).toBeLessThan(width);
    for (let i = 1; i < 80; i++)
      expect(columns[i].x - columns[i - 1].x).toBeGreaterThanOrEqual(15.99);
  });
  it("places a lone line by its time and hangs louder ones higher", () => {
    const { width, columns } = layoutScroll(
      [line(0), line(50), line(95)],
      energy,
      100,
      { high: 2, low: 0 },
    );
    expect(columns[1].x).toBeCloseTo(width / 2 + 8);
    expect(columns[2].y).toBeLessThan(columns[0].y);
    expect(columns.map((c) => c.mark)).toEqual(["low", null, "high"]);
  });
  it("grows to fit a long line", () => {
    const long = { ...line(50), text: "字".repeat(30) };
    const { height, columns } = layoutScroll([long], energy, 100, none);
    expect(height).toBeGreaterThan(columns[0].y + 30 * 13);
  });
  it("skips lines without a time", () => {
    expect(layoutScroll([line(null)], energy, 100, none).columns).toEqual([]);
  });
});
