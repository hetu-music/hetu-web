/**
 * 每回的画面配置与线的状态，都按 story_qjtx.id 索引。
 * 坐标一律是图上的比例（0..1），zoom 为 1 时图刚好铺满屏幕。
 */

export type Cut = "ink" | "hard" | "thread" | "burst" | "dissolve";
export type Air =
  "rain" | "snow" | "embers" | "petals" | "fireflies" | "mist" | "dust";

export type Cam = readonly [x: number, y: number, zoom: number];

export interface SceneConfig {
  cut: Cut;
  air: Air;
  density: number;
  /** 三个机位：晕开前、回目、读完。窄屏图只看得到一小条，单独给，走横摇 */
  wide: readonly [Cam, Cam, Cam];
  narrow: readonly [Cam, Cam, Cam];
  /** 正文在哪边、竖排还是横排、什么颜色；scrim 是衬在正文后的底色与浓度 */
  side: "left" | "right" | "center";
  vertical: boolean;
  ink?: string;
  scrim: readonly [r: number, g: number, b: number, amount: number];
  /** 正文分段，[起, 止] 为 detail_body 的下标 */
  stanzas: readonly (readonly [number, number])[];
}

export const SCENES: Record<string, SceneConfig> = {
  "4": {
    cut: "ink",
    air: "rain",
    density: 1,
    wide: [
      [0.5, 0.4, 1.3],
      [0.5, 0.45, 1.06],
      [0.44, 0.42, 1.3],
    ],
    narrow: [
      [0.5, 0.5, 1.1],
      [0.5, 0.5, 1.02],
      [0.36, 0.5, 1.12],
    ],
    side: "right",
    vertical: false,
    scrim: [12, 22, 20, 0.62],
    stanzas: [
      [0, 1],
      [2, 5],
      [6, 7],
    ],
  },
  "9": {
    cut: "ink",
    air: "petals",
    density: 1,
    wide: [
      [0.5, 0.5, 1.25],
      [0.56, 0.45, 1.14],
      [0.66, 0.4, 1.4],
    ],
    narrow: [
      [0.24, 0.5, 1.05],
      [0.24, 0.5, 1.02],
      [0.74, 0.5, 1.05],
    ],
    side: "left",
    vertical: true,
    scrim: [78, 8, 14, 0.78],
    stanzas: [
      [0, 2],
      [3, 4],
      [5, 6],
      [7, 8],
      [9, 9],
    ],
  },
  "22": {
    cut: "ink",
    air: "snow",
    density: 1.2,
    wide: [
      [0.5, 0.5, 1.3],
      [0.5, 0.45, 1.06],
      [0.62, 0.4, 1.3],
    ],
    narrow: [
      [0.3, 0.5, 1.05],
      [0.35, 0.5, 1.02],
      [0.72, 0.5, 1.08],
    ],
    side: "right",
    vertical: true,
    scrim: [16, 15, 30, 0.66],
    stanzas: [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [8, 10],
      [11, 13],
      [14, 16],
      [17, 19],
    ],
  },
  "23": {
    cut: "hard",
    air: "embers",
    density: 1,
    wide: [
      [0.68, 0.36, 1.9],
      [0.55, 0.45, 1.1],
      [0.46, 0.4, 1.25],
    ],
    narrow: [
      [0.72, 0.5, 1.3],
      [0.72, 0.5, 1.02],
      [0.6, 0.5, 1.06],
    ],
    side: "left",
    vertical: false,
    scrim: [18, 3, 4, 0.72],
    stanzas: [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [8, 10],
      [11, 11],
    ],
  },
  "26": {
    cut: "burst",
    air: "fireflies",
    density: 1,
    wide: [
      [0.78, 0.45, 1.7],
      [0.5, 0.45, 1.05],
      [0.6, 0.42, 1.25],
    ],
    narrow: [
      [0.78, 0.5, 1.2],
      [0.76, 0.5, 1.02],
      [0.5, 0.45, 1.06],
    ],
    side: "left",
    vertical: true,
    scrim: [5, 18, 26, 0.66],
    stanzas: [
      [0, 2],
      [3, 4],
      [5, 6],
      [7, 8],
      [9, 9],
      [10, 11],
    ],
  },
  "28": {
    cut: "ink",
    air: "dust",
    density: 1,
    wide: [
      [0.49, 0.5, 2.2],
      [0.5, 0.5, 1.05],
      [0.6, 0.42, 1.3],
    ],
    narrow: [
      [0.42, 0.5, 1.3],
      [0.4, 0.5, 1.02],
      [0.6, 0.5, 1.05],
    ],
    side: "right",
    vertical: true,
    scrim: [20, 15, 13, 0.76],
    stanzas: [
      [0, 1],
      [2, 5],
      [6, 7],
      [8, 9],
      [10, 11],
    ],
  },
  "31": {
    cut: "thread",
    air: "snow",
    density: 1,
    wide: [
      [0.5, 0.5, 1.02],
      [0.5, 0.5, 1.04],
      [0.6, 0.38, 1.5],
    ],
    narrow: [
      [0.45, 0.5, 1.02],
      [0.5, 0.5, 1.02],
      [0.72, 0.5, 1.12],
    ],
    side: "left",
    vertical: false,
    scrim: [12, 14, 23, 0.7],
    stanzas: [
      [0, 2],
      [3, 5],
      [6, 8],
      [9, 11],
      [12, 15],
    ],
  },
  "32": {
    cut: "dissolve",
    air: "snow",
    density: 1.4,
    wide: [
      [0.6, 0.5, 1.2],
      [0.5, 0.5, 1.04],
      [0.55, 0.4, 1.22],
    ],
    narrow: [
      [0.6, 0.5, 1.08],
      [0.68, 0.5, 1.02],
      [0.42, 0.4, 1.06],
    ],
    side: "left",
    vertical: true,
    ink: "#1f282d",
    scrim: [219, 229, 233, 0.62],
    stanzas: [
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 5],
    ],
  },
  "38": {
    cut: "dissolve",
    air: "mist",
    density: 1,
    wide: [
      [0.7, 0.3, 1.5],
      [0.5, 0.5, 1.04],
      [0.56, 0.42, 1.2],
    ],
    narrow: [
      [0.74, 0.4, 1.2],
      [0.74, 0.5, 1.02],
      [0.62, 0.5, 1.06],
    ],
    side: "left",
    vertical: false,
    scrim: [4, 12, 22, 0.5],
    stanzas: [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 6],
      [7, 7],
    ],
  },
  "39": {
    cut: "ink",
    air: "petals",
    density: 0.6,
    wide: [
      [0.59, 0.45, 2],
      [0.5, 0.5, 1.04],
      [0.42, 0.45, 1.25],
    ],
    narrow: [
      [0.6, 0.45, 1.3],
      [0.6, 0.5, 1.02],
      [0.36, 0.5, 1.06],
    ],
    side: "right",
    vertical: true,
    ink: "#3a1c17",
    scrim: [240, 230, 204, 0.86],
    stanzas: [
      [0, 1],
      [2, 4],
      [5, 5],
      [6, 6],
    ],
  },
  "40": {
    cut: "dissolve",
    air: "snow",
    density: 1.6,
    wide: [
      [0.38, 0.5, 1.3],
      [0.5, 0.5, 1.04],
      [0.54, 0.5, 1.14],
    ],
    narrow: [
      [0.2, 0.5, 1.02],
      [0.38, 0.5, 1.02],
      [0.55, 0.5, 1.02],
    ],
    side: "right",
    vertical: true,
    scrim: [14, 19, 26, 0.6],
    stanzas: [[0, 2]],
  },
};

