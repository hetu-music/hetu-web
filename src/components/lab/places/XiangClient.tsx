"use client";

/**
 * 湘水（/lab/places/xiang）：河图志按《水经注》的体例重编，先做「洞庭 → 永州」一段。
 *
 * 一条竖着的河从洞庭往上游走，地名与词句直接排在两岸，不用点开。湘水北流，
 * 所以左岸是西、右岸是东，每处都在它真实的那一岸。
 * 版面只由正文的排布决定，河形量了各站的位置再画（xiang-river）：加一处地点不用排坐标。
 * 窄屏的河在左右之间来回，让出词句的位置；宽屏的河居中，两岸的词句可以相错。
 */

import { SONG_TITLE_ID, SectionPlaceNav } from "@/components/detail/SectionNav";
import TopBar from "@/components/shared/topbar/TopBar";
import { Link } from "@/i18n/navigation";
import type { Place, PlaceEntry } from "@/lib/places/types";
import { useEffect, useMemo, useRef, useState } from "react";
import { LabModeNav, phrases } from "./shared";
import {
  REACHES,
  type AlsoLine,
  type AlsoSeen,
  type XiangStop,
} from "./xiang-data";
import {
  brushCurve,
  courseBody,
  courseLine,
  lakeWaves,
  makeCourse,
  shoalShape,
  type RiverNode,
} from "./xiang-river";

const SECTIONS = [
  { id: SONG_TITLE_ID, label: "卷首" },
  ...REACHES.map((r) => ({ id: r.id, label: r.name })),
];

const STOPS = REACHES.flatMap((r) => r.stops);

const WASH_STYLE = {
  background:
    "radial-gradient(ellipse 60% 45% at 12% 0%, color-mix(in oklab, var(--tone) 9%, transparent), transparent 70%)," +
    "radial-gradient(ellipse 50% 40% at 88% 8%, color-mix(in oklab, var(--tone) 6%, transparent), transparent 70%)",
};

// ─── 河 ─────────────────────────────────────────────────────────────────────

