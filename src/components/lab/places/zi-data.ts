import type { Place } from "@/lib/places/types";

/**
 * 字图（/lab/places/zi）的数据：地名只记经纬度，字号由写到它的歌算出，河只记真实走向。
 * 原型里经纬度写在这里；正式做时地点的用 places.lat / lng。河道是按沿岸城市描的，精度只够看形状。
 */

export type LatLng = [lat: number, lng: number];

interface SpotDef {
  name: string;
  at: LatLng;
  /** 一片地方而不是一处：字拉开，写得淡 */
  area?: boolean;
  /** 歌词里的写法 */
  words?: string[];
  /** 并到这里的 places.id */
  places?: number[];
}

const SPOTS: SpotDef[] = [
  { name: "长安", at: [34.3, 108.9], words: ["长安"], places: [8] },
  { name: "江南", at: [29.6, 118.2], area: true, words: ["江南"] },
  { name: "洛阳", at: [34.65, 112.4], words: ["洛阳", "洛邑"], places: [7] },
  { name: "金陵", at: [32.05, 118.8], words: ["金陵", "秣陵"], places: [11] },
  { name: "赤壁", at: [30.45, 114.9], words: ["赤壁"], places: [12] },
  {
    name: "潇湘",
    at: [26.3, 111.4],
    area: true,
    words: ["潇湘", "三湘"],
    places: [28],
  },
  { name: "南国", at: [23.6, 113.6], area: true, words: ["南国"] },
  { name: "洞庭", at: [29.3, 112.6], words: ["洞庭", "巴陵"], places: [17] },
  {
    name: "杭州",
    at: [30.25, 120.2],
    words: ["杭州", "西湖"],
    places: [40, 41, 42],
  },
  { name: "燕京", at: [39.9, 116.4], places: [1, 2, 3] },
  {
    name: "长沙",
    at: [28.2, 113.0],
    words: ["潭州", "岳麓", "橘子洲"],
    places: [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 29],
  },
  {
    name: "沅陵",
    at: [28.45, 110.4],
    places: [30, 31, 32, 33, 34, 35, 36, 37, 38, 39],
  },
  {
    name: "虔州",
    at: [25.85, 114.95],
    words: ["虔州", "虔城", "南赣"],
    places: [14, 15, 16],
  },
  { name: "敦煌", at: [40.1, 94.7], places: [45] },
  { name: "拉萨", at: [29.65, 91.1], words: ["拉萨"], places: [44] },
  { name: "长白", at: [42.0, 128.0], words: ["长白"], places: [43] },
  { name: "蓬莱", at: [37.8, 120.75], words: ["蓬莱"], places: [4] },
  { name: "黄浦", at: [31.2, 121.5], words: ["黄浦江"], places: [9] },
  { name: "宝塔镇", at: [33.4, 120.1], places: [5] },
  { name: "徐州", at: [34.25, 117.2], words: ["彭城", "下邳"], places: [6] },
  { name: "滁州", at: [32.3, 118.3], words: ["滁州"], places: [10] },
  { name: "江阳", at: [28.9, 105.4], words: ["江阳", "泸州"], places: [13] },
  { name: "汴州", at: [34.8, 114.35], words: ["汴州"] },
  { name: "扬州", at: [32.4, 119.4], words: ["扬州"] },
  { name: "凉州", at: [37.9, 102.6], words: ["凉州"] },
  { name: "琅琊", at: [35.6, 119.4], words: ["琅琊"] },
  { name: "兰陵", at: [34.85, 118.0], words: ["兰陵"] },
  { name: "青州", at: [36.7, 118.5], words: ["青州"] },
  { name: "涿鹿", at: [40.4, 115.2], words: ["涿鹿"] },
  { name: "长坂", at: [30.8, 111.8], words: ["长坂坡"] },
];

export interface ZiVerse {
  songId: number;
  title: string;
  index: number;
  text: string;
}

export interface ZiSpot {
  name: string;
  at: LatLng;
  area: boolean;
  /** 歌数，文宣与商业折算 */
  weight: number;
  verses: ZiVerse[];
  /** 接在词句后面的几句，河太长时用来续 */
  more: ZiVerse[];
}