/** #31 画中那根红线的走向 */
export const THREAD: readonly (readonly [number, number])[] = [
  [0.391, 0],
  [0.356, 0.038],
  [0.327, 0.091],
  [0.305, 0.156],
  [0.294, 0.215],
  [0.295, 0.269],
  [0.303, 0.328],
  [0.319, 0.377],
  [0.343, 0.414],
  [0.372, 0.444],
  [0.404, 0.467],
  [0.443, 0.487],
  [0.491, 0.503],
  [0.539, 0.51],
  [0.584, 0.508],
  [0.604, 0.506],
];

/** 线走到第几条事件时是什么样子：宽（像素）、墨→朱、浓淡、颤动。没写的沿用上一条 */
export const LINE: Record<string, readonly [number, number, number, number]> = {
  "1": [1.1, 0, 0.6, 0],
  "4": [1.4, 0, 0.75, 0],
  "8": [1.1, 0, 0.6, 0],
  "9": [2, 1, 0.95, 0],
  "12": [2.6, 1, 1, 0],
  "14": [3.2, 1, 1, 0],
  "15": [3.8, 1, 1, 0],
  "16": [3.2, 1, 1, 0.3],
  "17": [4.8, 1, 1, 0],
  "19": [7, 1, 1, 0],
  "21": [6, 1, 1, 0.12],
  "22": [5.4, 1, 1, 0.4],
  "23": [4.6, 1, 1, 0.7],
  "25": [3.8, 1, 1, 1],
  "26": [3.4, 1, 1, 1],
  "27": [0.9, 0.15, 0.5, 0],
  "30": [1, 0.35, 0.6, 0],
  "31": [2, 1, 1, 0],
  "32": [1.6, 0.8, 0.9, 0],
  "34": [1.2, 0.4, 0.7, 0],
  "37": [1, 0.2, 0.6, 0],
  "38": [1, 0.2, 0.6, 0],
  "39": [1.4, 0.7, 0.8, 0],
  "40": [1.6, 1, 0.9, 0],
};

/** 每条小事件前留多少空（vh）：入宫之后一条紧过一条，城陷之后慢下来 */
export function gapBefore(id: number): number {
  if (id >= 10 && id <= 21) return Math.max(16, 44 - (id - 10) * 3);
  if (id === 24 || id === 25) return 14;
  if (id >= 27 && id <= 31) return 52;
  return 34;
}