interface Drawing {
  width: number;
  height: number;
  lake: { x: number; y: number; rx: number; ry: number; waves: string[] };
  body: string;
  /** 河身偏一侧的浓墨 */
  shade: string;
  /** 顺着水走的几道细纹 */
  flow: string[];
  banks: string[];
  shoals: string[];
  ticks: string[];
  branches: string[];
  /** 潇、湘二水，末端淡出 */
  sources: string[];
  sourceFade: [number, number];
  /** 河口：水从湖里渐渐聚成一条 */
  mouth: number;
  labels: { text: string; x: number; y: number }[];
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** 量出各站的位置，据此画河 */
function draw(root: HTMLElement): Drawing | null {
  const origin = root.getBoundingClientRect();
  const width = origin.width;
  const wide = window.matchMedia("(min-width: 1024px)").matches;
  const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left - origin.left,
      right: r.right - origin.left,
      top: r.top - origin.top,
      bottom: r.bottom - origin.top,
    };
  };
  const found = new Map<string, { block: Box; name: Box }>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-stop]")) {
    const name = el.querySelector("[data-name]");
    const key = el.dataset.stop;
    if (name && key) found.set(key, { block: boxOf(el), name: boxOf(name) });
  }
  const lakeBox = found.get("dongting")?.block;
  const isle = found.get("pingdao");
  if (!lakeBox || !isle) return null;

  const mid = width / 2;
  // 宽屏的河往有词句的一岸靠；窄屏放不下，反过来让开
  const riverX = (bank: string) =>
    wide ? mid + (bank === "e" ? 34 : -34) : bank === "e" ? 26 : width - 26;

  const lakeY = (lakeBox.top + lakeBox.bottom) / 2;
  const lakeRy = (lakeBox.bottom - lakeBox.top) / 2;
  const lakeRx = wide ? 380 : width * 0.56;
  const forkY = isle.block.top - (wide ? 150 : 104);

  const nodes: RiverNode[] = [{ x: mid, y: lakeBox.bottom - lakeRy * 0.12 }];
  const push = (n: RiverNode) => {
    if (n.y > nodes[nodes.length - 1].y + 24 && n.y < forkY - 40) nodes.push(n);
  };
  const banked = STOPS.filter((s) => s.bank === "w" || s.bank === "e");
  banked.forEach((s, i) => {
    const b = found.get(s.key);
    if (!b) return;
    const x = riverX(s.bank);
    push({ x, y: wide ? b.name.top - 10 : b.block.top + 4 });
    const next = banked[i + 1] && found.get(banked[i + 1].key);
    // 两岸相错时，下一站的地名在这一段词句的旁边，河不必等到词句完
    if (!wide || !next || next.name.top > b.block.bottom) {
      push({ x, y: b.block.bottom - (wide ? 30 : 16) });
    }
  });
  nodes.push({ x: mid, y: forkY });

  const shoalStops = STOPS.filter((s) => s.shoal).flatMap((s) => {
    const b = found.get(s.key);
    return b
      ? [{ y: (b.name.top + b.name.bottom) / 2 + 22, reach: wide ? 92 : 64 }]
      : [];
  });
  const course = makeCourse(
    nodes,
    wide ? 26 : 17,
    wide ? 14 : 10,
    shoalStops.map((s) => ({
      ...s,
      reach: s.reach * 1.35,
      extra: wide ? 13 : 8,
    })),
  );

  const ticks: string[] = [];
  const branches: string[] = [];
  const labels: Drawing["labels"] = [];
  for (const s of banked) {
    const b = found.get(s.key);
    if (!b) continue;
    const y = (b.name.top + b.name.bottom) / 2;
    const east = s.bank === "e";
    const to = east ? b.name.left - 12 : b.name.right + 12;
    if (s.via) {
      // 支流往下游斜着汇入，所以汇口在地名的上方
      const y0 = y - (wide ? 96 : 92);
      const x0 = course.x(y0);
      const dx = to - x0;
      branches.push(
        brushCurve(
          [
            [x0, y0],
            [x0 + dx * 0.3, y0 + 26],
            [x0 + dx * 0.35, y],
            [to, y],
          ],
          wide ? 10 : 7,
          1.4,
        ),
      );
      labels.push({
        text: s.via,
        x: x0 + (wide ? 104 : 44),
        y: y0 + (wide ? 32 : 22),
      });
      continue;
    }
    const edge = course.x(y) + (east ? 1 : -1) * (course.half(y) + 5);
    // 短横只伸一小段，不和地名连死
    const end = east ? Math.min(to, edge + 26) : Math.max(to, edge - 26);
    if (Math.abs(to - edge) > 6) ticks.push(`M${edge} ${y}H${end}`);
  }

  // 蘋岛夹在潇、湘二水之间：西边是湘水，东边是潇水
  const sources: string[] = [];
  const spread = wide ? 210 : mid - 18;
  const w = course.half(forkY) * 2;
  const endY = isle.block.bottom + (wide ? 150 : 110);
  const cx = course.x(forkY);
  for (const [dir, w0, label] of [
    [-1, w * 0.85, "湘水"],
    [1, w * 0.7, "潇水"],
  ] as const) {
    sources.push(
      brushCurve(
        [
          [cx + dir * w * 0.12, forkY - 14],
          [cx + dir * spread * 0.2, forkY + 70],
          [mid + dir * spread * 1.02, forkY + 60],
          [mid + dir * spread, endY],
        ],
        w0,
        w * 0.3,
      ),
    );
    labels.push({
      text: label,
      x: mid + dir * (spread - (wide ? -32 : 36)),
      y: isle.block.bottom + 34,
    });
  }

  return {
    width,
    height: origin.height,
    lake: {
      x: mid,
      y: lakeY,
      rx: lakeRx,
      ry: lakeRy,
      waves: lakeWaves(mid, lakeY, lakeRx, lakeRy),
    },
    body: courseBody(course),
    shade: courseBody(course, -1, -0.15),
    flow: [-0.45, 0.1, 0.55].map((o) => courseLine(course, o)),
    banks: [courseLine(course, -1, -8), courseLine(course, 1, 7)],
    shoals: shoalStops.map((s) =>
      shoalShape(course, s.y, s.reach, wide ? 9 : 5.5),
    ),
    ticks,
    branches,
    sources,
    sourceFade: [endY - (wide ? 230 : 170), endY],
    mouth: course.top,
    labels,
  };
}

const FLOW_DASH = ["26 70 9 44", "14 90 38 60", "8 52 20 84"];
/** 三种虚线各走满整数个周期（149、202、164），循环时不跳 */
const FLOW_SHIFT = [149 * 4, 202 * 3, 164 * 4];