/** 「联合出品：某某」：不是词，也不能算写到了那里 */
const CREDIT = /^(?![男女合]+[：:])[^：:（(]{2,10}[：:]/;
/** 混在正文里的说明行：「联合出品：……」 */
const NOT_VERSE = /[：:（(]/;

/** 与测验同理：定制曲不排除，只减分量 */
const PROMO = 0.3;

export function buildSpots(
  places: Place[],
  lyrics: { id: number; lines: string[] }[],
  songs: Map<number, { title: string; type: string[] | null }>,
  tr: (s: string) => string,
): ZiSpot[] {
  const placeById = new Map(places.map((p) => [p.id, p]));
  const linesOf = new Map(lyrics.map((l) => [l.id, l.lines]));
  return SPOTS.flatMap((def) => {
    const hits = new Map<number, number>();
    for (const id of def.places ?? []) {
      for (const e of placeById.get(id)?.entries ?? []) {
        if (!hits.has(e.songId)) hits.set(e.songId, e.verses[0]?.index ?? -1);
      }
    }
    for (const song of def.words ? lyrics : []) {
      const i = song.lines.findIndex(
        (l) => !CREDIT.test(l) && def.words?.some((w) => l.includes(w)),
      );
      if (i >= 0 && !hits.has(song.id)) hits.set(song.id, i);
    }
    let weight = 0;
    const verses: ZiVerse[] = [];
    const more: ZiVerse[] = [];
    for (const [songId, index] of hits) {
      const song = songs.get(songId);
      if (!song) continue;
      weight += song.type?.some((t) => t === "文宣" || t === "商业")
        ? PROMO
        : 1;
      const lines = linesOf.get(songId) ?? [];
      const take = (i: number) => ({
        songId,
        title: tr(song.title),
        index: i,
        // 对唱标记不是词
        text: tr(lines[i].replace(/^[男女合]+[：:]/, "")),
      });
      if (index >= 0 && lines[index]) verses.push(take(index));
      for (let k = 1; k <= 8; k++)
        if (index >= 0 && lines[index + k] && !NOT_VERSE.test(lines[index + k]))
          more.push(take(index + k));
    }
    if (weight === 0) return [];
    return [
      {
        name: tr(def.name),
        at: def.at,
        area: def.area ?? false,
        weight,
        verses,
        more,
      },
    ];
  });
}

export interface ZiRiver {
  id: string;
  /** 从源头到河口 */
  course: LatLng[];
  /** 河口处并排几行字；源头总是一行 */
  lanes: number;
  /** 由北往南写，字才是从上往下读的 */
  reverse?: boolean;
  minor?: boolean;
}

export const RIVERS: ZiRiver[] = [
  {
    id: "jiang",
    lanes: 7,
    course: [
      [33.0, 97.0],
      [31.8, 98.5],
      [30.0, 99.1],
      [28.2, 99.3],
      [26.9, 100.0],
      [27.4, 100.5],
      [26.2, 100.8],
      [26.6, 101.8],
      [26.5, 103.0],
      [27.7, 103.7],
      [28.7, 104.6],
      [28.9, 105.4],
      [29.6, 106.6],
      [30.3, 107.8],
      [30.85, 108.4],
      [31.05, 109.9],
      [30.7, 111.3],
      [30.3, 112.2],
      [29.65, 112.9],
      [29.45, 113.2],
      [30.0, 113.9],
      [30.55, 114.3],
      [30.2, 115.1],
      [29.75, 116.0],
      [30.5, 117.0],
      [31.3, 118.3],
      [32.1, 118.75],
      [32.2, 119.5],
      [31.95, 120.4],
      [31.5, 121.6],
      [31.2, 123.2],
    ],
  },
  {
    id: "he",
    lanes: 5,
    course: [
      [34.9, 98.2],
      [33.8, 100.0],
      [33.5, 101.9],
      [34.6, 100.8],
      [36.1, 101.6],
      [36.0, 103.8],
      [37.5, 105.2],
      [38.5, 106.3],
      [39.8, 106.8],
      [40.8, 107.7],
      [40.6, 109.9],
      [40.1, 111.2],
      [38.9, 111.0],
      [37.5, 110.7],
      [36.1, 110.4],
      [34.65, 110.3],
      [34.8, 111.3],
      [34.9, 112.6],
      [34.9, 113.7],
      [34.95, 114.6],
      [35.5, 115.5],
      [36.2, 116.2],
      [36.75, 117.0],
      [37.4, 118.2],
      [37.9, 119.8],
    ],
  },
  {
    id: "wei",
    lanes: 1,
    minor: true,
    course: [
      [34.9, 104.4],
      [34.5, 105.9],
      [34.35, 107.2],
      [34.3, 108.9],
      [34.6, 110.2],
    ],
  },
  {
    id: "han",
    lanes: 2,
    minor: true,
    course: [
      [33.1, 106.6],
      [32.8, 109.0],
      [32.6, 110.8],
      [32.0, 112.1],
      [31.1, 112.7],
      [30.6, 114.2],
    ],
  },
  {
    id: "huai",
    lanes: 1,
    minor: true,
    course: [
      [32.4, 113.4],
      [32.4, 115.0],
      [32.7, 116.6],
      [33.1, 117.8],
      [33.3, 118.8],
      [33.9, 120.2],
    ],
  },
  {
    id: "xiang",
    lanes: 2,
    minor: true,
    reverse: true,
    course: [
      [25.2, 110.7],
      [26.2, 111.6],
      [26.9, 112.6],
      [27.8, 113.1],
      [28.2, 112.95],
      [28.9, 112.85],
      [29.4, 113.1],
    ],
  },
  {
    id: "yuan",
    lanes: 1,
    minor: true,
    course: [
      [27.0, 109.0],
      [27.6, 110.0],
      [28.45, 110.4],
      [28.9, 111.4],
      [29.1, 112.5],
    ],
  },
  {
    id: "gan",
    lanes: 1,
    minor: true,
    reverse: true,
    course: [
      [25.4, 114.8],
      [26.4, 114.9],
      [27.4, 115.1],
      [28.2, 115.6],
      [29.0, 116.0],
      [29.7, 116.2],
    ],
  },
];
