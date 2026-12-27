import { DATA, type Passage } from "./content";

const NOTE_NAMES = "C C# D D# E F F# G G# A Bb B".split(" ");

export function noteName(midi: number): string {
  const n = Math.round(midi);
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}

export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 第几小节，从 1 起；开头的空白算第 1 小节 */
export function barAt(time: number): number {
  return Math.max(1, Math.floor((time - DATA.barOffset) / DATA.barSeconds) + 1);
}

export const barStart = (bar: number) =>
  DATA.barOffset + (bar - 1) * DATA.barSeconds;

export const passageStart = (p: Passage) => (p.bar === 1 ? 0 : barStart(p.bar));
export const passageEnd = (p: Passage) =>
  Math.min(DATA.duration, barStart(p.bar + p.bars));

/** 相邻两点跨度超过这么多半音就断开：那是换气或另起一句，不是滑音 */
const BREAK_AT = 5;

/** 音高线：横向按时间铺满 width，无声处断开 */
export function contourPath(
  values: readonly (number | null)[],
  width: number,
  y: (midi: number) => number,
): string {
  let d = "";
  let prev: number | null = null;
  const dx = width / Math.max(1, values.length - 1);
  values.forEach((v, i) => {
    if (v !== null) {
      const pen = prev === null || Math.abs(v - prev) > BREAK_AT ? "M" : "L";
      d += `${pen}${(i * dx).toFixed(1)} ${y(v).toFixed(1)}`;
    }
    prev = v;
  });
  return d;
}

/** 音量起伏：以中线为轴上下对称 */
export function ribbonPath(values: readonly number[], width: number): string {
  const dx = width / (values.length - 1);
  const at = (v: number, i: number, sign: number) =>
    `${(i * dx).toFixed(1)} ${(50 - sign * v * 46).toFixed(1)}`;
  const top = values.map((v, i) => at(v, i, 1));
  const bottom = values.map((v, i) => at(v, i, -1)).reverse();
  return `M${[...top, ...bottom].join("L")}Z`;
}