function River({ d }: { d: Drawing }) {
  return (
    <svg
      aria-hidden
      width={d.width}
      height={d.height}
      viewBox={`0 0 ${d.width} ${d.height}`}
      className="xiang-river pointer-events-none absolute inset-0 overflow-visible"
    >
      <style>{`
        @keyframes xiang-in { from { opacity: 0 } }
        @keyframes xiang-flow { to { stroke-dashoffset: var(--shift) } }
        .xiang-river { animation: xiang-in 1s cubic-bezier(.23,1,.32,1) }
        .xiang-flow { animation: xiang-flow 46s linear infinite }
        @media (prefers-reduced-motion: reduce) {
          .xiang-river, .xiang-flow { animation: none }
        }
      `}</style>
      <defs>
        <radialGradient id="xiang-lake">
          <stop offset="0%" stopColor="var(--tone)" stopOpacity="0.2" />
          <stop offset="60%" stopColor="var(--tone)" stopOpacity="0.12" />
          <stop offset="100%" stopColor="var(--tone)" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id="xiang-body"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1={d.mouth}
          y2={d.mouth + 70}
        >
          <stop offset="0%" stopColor="var(--tone)" stopOpacity="0" />
          <stop offset="100%" stopColor="var(--tone)" />
        </linearGradient>
        <linearGradient
          id="xiang-source"
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1={d.sourceFade[0]}
          y2={d.sourceFade[1]}
        >
          <stop offset="0%" stopColor="var(--tone)" />
          <stop offset="100%" stopColor="var(--tone)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <ellipse
        cx={d.lake.x}
        cy={d.lake.y}
        rx={d.lake.rx}
        ry={d.lake.ry}
        fill="url(#xiang-lake)"
      />
      <g
        fill="none"
        stroke="var(--tone)"
        strokeWidth={0.9}
        strokeLinecap="round"
        opacity={0.34}
      >
        {d.lake.waves.map((p, i) => (
          <path key={i} d={p} />
        ))}
      </g>
      <g fill="var(--tone)">
        {/* 河身叠一层错开的淡墨，边缘才不像矢量图 */}
        <path
          d={d.body}
          fill="url(#xiang-body)"
          opacity={0.14}
          transform="translate(2.4 1.6)"
        />
        <g opacity={0.7}>
          <path d={d.body} fill="url(#xiang-body)" />
          {d.branches.map((p, i) => (
            <path key={i} d={p} />
          ))}
          {d.sources.map((p, i) => (
            <path key={i} d={p} fill="url(#xiang-source)" />
          ))}
        </g>
        <path d={d.shade} fill="url(#xiang-body)" opacity={0.5} />
      </g>
      <g className="fill-[#FAFAFA] dark:fill-[#0B0F19]">
        {d.shoals.map((p, i) => (
          <path key={i} d={p} />
        ))}
      </g>
      <g fill="none" strokeLinecap="round">
        <g className="stroke-[#FAFAFA] dark:stroke-[#0B0F19]" opacity={0.42}>
          {d.flow.map((p, i) => (
            <path
              key={i}
              d={p}
              strokeWidth={0.9}
              strokeDasharray={FLOW_DASH[i]}
              className="xiang-flow"
              style={{ "--shift": FLOW_SHIFT[i] } as React.CSSProperties}
            />
          ))}
        </g>
        <g stroke="var(--tone)">
          {d.banks.map((p, i) => (
            <path
              key={i}
              d={p}
              strokeWidth={0.8}
              strokeDasharray={i ? "70 34 18 52" : "28 46 96 40"}
              opacity={0.26}
            />
          ))}
          {d.ticks.map((p, i) => (
            <path key={i} d={p} strokeWidth={1.4} opacity={0.85} />
          ))}
        </g>
      </g>
      <g className="fill-(--tone) font-serif text-[13px] tracking-[0.3em]">
        {d.labels.map((l) => (
          <text key={l.text} x={l.x} y={l.y} textAnchor="middle" opacity={0.85}>
            {l.text}
          </text>
        ))}
      </g>
    </svg>
  );
}

// ─── 词句 ───────────────────────────────────────────────────────────────────

