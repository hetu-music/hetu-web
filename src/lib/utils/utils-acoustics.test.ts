import { describe, expect, it } from "vitest";
import type { FolioLine } from "@/lib/utils/utils-folio";
import {
  clock,
  energyPath,
  keyAt,
  keyName,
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

describe("energyPath", () => {
  it("spans the full width, with louder higher up", () => {
    expect(energyPath([0, 0, 100, 100])).toBe(
      "M0.0 100.0L333.3 75.0L666.7 25.0L1000.0 0.0",
    );
    expect(energyPath([50])).toBe("");
  });
});
