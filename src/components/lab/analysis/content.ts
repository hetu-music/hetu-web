/**
 * 《永定四十年》音乐分析样品的文字部分。data.json 是本地测量导出的数值，这里是听辨与整理。
 * 听辨来自模型盲听，取几遍一致的说法，都还没有经人校过；样品定稿前不要当作正式资料引用。
 */
import raw from "./data.json";

/** [字, 起始秒, 时长, 音高中位（MIDI）] */
export type SungChar = [string, number, number, number | null];

export interface AnalysisData {
  duration: number;
  barSeconds: number;
  barOffset: number;
  contour: { step: number; values: (number | null)[] };
  envelopes: {
    step: number;
    vocals: number[];
    drums: number[];
    bass: number[];
  };
  lines: { text: string; chars: SungChar[] }[];
  /** [MIDI, 秒] */
  histogram: [number, number][];
  /** [上阕句, 下阕句, 上阕起始秒, 下阕起始秒, 旋律吻合度] */
  pairs: [string, string, number, number, number][];
  figures: Record<"liu" | "fanyou" | "yanliu" | "qingshou", (number | null)[]>;
}

export const DATA = raw as unknown as AnalysisData;

/** 一项结论的来历：仪器测得、听辨、还有疑问 */
export type Basis = "measured" | "heard" | "unsure";

export const BASIS_LABEL: Record<Basis, string> = {
  measured: "测得",
  heard: "听辨",
  unsure: "存疑",
};

export interface Passage {
  id: string;
  label: string;
  /** 起始小节（从 1 起）与小节数 */
  bar: number;
  bars: number;
  chords?: string;
  notes: { text: string; basis: Basis }[];
  /** 对应 DATA.lines 的区间 [起, 止) */
  lines?: [number, number];
}

const VERSE_CHORDS = "F – C/E – Dm – Am – Bb – F/A – Gm – C";
const CHORUS_CHORDS = "Bb – C – Am – Dm – Gm – C – F";

export const PASSAGES: Passage[] = [
  {
    id: "intro",
    label: "前奏",
    bar: 1,
    bars: 9,
    chords: "F – C/E – Dm – Bb – C",
    notes: [
      { text: "前四小节只有钢琴，分解和弦起头。", basis: "heard" },
      { text: "第五小节鼓与贝斯一起进入。", basis: "measured" },
      { text: "二胡奏主旋律，竹笛在高处应了一句。", basis: "heard" },
    ],
  },
  {
    id: "verse1",
    label: "主歌一",
    bar: 10,
    bars: 18,
    chords: VERSE_CHORDS,
    lines: [0, 10],
    notes: [
      {
        text: "分两段，每段九小节，比常见的八小节多出一小节。",
        basis: "measured",
      },
      { text: "前段没有鼓，后段「白露之后」起鼓进入。", basis: "measured" },
      { text: "前段钢琴伴唱，「楼外伞下」起铺入弦乐。", basis: "heard" },
    ],
  },
  {
    id: "chorus1",
    label: "副歌一",
    bar: 28,
    bars: 18,
    chords: CHORUS_CHORDS,
    lines: [10, 20],
    notes: [
      {
        text: "贝斯自此进入，整体比主歌后段响约 5 分贝。",
        basis: "measured",
      },
      { text: "前八小节、后十小节，多出的留给末句长音。", basis: "measured" },
      { text: "弦乐铺满，另有拨弦打节奏。", basis: "heard" },
    ],
  },
  {
    id: "verse2",
    label: "主歌二",
    bar: 46,
    bars: 18,
    chords: VERSE_CHORDS,
    lines: [20, 30],
    notes: [
      {
        text: "与主歌一同一旋律、同一伴奏，前后相隔整三十六小节。",
        basis: "measured",
      },
      { text: "鼓与贝斯退出，九小节后鼓再进入。", basis: "measured" },
    ],
  },
  {
    id: "chorus2",
    label: "副歌二",
    bar: 64,
    bars: 18,
    chords: CHORUS_CHORDS,
    lines: [30, 40],
    notes: [
      { text: "旋律与副歌一相同，人声是另唱的一遍。", basis: "measured" },
      { text: "编制与副歌一相同。", basis: "heard" },
    ],
  },
  {
    id: "interlude",
    label: "间奏",
    bar: 82,
    bars: 8,
    chords: "Bb – C – Am – Dm – Gm – C",
    notes: [
      { text: "前四小节无鼓，后四小节鼓与贝斯重新进入。", basis: "measured" },
      { text: "二胡独奏，末尾与竹笛交错。", basis: "heard" },
    ],
  },
  {
    id: "chorus3",
    label: "副歌三",
    bar: 90,
    bars: 18,
    chords: CHORUS_CHORDS,
    lines: [40, 50],
    notes: [
      {
        text: "歌词与副歌二相同，人声波形也吻合，应是同一条录音。",
        basis: "measured",
      },
    ],
  },
  {
    id: "outro",
    label: "尾奏",
    bar: 108,
    bars: 3,
    chords: "F",
    notes: [
      { text: "鼓与贝斯收住，余钢琴渐弱。", basis: "heard" },
      { text: "落在 F 和弦上。", basis: "measured" },
    ],
  },
];