/** 一首歌的词句：竖排，一个短语一列，后一列比前一列低一字 */
function Verses({ entry, align }: { entry: PlaceEntry; align: string }) {
  return (
    <div className={`flex flex-col ${align}`}>
      <div className="flex flex-row-reverse gap-x-4 lg:gap-x-6">
        {entry.verses.map((v) => (
          <Link
            key={v.index}
            href={`/song/${entry.songId}?line=${v.index}`}
            prefetch={false}
            className="block text-left font-kaiti text-[1.35rem] leading-[1.65] tracking-[0.12em] text-slate-800 transition-colors duration-300 [writing-mode:vertical-rl] hover:text-(--tone) lg:text-[1.7rem] dark:text-slate-200"
          >
            {phrases(v.text).map((p, i) => (
              <span key={i} className="block" style={{ paddingTop: `${i}em` }}>
                {p}
              </span>
            ))}
          </Link>
        ))}
      </div>
      <Link
        href={`/song/${entry.songId}`}
        prefetch={false}
        className="mt-5 font-serif text-sm text-slate-500 transition-colors hover:text-(--tone) dark:text-slate-400"
      >
        《{entry.title}》
      </Link>
    </div>
  );
}

function AlsoList({ lines, align }: { lines: AlsoLine[]; align: string }) {
  return (
    <div
      className={`mt-6 flex max-w-[17rem] flex-col gap-y-2 lg:max-w-sm ${align}`}
    >
      <span className="text-xs tracking-[0.3em] text-(--tone)">又见</span>
      {lines.map((l) => (
        <Link
          key={l.songId}
          href={`/song/${l.songId}?line=${l.index}`}
          prefetch={false}
          className="font-kaiti text-[15px] leading-[1.7] text-slate-600 transition-colors hover:text-(--tone) dark:text-slate-400"
        >
          {l.text}
          <span className="ml-1 font-serif text-xs whitespace-nowrap text-slate-400 dark:text-slate-500">
            《{l.title}》
          </span>
        </Link>
      ))}
    </div>
  );
}

const ALIGN = {
  w: "items-end text-right",
  e: "items-start text-left",
  lake: "items-center text-center",
  isle: "items-center text-center",
};

/** 每一站占的位置：窄屏给河让出一侧，宽屏各占半幅 */
const PLACE_BOX = {
  w: "pr-[4.75rem] lg:col-start-1 lg:pr-28",
  e: "pl-[4.75rem] lg:col-start-2 lg:pl-28",
  lake: "px-10 lg:col-span-2",
  isle: "px-12 lg:col-span-2",
};

function Stop({
  stop,
  place,
  also,
  spacing,
  row,
  lead,
}: {
  stop: XiangStop;
  place: Place | null;
  also: AlsoLine[];
  spacing: string;
  /** 宽屏网格里占的行，见 gridRows */
  row: string;
  /** 这一站起进入的地界：「长沙」 */
  lead?: string;
}) {
  const align = ALIGN[stop.bank];
  const name = place?.name ?? stop.name ?? "";
  // 「湖南 · 长沙 · 岳麓」：省市在卷里已经说过
  const district = place?.region
    .split(" · ")
    .slice(2)
    .filter((d) => !name.includes(d))
    .join(" · ");
  const minor = place === null;
  return (
    <li
      data-stop={stop.key}
      style={{ "--row": row } as React.CSSProperties}
      className={`relative flex flex-col lg:[grid-row:var(--row)] ${align} ${PLACE_BOX[stop.bank]} ${spacing} ${
        stop.via ? "lg:pl-64" : ""
      }`}
    >
      {lead && (
        <h2 className="mb-12 font-calligraphy text-6xl leading-none font-normal text-slate-900/10 lg:mb-16 lg:text-8xl dark:text-white/10">
          {lead}
        </h2>
      )}
      <h3
        data-name
        className={`font-calligraphy leading-none font-normal text-slate-900 dark:text-slate-50 ${
          minor ? "text-2xl lg:text-[1.75rem]" : "text-[2rem] lg:text-[2.6rem]"
        }`}
      >
        {name}
      </h3>
      {(district || place?.fullName) && (
        <p className="mt-3 text-xs tracking-[0.2em] text-slate-400 dark:text-slate-500">
          {[district, place?.fullName].filter(Boolean).join(" · ")}
        </p>
      )}
      {place && (
        <div className={`mt-6 flex flex-col gap-y-8 lg:mt-8 ${align}`}>
          {place.entries.map((e) => (
            <Verses key={`${e.songId}-${e.relation}`} entry={e} align={align} />
          ))}
        </div>
      )}
      {also.length > 0 && <AlsoList lines={also} align={align} />}
    </li>
  );
}

/** 与上一站的间隔：换岸时窄屏要留出河横过去的地方 */
function spacingOf(stop: XiangStop, prev: XiangStop | undefined) {
  if (stop.bank === "lake") return "py-20 lg:py-28";
  if (stop.bank === "isle") return "mt-72 lg:mt-80";
  if (stop.via) return "mt-36 lg:mt-24";
  return prev?.bank === stop.bank ? "mt-24" : "mt-44 lg:mt-24";
}

