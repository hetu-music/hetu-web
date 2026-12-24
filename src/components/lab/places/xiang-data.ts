import type { Place } from "@/lib/places/types";

/**
 * 湘水一卷的次序（/lab/places/xiang）。只记「哪条水、第几站、在哪一岸」，不写坐标：
 * 河形由站点在页面上的实际位置算出（XiangClient）。
 *
 * 湘水北流入洞庭，页面往下就是往南、往上游，所以左边是西岸，右边是东岸，与实地一致。
 */

/** lake：湖里；isle：两水之间；w / e：西岸、东岸 */
export type Bank = "lake" | "w" | "e" | "isle";

export interface XiangStop {
  key: string;
  /** places.id；词里写到、打卡表里还没有的地方为空 */
  placeId: number | null;
  /** 没有 placeId 时的地名 */
  name?: string;
  bank: Bank;
  /** 在支流上：从干流分出一笔，写上支流的名字 */
  via?: string;
  /** 江心的洲：河身在这里分开，露出一块 */
  shoal?: boolean;
  /** 「又见」：别的歌里写到这里的字样 */
  words?: string[];
  /** 含有上面的字、说的却不是这里 */
  not?: string[];
}

export interface XiangReach {
  id: string;
  name: string;
  stops: XiangStop[];
}

export const REACHES: XiangReach[] = [
  {
    id: "yueyang",
    name: "岳阳",
    stops: [
      {
        key: "dongting",
        placeId: 17,
        bank: "lake",
        words: ["洞庭", "巴陵"],
      },
      { key: "zuogong", placeId: 18, bank: "e" },
    ],
  },
  {
    id: "changsha",
    name: "长沙",
    stops: [
      { key: "qiaokou", placeId: 19, bank: "w" },
      { key: "tongguan", placeId: 20, bank: "e" },
      { key: "tansitong", placeId: 29, bank: "e", via: "浏阳河" },
      {
        key: "xiangjiang",
        placeId: 21,
        bank: "w",
        words: ["湘江", "湘水"],
        not: ["三湘水路"],
      },
      { key: "dingwang", placeId: 26, bank: "e" },
      { key: "yuyang", placeId: 22, bank: "w" },
      { key: "dufu", placeId: 24, bank: "e" },
      { key: "yuelu", placeId: 23, bank: "w", words: ["岳麓"] },
      {
        key: "juzizhou",
        placeId: null,
        name: "橘子洲",
        bank: "e",
        shoal: true,
        words: ["橘子洲"],
      },
      { key: "hexi", placeId: 25, bank: "w" },
      { key: "zibei", placeId: 27, bank: "w" },
    ],
  },
  {
    id: "yongzhou",
    name: "永州",
    stops: [{ key: "pingdao", placeId: 28, bank: "isle", words: ["潇湘"] }],
  },
];

export interface AlsoLine {
  songId: number;
  title: string;
  index: number;
  text: string;
}

export type AlsoSeen = Record<string, AlsoLine[]>;

/**
 * 每一站的「又见」：歌词里写到这几个字、又没挂在这一站的歌，每首取头一句。
 * 原型直接在歌词里找字；正式做时改用意象标注（地名），它已经排除了误中。
 */
export function alsoSeen(
  places: Place[],
  lyrics: { id: number; lines: string[] }[],
  titles: Map<number, string>,
  tr: (s: string) => string,
): AlsoSeen {
  const placeById = new Map(places.map((p) => [p.id, p]));
  const out: AlsoSeen = {};
  for (const stop of REACHES.flatMap((r) => r.stops)) {
    const { words, not = [] } = stop;
    if (!words) continue;
    const place = stop.placeId === null ? null : placeById.get(stop.placeId);
    const own = new Set(place?.entries.map((e) => e.songId));
    const found: AlsoLine[] = [];
    for (const song of lyrics) {
      const title = titles.get(song.id);
      if (!title || own.has(song.id)) continue;
      const index = song.lines.findIndex(
        (l) =>
          words.some((w) => l.includes(w)) && !not.some((w) => l.includes(w)),
      );
      if (index < 0) continue;
      found.push({
        songId: song.id,
        title: tr(title),
        index,
        text: tr(song.lines[index]),
      });
    }
    out[stop.key] = found;
  }
  return out;
}