export interface Track {
  name: string;
  role: string;
  basis: Basis;
  /** 有分轨的画音量起伏，听辨的只画进出 */
  envelope?: "vocals" | "drums" | "bass";
  spans?: [number, number][];
  remark?: string;
}

export const TRACKS: Track[] = [
  {
    name: "人声",
    role: "男声独唱",
    basis: "measured",
    envelope: "vocals",
    remark: "副歌听来有和声叠唱，声部数未定。",
  },
  {
    name: "鼓组",
    role: "随段落进退，是全曲起伏的主要推手",
    basis: "measured",
    envelope: "drums",
  },
  {
    name: "贝斯",
    role: "只在前奏后段、副歌与间奏后段出现",
    basis: "measured",
    envelope: "bass",
    remark: "听辨认为主歌后段已经进入，但分轨里没有，待校。",
  },
  {
    name: "钢琴",
    role: "分解和弦，贯穿全曲",
    basis: "heard",
    spans: [[2, 277]],
  },
  {
    name: "弦乐",
    role: "长音铺底，副歌加宽",
    basis: "heard",
    spans: [
      [12, 23],
      [34, 114],
      [125, 205],
      [217, 270],
    ],
  },
  {
    name: "二胡",
    role: "前奏、间奏主奏，主歌两段之间接一短句",
    basis: "heard",
    spans: [
      [11, 22],
      [45, 47],
      [136, 138],
      [207, 225],
    ],
    remark: "前奏一段有一遍听成了无词人声，待校。",
  },
  {
    name: "竹笛",
    role: "前奏、间奏高处的点缀",
    basis: "heard",
    spans: [
      [14, 17],
      [218, 222],
    ],
  },
  {
    name: "拨弦",
    role: "副歌里的节奏织体",
    basis: "unsure",
    spans: [
      [48, 113],
      [138, 204],
      [226, 270],
    ],
    remark: "多数听作木吉他，也有一说是古筝。",
  },
];

export const FIGURES: {
  id: keyof AnalysisData["figures"];
  word: string;
  from: string;
  time: number;
  caption: string;
}[] = [
  {
    id: "liu",
    word: "长留",
    from: "好花常有 好梦长留",
    time: 111.2,
    caption: "全曲最长的一个字，约 3 秒。先平直约两秒，收尾才颤起来。",
  },
  {
    id: "fanyou",
    word: "烦忧",
    from: "白露之后 寒夜霜降烦忧",
    time: 50.2,
    caption: "起颤较早，每秒约 6 次，上下各约 33 音分。",
  },
  {
    id: "yanliu",
    word: "淹留",
    from: "悲欢同朽 人间何世惹淹留",
    time: 156.9,
    caption: "颤音由轻渐重，每秒约 6 次，上下各约 26 音分。",
  },
  {
    id: "qingshou",
    word: "清瘦",
    from: "立春之后 几场雨水清瘦",
    time: 27.9,
    caption: "同在句尾，却几乎不颤，只在收口处微微一动。",
  },
];