/**
 * 宽屏两岸相错：每站占两行，对岸的下一站从它的第二行起，同岸的下一站等它完了再起。
 * 行高由内容撑开，所以不会叠在一起，也不用排坐标。
 */
function gridRows(stops: XiangStop[]): string[] {
  const free = { w: 1, e: 1 };
  let start = 0;
  return stops.map((s) => {
    if (s.bank === "w" || s.bank === "e") {
      start = Math.max(start + 1, free[s.bank]);
      free[s.bank] = start + 2;
      return `${start} / span 2`;
    }
    start = Math.max(start + 1, free.w, free.e);
    free.w = free.e = start + 1;
    return `${start}`;
  });
}

const PREV = new Map(STOPS.map((s, i) => [s.key, STOPS[i - 1]]));

// ─── 页面 ───────────────────────────────────────────────────────────────────

export default function XiangClient({
  places,
  also,
}: {
  places: Place[];
  also: AlsoSeen;
}) {
  const placeById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places],
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<Drawing | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // 字体晚到会改变地名的宽窄，所以地名也要盯着
    const observer = new ResizeObserver(() => setDrawing(draw(root)));
    observer.observe(root);
    for (const el of root.querySelectorAll("[data-name]")) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const own = STOPS.flatMap((s) => {
    const p = s.placeId === null ? undefined : placeById.get(s.placeId);
    return p ? [p] : [];
  });
  const songCount = new Set([
    ...own.flatMap((p) => p.entries.map((e) => e.songId)),
    ...Object.values(also).flatMap((l) => l.map((x) => x.songId)),
  ]).size;

  return (
    <div className="relative min-h-svh overflow-x-clip bg-[#FAFAFA] text-slate-800 dark:bg-[#0B0F19] dark:text-slate-200">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[70vh]"
        style={WASH_STYLE}
      />
      <TopBar
        exit={{ kind: "logo" }}
        nav={
          <>
            <div className="hidden lg:block">
              <LabModeNav active="xiang" />
            </div>
            <div className="min-w-0 lg:hidden">
              <SectionPlaceNav title="湘水" items={SECTIONS} tocLabel="目录" />
            </div>
          </>
        }
      />
      <main className="relative mx-auto max-w-6xl px-6 pt-32 pb-40 md:pt-36">
        <header className="flex items-start gap-x-7 lg:absolute lg:top-40 lg:left-6 lg:z-10 lg:block">
          <h1
            id={SONG_TITLE_ID}
            className="font-calligraphy text-[4.6rem] leading-[1.02] font-normal text-slate-900 [writing-mode:vertical-rl] lg:text-[6.2rem] dark:text-slate-50"
          >
            湘水
          </h1>
          <div className="pt-2 lg:mt-10 lg:max-w-44 lg:pt-0">
            <p className="text-xs tracking-[0.35em] text-(--tone)">
              河图志 · 江水
            </p>
            <p className="mt-4 font-kaiti text-[15px] leading-[1.9] text-slate-700 dark:text-slate-300">
              湘水出零陵始安县阳海山。
              <span className="font-serif text-xs text-slate-400 dark:text-slate-500">
                《水经》
              </span>
            </p>
            <p className="mt-4 text-xs leading-loose tracking-[0.2em] text-slate-400 dark:text-slate-500">
              {own.length} 处 · {songCount} 首
              <br />
              左为西岸，右为东岸
              <br />
              往下，是往上游
            </p>
          </div>
        </header>

        <div ref={rootRef} className="relative mt-12 lg:mt-0">
          {drawing && <River d={drawing} />}
          {REACHES.map((reach, r) => (
            <section
              key={reach.id}
              id={reach.id}
              className="relative scroll-mt-(--nav-h)"
            >
              <ol className="lg:grid lg:grid-cols-2">
                {reach.stops.map((s, i, all) => (
                  <Stop
                    key={s.key}
                    stop={s}
                    place={
                      s.placeId === null
                        ? null
                        : (placeById.get(s.placeId) ?? null)
                    }
                    also={also[s.key] ?? []}
                    spacing={spacingOf(s, PREV.get(s.key))}
                    row={gridRows(all)[i]}
                    lead={r > 0 && i === 0 ? reach.name : undefined}
                  />
                ))}
              </ol>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
