"use client";

/**
 * 素本舆图（/lab/places/plain）：绢本舆图换成全站的颜色。
 *
 * 构图照旧：提按变宽的河、总图加三幅厢图、同曲弧线、左栏竖排词句。
 * 装饰留一半：远山、伴行细波、海波纹、湖面晕染、刻本大字河名留下，颜色一律取 slate 与 --tone；
 * 米黄底、朱砂、边框、噪点、印章、四种地标符不要。地点只画一道短横，
 * 与 docs/PLACES.md 里详情页旁注标地点的那一笔相同。
 *
 * 窄屏是一整幅竖轴，页面自己往下滚，不拖不缩：入海口在上，越往下越到上游，
 * 东西向的地理折成了上下，所以叫「溯洄」。拆成一节节的小图就看不出水是连着的。
 * 点地名从底部面板读词句；顶栏的目录跳到各段。
 */

import { SONG_TITLE_ID, SectionPlaceNav } from "@/components/detail/SectionNav";
import TopBar from "@/components/shared/topbar/TopBar";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { useMediaQuery } from "@/hooks/ui/useMediaQuery";
import { Link } from "@/i18n/navigation";
import type { Place } from "@/lib/places/types";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CLUSTERS,
  COASTLINE_PTS,
  DONGTING_LAKE_PATH,
  OVERVIEW_MOUNTAINS,
  OVERVIEW_RIVERS,
  OVERVIEW_SEAS,
  OVERVIEW_STOPS,
  SEA_RIPPLES,
  clusterOfPlace,
  type AtlasCluster,
  type ClusterId,
  type LabelDir,
  type MountainSilhouette,
  type OrganicRiver,
} from "./atlas-data";
import {
  HANGING_CHAPTERS,
  HANGING_MOUNTAINS,
  HANGING_RIVERS,
  HANGING_STOPS,
  HANGING_W,
} from "./mobile-data";
import {
  LabModeNav,
  brushRiverPath,
  inkMountainPath,
  phrases,
  splineCenterPath,
} from "./shared";

const EASE = [0.23, 1, 0.32, 1] as const;

/** 远山的三种墨色：浅色取 slate 偏一点墨蓝，深色压到几乎贴着底色 */
const THEME_VARS =
  "[--mtn-1:#94A3B8] [--mtn-2:#8391B4] [--mtn-3:#B8C2D3] " +
  "dark:[--mtn-1:#2A3850] dark:[--mtn-2:#2A3758] dark:[--mtn-3:#334058]";

/** 页面顶部两团极淡的强调色（DESIGN.md「wash」的做法，只是颜色取 --tone） */
const WASH_STYLE = {
  background:
    "radial-gradient(ellipse 60% 45% at 12% 0%, color-mix(in oklab, var(--tone) 9%, transparent), transparent 70%)," +
    "radial-gradient(ellipse 50% 40% at 88% 8%, color-mix(in oklab, var(--tone) 6%, transparent), transparent 70%)",
};

/** 总图的画幅四周空着一大圈，裁到水系的范围，地名才放得大 */
const OVERVIEW_CROP = { x: 60, y: 30, width: 1380, height: 900 };

/** 河上的一站：只要位置和地名写在哪一边 */
interface Stop {
  id: number;
  x: number;
  y: number;
  dir: LabelDir;
  vertical?: boolean;
}

type StopState = "rest" | "dim" | "kin" | "current";

type Pt = { x: number; y: number };

function songsOf(place: Place): Set<number> {
  return new Set(place.entries.map((e) => e.songId));
}

function stateOf(
  id: number,
  selectedId: number | null,
  kin: Set<number>,
): StopState {
  if (selectedId === id) return "current";
  if (kin.has(id)) return "kin";
  return selectedId !== null ? "dim" : "rest";
}

/** 同一首歌在这张图上的各站，按出现次序两两连起来 */
function threadsOf(
  selected: Place | null,
  places: Place[],
  coordOf: (id: number) => Pt | null,
): { key: string; from: Pt; to: Pt }[] {
  if (!selected) return [];
  const seen = new Set<string>();
  const pairs: { key: string; from: Pt; to: Pt }[] = [];
  for (const songId of songsOf(selected)) {
    const pts = places
      .filter((p) => p.entries.some((e) => e.songId === songId))
      .map((p) => coordOf(p.id))
      .filter((pt): pt is Pt => pt !== null);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (a.x === b.x && a.y === b.y) continue;
      const key = `${a.x},${a.y}-${b.x},${b.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ key, from: a, to: b });
    }
  }
  return pairs;
}

// ─── 图上的笔画 ──────────────────────────────────────────────────────────────

/** 远山的渐变与湖面的晕染；id 按 prefix 隔开，宽窄屏两幅图同时在页面上 */
function MapDefs({ prefix }: { prefix: string }) {
  return (
    <defs>
      {([1, 2, 3] as const).map((n) => (
        <linearGradient
          key={n}
          id={`${prefix}-mtn-${n}`}
          x1="0"
          y1="0"
          x2="0"
          y2="1"
        >
          <stop offset="0%" stopColor={`var(--mtn-${n})`} stopOpacity="0.8" />
          <stop offset="65%" stopColor={`var(--mtn-${n})`} stopOpacity="0.22" />
          <stop offset="100%" stopColor={`var(--mtn-${n})`} stopOpacity="0" />
        </linearGradient>
      ))}
      {/* 山体两侧是竖直的切边，左右各化掉三成 */}
      <linearGradient id={`${prefix}-fade-x`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="white" stopOpacity="0" />
        <stop offset="30%" stopColor="white" stopOpacity="1" />
        <stop offset="70%" stopColor="white" stopOpacity="1" />
        <stop offset="100%" stopColor="white" stopOpacity="0" />
      </linearGradient>
      <mask id={`${prefix}-mtn-fade`} maskContentUnits="objectBoundingBox">
        <rect width="1" height="1" fill={`url(#${prefix}-fade-x)`} />
      </mask>
      <radialGradient id={`${prefix}-lake`} cx="50%" cy="48%" r="54%">
        <stop offset="0%" stopColor="var(--tone)" stopOpacity="0.26" />
        <stop offset="75%" stopColor="var(--tone)" stopOpacity="0.1" />
        <stop offset="100%" stopColor="var(--tone)" stopOpacity="0.02" />
      </radialGradient>
    </defs>
  );
}

/** 远山：一道细脊线，山体往下化进底色 */
function Mountain({ m, prefix }: { m: MountainSilhouette; prefix: string }) {
  const fill = useMemo(() => inkMountainPath(m.ridge, m.baseY), [m]);
  const ridge = useMemo(() => splineCenterPath(m.ridge, 10), [m]);
  return (
    <g opacity={m.opacity} mask={`url(#${prefix}-mtn-fade)`}>
      <path d={fill} fill={`url(#${prefix}-mtn-${m.tone})`} />
      <path
        d={ridge}
        fill="none"
        stroke={`var(--mtn-${m.tone})`}
        strokeWidth={0.9}
        strokeLinecap="round"
        opacity={0.7}
      />
    </g>
  );
}

/** 海波纹：三道连弧 */
function SeaWave({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g
      transform={`translate(${x}, ${y}) scale(${scale})`}
      fill="none"
      stroke="var(--tone)"
      strokeWidth={0.9}
      strokeLinecap="round"
      opacity={0.22}
    >
      <path d="M -26 0 Q -17 -7 -8 0 Q 1 -7 10 0 Q 19 -7 28 0" />
      <path d="M -19 7 Q -10 1 -1 7 Q 8 1 17 7" opacity={0.75} />
      <path d="M -11 13 Q -2 8 7 13" opacity={0.5} />
    </g>
  );
}

/** 河：提按变宽的河身加两道伴行细波，只用强调色；古河道与海岸是虚线 */
function PlainRiver({
  river,
  dimmed,
  reduce,
  labelSize,
}: {
  river: OrganicRiver;
  dimmed: boolean;
  reduce: boolean;
  labelSize: { large: number; small: number };
}) {
  const body = useMemo(
    () =>
      brushRiverPath(river.pts, river.mouthWidth, river.sourceWidth ?? 0.6, {
        bothTaper: river.bothTaper,
      }),
    [river],
  );
  const center = useMemo(() => splineCenterPath(river.pts, 12), [river]);
  const ripples = useMemo(
    () =>
      river.rippleOffset
        ? [
            splineCenterPath(river.pts, 12, river.rippleOffset),
            splineCenterPath(river.pts, 12, -river.rippleOffset * 0.85),
          ]
        : [],
    [river],
  );
  const label = river.label;
  const size = label?.large ? labelSize.large : labelSize.small;
  // 大河名是少数几个大字，用刻本；支流小字用衬线
  const labelClass = label?.large
    ? "fill-(--tone) font-calligraphy"
    : "fill-(--tone) font-serif";

  return (
    <motion.g
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: dimmed ? 0.3 : 1 }}
      transition={{
        duration: reduce ? 0 : 0.7,
        delay: reduce ? 0 : river.delay * 0.4,
        ease: EASE,
      }}
    >
      {river.dashed ? (
        <path
          d={center}
          fill="none"
          stroke="var(--tone)"
          strokeOpacity={0.4}
          strokeWidth={1.4}
          strokeDasharray="4 6"
          strokeLinecap="round"
        />
      ) : (
        <>
          <path
            d={body}
            fill="var(--tone)"
            opacity={0.16}
            transform="translate(0, 1.6)"
          />
          <path d={body} fill="var(--tone)" opacity={0.82} />
          {ripples.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke="var(--tone)"
              strokeWidth={0.7}
              strokeDasharray={i === 0 ? "18 14 6 12" : "10 18 22 14"}
              strokeLinecap="round"
              opacity={i === 0 ? 0.28 : 0.2}
            />
          ))}
        </>
      )}

      {label &&
        (label.vertical ? (
          <g className={labelClass} style={{ fontSize: size, opacity: 0.78 }}>
            {[...river.name].map((ch, i) => (
              <text
                key={i}
                x={label.x}
                y={label.y + i * (size + 2)}
                textAnchor="middle"
              >
                {ch}
              </text>
            ))}
          </g>
        ) : (
          <text
            x={label.x}
            y={label.y}
            className={labelClass}
            style={{
              fontSize: size,
              opacity: 0.78,
              letterSpacing: label.large ? "0.04em" : "0.2em",
            }}
          >
            {river.name}
          </text>
        ))}
    </motion.g>
  );
}

const TICK = 9;
const GAP = 13;

/** 一站：从河上往地名那边伸出一道短横，下面垫一道页面底色，压在河身上也看得见 */
function StopMark({
  stop,
  name,
  ariaLabel,
  state,
  fontSize,
  hitRadius,
  onPick,
  onHover,
}: {
  stop: Stop;
  name: string;
  ariaLabel: string;
  state: StopState;
  fontSize: number;
  hitRadius: number;
  onPick: () => void;
  onHover?: (on: boolean) => void;
}) {
  const { x, y, dir, vertical } = stop;
  const chars = [...name];
  const lit = state === "current" || state === "kin";

  const [dx, dy] =
    dir === "r" ? [1, 0] : dir === "l" ? [-1, 0] : dir === "a" ? [0, -1] : [0, 1];
  const tick = `M ${x} ${y} L ${x + dx * TICK} ${y + dy * TICK}`;

  const textClass =
    state === "current"
      ? "fill-(--tone) font-serif font-semibold"
      : state === "kin"
        ? "fill-(--tone) font-serif"
        : "fill-slate-700 dark:fill-slate-300 font-serif transition-colors duration-300 group-hover:fill-(--tone)";

  let label: React.ReactNode;
  if (vertical) {
    const step = fontSize + 1.5;
    const startY =
      dir === "a"
        ? y - GAP - 3 - (chars.length - 1) * step
        : y + GAP + fontSize - 2;
    label = chars.map((ch, i) => (
      <text key={i} x={x} y={startY + i * step} textAnchor="middle">
        {ch}
      </text>
    ));
  } else if (dir === "a" || dir === "b") {
    label = (
      <text
        x={x}
        y={dir === "a" ? y - GAP - 2 : y + GAP + fontSize - 2}
        textAnchor="middle"
      >
        {name}
      </text>
    );
  } else {
    label = (
      <text
        x={dir === "r" ? x + GAP : x - GAP}
        y={y + fontSize * 0.34}
        textAnchor={dir === "r" ? "start" : "end"}
      >
        {name}
      </text>
    );
  }

  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-pressed={state === "current"}
      className="group cursor-pointer outline-none transition-opacity duration-500"
      style={{ opacity: state === "dim" ? 0.35 : 1 }}
      onPointerEnter={(e) => e.pointerType === "mouse" && onHover?.(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && onHover?.(false)}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
      onClick={(e) => {
        e.stopPropagation();
        onPick();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
      }}
    >
      {dir === "l" || dir === "r" ? (
        // 横写的地名：热区盖住整个地名，手指点字也算
        <rect
          x={dir === "r" ? x - 14 : x - GAP - chars.length * fontSize - 6}
          y={y - hitRadius}
          width={GAP + chars.length * fontSize + 20}
          height={hitRadius * 2}
          fill="transparent"
        />
      ) : (
        <circle cx={x} cy={y} r={hitRadius} fill="transparent" />
      )}
      <path
        d={tick}
        className="stroke-[#FAFAFA] dark:stroke-[#0B0F19]"
        strokeWidth={3}
        strokeLinecap="round"
      />
      <path
        d={tick}
        className={
          lit
            ? "stroke-(--tone)"
            : "stroke-slate-500 transition-colors duration-300 group-hover:stroke-(--tone) dark:stroke-slate-400"
        }
        strokeWidth={state === "current" ? 2 : 1.4}
        strokeLinecap="round"
      />
      {state === "current" && (
        <circle
          cx={x}
          cy={y}
          r={4.5}
          fill="var(--tone)"
          className="stroke-[#FAFAFA] dark:stroke-[#0B0F19]"
          strokeWidth={2}
        />
      )}
      <g className={textClass} style={{ fontSize }}>
        {label}
      </g>
    </g>
  );
}

/** 总图上的厢图入口：虚线外圈、实线内圈加地名，点开换成厢图 */
function ClusterMark({
  cluster,
  lit,
  dimmed,
  onOpen,
}: {
  cluster: AtlasCluster;
  lit: boolean;
  dimmed: boolean;
  onOpen: () => void;
}) {
  const { x, y, labelDir, name, placeIds } = cluster;
  const left = labelDir === "l";
  const tx = left ? x - 24 : x + 24;
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`展开${name}厢图（${placeIds.length} 处）`}
      className="group cursor-pointer outline-none transition-opacity duration-500"
      style={{ opacity: dimmed && !lit ? 0.3 : 1 }}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <circle cx={x} cy={y} r={38} fill="transparent" />
      <circle
        cx={x}
        cy={y}
        r={16}
        className="fill-[#FAFAFA]/70 dark:fill-[#0B0F19]/70"
        stroke="var(--tone)"
        strokeOpacity={0.55}
        strokeWidth={1}
        strokeDasharray="3 3"
      />
      <circle
        cx={x}
        cy={y}
        r={8}
        fill="none"
        stroke="var(--tone)"
        strokeWidth={1.4}
      />
      <circle cx={x} cy={y} r={2.6} fill="var(--tone)" />
      <text
        x={tx}
        y={y + 8}
        textAnchor={left ? "end" : "start"}
        className={`font-calligraphy transition-colors duration-300 group-hover:fill-(--tone) ${
          lit ? "fill-(--tone)" : "fill-slate-900 dark:fill-slate-100"
        }`}
        style={{ fontSize: 30 }}
      >
        {name}
      </text>
      <text
        x={tx}
        y={y + 28}
        textAnchor={left ? "end" : "start"}
        className="fill-slate-400 dark:fill-slate-500"
        style={{ fontSize: 13, letterSpacing: "0.2em" }}
      >
        {placeIds.length} 处 · 展开
      </text>
    </g>
  );
}

/** 同一首歌的两站之间的弧线；bulge 给了就往外拱这么多，否则按距离算 */
function Thread({
  from,
  to,
  reduce,
  ctrl,
}: {
  from: Pt;
  to: Pt;
  reduce: boolean;
  ctrl?: Pt;
}) {
  let c = ctrl;
  if (!c) {
    const [a, b] = from.x <= to.x ? [from, to] : [to, from];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const bulge = Math.min(95, dist * 0.22);
    c = {
      x: (a.x + b.x) / 2 + (dy / dist) * bulge,
      y: (a.y + b.y) / 2 - (dx / dist) * bulge,
    };
  }
  return (
    <motion.path
      d={`M ${from.x} ${from.y} Q ${c.x} ${c.y} ${to.x} ${to.y}`}
      fill="none"
      stroke="var(--tone)"
      strokeWidth={1.3}
      strokeDasharray="4 5"
      strokeLinecap="round"
      initial={{ pathLength: 0, opacity: 0 }}
      animate={{ pathLength: 1, opacity: 0.8 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduce ? 0 : 0.6, ease: EASE }}
    />
  );
}

/** 湖面晕染与一道内圈水线 */
function Lake({
  d,
  prefix,
  dimmed,
  inner,
}: {
  d: string;
  prefix: string;
  dimmed: boolean;
  inner?: string;
}) {
  return (
    <g
      className="transition-opacity duration-500"
      style={{ opacity: dimmed ? 0.4 : 1 }}
    >
      <path
        d={d}
        fill={`url(#${prefix}-lake)`}
        stroke="var(--tone)"
        strokeOpacity={0.4}
        strokeWidth={0.9}
      />
      {inner && (
        <path
          d={d}
          transform={inner}
          fill="none"
          stroke="var(--tone)"
          strokeOpacity={0.25}
          strokeWidth={0.6}
        />
      )}
    </g>
  );
}

// ─── 词句 ────────────────────────────────────────────────────────────────────

/** 选中一处后读的东西：竖排词句、歌名、同一首歌还到过哪里。宽屏左栏与窄屏底部面板共用 */
function PlainReading({
  place,
  siblings,
  onGo,
  compact = false,
}: {
  place: Place;
  siblings: Place[];
  onGo: (id: number) => void;
  compact?: boolean;
}) {
  const t = useTranslations("places");
  const withVerses = place.entries.filter((e) => e.verses.length > 0);

  return (
    <>
      {withVerses.length > 0 && (
        <div
          className={`thin-scrollbar flex flex-row-reverse justify-end gap-x-7 overflow-x-auto pb-2 ${
            compact ? "mb-6 max-h-60" : "mb-8 max-h-[min(28rem,46svh)]"
          }`}
        >
          {withVerses.map((entry) => (
            <div
              key={`${entry.songId}-${entry.relation}`}
              className="flex flex-col flex-wrap-reverse gap-x-3 [writing-mode:vertical-rl]"
            >
              {entry.verses.map((verse) => (
                <Link
                  key={verse.index}
                  href={`/song/${entry.songId}?line=${verse.index}`}
                  className={`block font-kaiti leading-normal tracking-[0.14em] text-slate-800 transition-colors hover:text-(--tone) dark:text-slate-200 ${
                    compact ? "text-[1.3rem]" : "text-[1.55rem]"
                  }`}
                >
                  {phrases(verse.text).map((p, i) => (
                    <span key={i} className="block">
                      {p}
                    </span>
                  ))}
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-3 border-t border-slate-200/70 pt-5 dark:border-slate-800">
        {place.entries.map((entry) => (
          <div key={`${entry.songId}-${entry.relation}`}>
            <p className="font-serif text-[15px] text-slate-900 dark:text-slate-100">
              {entry.relation === "venue" && (
                <span className="mr-2 text-xs tracking-[0.2em] text-slate-400 dark:text-slate-500">
                  {t("venue")}
                </span>
              )}
              <Link
                href={`/song/${entry.songId}`}
                className="transition-colors hover:text-(--tone)"
              >
                《{entry.title}》
              </Link>
            </p>
            {entry.note && (
              <p className="mt-1 font-kaiti text-sm leading-[1.85] text-slate-500 dark:text-slate-400">
                {entry.note}
              </p>
            )}
          </div>
        ))}

        {siblings.length > 0 && (
          <p className="pt-3 text-xs leading-loose tracking-[0.2em] text-slate-400 dark:text-slate-500">
            {t("siblings")}
            {siblings.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onGo(s.id);
                }}
                className="ml-3 cursor-pointer tracking-widest text-(--tone) transition-opacity hover:opacity-70"
              >
                {s.name}
              </button>
            ))}
          </p>
        )}
      </div>
    </>
  );
}

// ─── 宽屏：总图与厢图 ────────────────────────────────────────────────────────

function DesktopAtlas({
  places,
  placeById,
  siblingsOf,
  count,
  reduce,
}: {
  places: Place[];
  placeById: Map<number, Place>;
  siblingsOf: (p: Place) => Place[];
  count: string;
  reduce: boolean;
}) {
  const t = useTranslations("places");
  const [clusterId, setClusterId] = useState<ClusterId | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [hoverId, setHoverId] = useState<number | null>(null);

  const cluster = CLUSTERS.find((c) => c.id === clusterId) ?? null;
  const selected = selectedId ? (placeById.get(selectedId) ?? null) : null;
  const shown = hoverId ? (placeById.get(hoverId) ?? null) : selected;
  const kin = useMemo(
    () => new Set(selected ? siblingsOf(selected).map((p) => p.id) : []),
    [selected, siblingsOf],
  );

  const goPlace = useCallback((id: number) => {
    setClusterId(clusterOfPlace(id)?.id ?? null);
    setSelectedId(id);
    setHoverId(null);
  }, []);
  const openCluster = (id: ClusterId | null) => {
    setClusterId(id);
    setSelectedId(null);
    setHoverId(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selectedId !== null) setSelectedId(null);
      else if (clusterId !== null) setClusterId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, clusterId]);

  const threads = useMemo(() => {
    if (cluster) {
      return threadsOf(selected, places, (id) => {
        const s = cluster.stops.find((st) => st.id === id);
        return s ? { x: s.x, y: s.y } : null;
      });
    }
    return threadsOf(selected, places, (id) => {
      const s = OVERVIEW_STOPS.find((st) => st.id === id);
      if (s) return { x: s.x, y: s.y };
      const c = clusterOfPlace(id);
      return c ? { x: c.x, y: c.y } : null;
    });
  }, [selected, places, cluster]);

  const coastPath = useMemo(() => splineCenterPath(COASTLINE_PTS, 14), []);
  const dimmed = selected !== null;
  const view = cluster ? { x: 0, y: 0, ...cluster.view } : OVERVIEW_CROP;
  const stops: Stop[] = cluster ? cluster.stops : OVERVIEW_STOPS;
  const rivers = cluster ? cluster.rivers : OVERVIEW_RIVERS;
  const mountains = cluster ? cluster.mountains : OVERVIEW_MOUNTAINS;
  const prefix = cluster ? `plain-${cluster.id}` : "plain-ov";

  const tabs: { id: ClusterId | null; label: string }[] = [
    { id: null, label: "总图" },
    ...CLUSTERS.map((c) => ({ id: c.id, label: c.name })),
  ];

  return (
    <div className="relative mx-auto hidden min-h-svh max-w-[1600px] gap-x-14 px-10 pt-20 lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] xl:px-14">
      <aside className="sticky top-20 flex h-[calc(100svh-5rem)] flex-col py-12">
        <nav
          aria-label="图幅"
          className="flex flex-wrap items-center gap-x-2.5 text-xs tracking-widest"
        >
          {tabs.map((tab, i) => (
            <span key={tab.label} className="flex items-center gap-x-2.5">
              {i > 0 && (
                <span aria-hidden className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
              )}
              <button
                type="button"
                aria-pressed={clusterId === tab.id}
                onClick={() => openCluster(tab.id)}
                className={`cursor-pointer transition-colors ${
                  clusterId === tab.id
                    ? "text-(--tone)"
                    : "text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            </span>
          ))}
        </nav>

        <div className="mt-auto">
          <AnimatePresence mode="wait" initial={false}>
            {shown ? (
              <motion.div
                key={shown.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.3, ease: EASE }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-xs tracking-[0.35em] text-(--tone)">
                    {shown.region}
                  </p>
                  {selected && (
                    <button
                      type="button"
                      onClick={() => setSelectedId(null)}
                      className="cursor-pointer text-xs tracking-widest text-slate-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-200"
                    >
                      收起
                    </button>
                  )}
                </div>
                <h2 className="mt-3 mb-8 font-serif text-4xl font-semibold leading-[1.1] tracking-tight text-balance text-slate-900 dark:text-slate-50">
                  {shown.fullName ?? shown.name}
                </h2>
                <PlainReading
                  place={shown}
                  siblings={siblingsOf(shown)}
                  onGo={goPlace}
                />
              </motion.div>
            ) : cluster ? (
              <motion.div
                key={`cluster-${cluster.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3, ease: EASE }}
              >
                <p className="text-xs tracking-[0.35em] text-(--tone)">
                  {cluster.subtitle.replace(/厢图$/, "")}
                </p>
                <h1 className="mt-3 font-calligraphy text-7xl leading-none text-slate-900 dark:text-slate-50">
                  {cluster.name}
                </h1>
                <p className="mt-6 font-kaiti text-base leading-[2.05] text-slate-600 dark:text-slate-400">
                  {cluster.placeIds.length} 处挤在一段水上，总图放不下，单独排成这一幅。
                </p>
                <button
                  type="button"
                  onClick={() => openCluster(null)}
                  className="mt-6 cursor-pointer text-xs tracking-widest text-(--tone) transition-opacity hover:opacity-70"
                >
                  ← 回总图
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="intro"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3, ease: EASE }}
              >
                <h1 className="font-calligraphy text-8xl leading-none text-slate-900 [writing-mode:vertical-rl] dark:text-slate-50">
                  {t("title")}
                </h1>
                <p className="mt-10 font-kaiti text-lg leading-[2.05] text-slate-700 dark:text-slate-300">
                  {t("tagline")}
                </p>
                <p className="mt-5 text-xs tracking-[0.25em] text-slate-400 dark:text-slate-500">
                  {count}
                </p>
                <p className="mt-1.5 text-xs tracking-[0.25em] text-slate-400 dark:text-slate-500">
                  {t("credit")}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </aside>

      <main
        className="flex min-w-0 flex-col items-center justify-center py-8"
        onClick={() => setSelectedId(null)}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={cluster ? cluster.id : "overview"}
            initial={{ opacity: 0, scale: cluster ? 0.97 : 0.99 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.4, ease: EASE }}
            className="w-full"
          >
            <svg
              viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
              role="group"
              aria-label={cluster ? `${cluster.name}厢图` : "河图志总图"}
              className="mx-auto block h-auto max-h-[calc(100svh-9rem)] w-full select-none"
            >
              <MapDefs prefix={prefix} />

              <g
                className="transition-opacity duration-500"
                style={{ opacity: dimmed ? 0.45 : 1 }}
              >
                {mountains.map((m) => (
                  <Mountain key={m.id} m={m} prefix={prefix} />
                ))}
              </g>

              {!cluster && (
                <g
                  className="transition-opacity duration-500"
                  style={{ opacity: dimmed ? 0.35 : 1 }}
                >
                  <path
                    d={coastPath}
                    fill="none"
                    stroke="var(--tone)"
                    strokeOpacity={0.35}
                    strokeWidth={1.1}
                    strokeDasharray="6 6"
                  />
                  {SEA_RIPPLES.map((w, i) => (
                    <SeaWave key={i} {...w} />
                  ))}
                  {OVERVIEW_SEAS.map((s) => (
                    <g
                      key={s.name}
                      className="fill-(--tone) font-serif"
                      style={{ fontSize: 15, opacity: 0.55 }}
                    >
                      {[...s.name].map((ch, i) => (
                        <text key={i} x={s.x} y={s.y + i * 18} textAnchor="middle">
                          {ch}
                        </text>
                      ))}
                    </g>
                  ))}
                </g>
              )}

              {!cluster && (
                <Lake
                  d={DONGTING_LAKE_PATH}
                  prefix={prefix}
                  dimmed={dimmed}
                  inner="translate(695 572) scale(0.76) translate(-695 -572)"
                />
              )}

              {rivers.map((r) => (
                <PlainRiver
                  key={r.id}
                  river={r}
                  dimmed={dimmed}
                  reduce={reduce}
                  labelSize={
                    cluster ? { large: 26, small: 15 } : { large: 30, small: 16 }
                  }
                />
              ))}

              {cluster?.islets?.map((d, i) => (
                <path
                  key={i}
                  d={d}
                  className="fill-[#FAFAFA] transition-opacity duration-500 dark:fill-[#0B0F19]"
                  stroke="var(--tone)"
                  strokeOpacity={0.6}
                  strokeWidth={1}
                  style={{ opacity: dimmed ? 0.4 : 1 }}
                />
              ))}

              <AnimatePresence>
                {threads.map((th) => (
                  <Thread key={th.key} from={th.from} to={th.to} reduce={reduce} />
                ))}
              </AnimatePresence>

              {!cluster &&
                CLUSTERS.map((c) => (
                  <ClusterMark
                    key={c.id}
                    cluster={c}
                    lit={c.placeIds.some((id) => kin.has(id))}
                    dimmed={dimmed}
                    onOpen={() => openCluster(c.id)}
                  />
                ))}

              {stops.map((stop) => {
                const place = placeById.get(stop.id);
                if (!place) return null;
                return (
                  <StopMark
                    key={stop.id}
                    stop={stop}
                    name={place.name}
                    ariaLabel={place.fullName ?? place.name}
                    state={stateOf(stop.id, selectedId, kin)}
                    fontSize={cluster ? 17 : 19}
                    hitRadius={20}
                    onHover={(on) => setHoverId(on ? stop.id : null)}
                    onPick={() =>
                      setSelectedId((cur) => (cur === stop.id ? null : stop.id))
                    }
                  />
                );
              })}
            </svg>
          </motion.div>
        </AnimatePresence>

        <p className="mt-4 text-xs tracking-[0.25em] text-slate-400 dark:text-slate-500">
          {cluster
            ? "点地名读词句 · Esc 回总图"
            : "点地名读词句 · 点长沙、沅陵、赣州展开厢图"}
        </p>
      </main>
    </div>
  );
}

// ─── 窄屏：一整幅竖轴 ────────────────────────────────────────────────────────

/** 竖轴的画幅：上面原本留给题签的一截由 HTML 卷首代替，下面的落款也是 */
const AXIS = { y: 200, height: 3240 };
const AXIS_FONT = 17;
/** 地名不能写出画幅；写不下就换到另一边 */
const AXIS_EDGE = 8;

const TOP_ID = SONG_TITLE_ID;

const AXIS_SECTIONS = [
  { id: TOP_ID, label: "卷首" },
  // 顶栏左边还有站名，窄屏只放得下两个字
  ...HANGING_CHAPTERS.map((c) => ({ id: `axis-${c.id}`, label: c.name.slice(0, 2) })),
];

const AXIS_STOPS: Stop[] = HANGING_STOPS;

/** 字号比 M1 大，先估出地名的宽度，写出画幅的换一边 */
function fitStop(s: Stop, name: string): Stop {
  if (s.dir !== "l" && s.dir !== "r") return s;
  const w = GAP + [...name].length * AXIS_FONT;
  if (s.dir === "r" && s.x + w > HANGING_W - AXIS_EDGE) return { ...s, dir: "l" };
  if (s.dir === "l" && s.x - w < AXIS_EDGE) return { ...s, dir: "r" };
  return s;
}

function MobileAxis({
  places,
  placeById,
  siblingsOf,
  count,
  reduce,
}: {
  places: Place[];
  placeById: Map<number, Place>;
  siblingsOf: (p: Place) => Place[];
  count: string;
  reduce: boolean;
}) {
  const t = useTranslations("places");
  const isNarrow = useMediaQuery("(max-width: 1023px)");
  const svgRef = useRef<SVGSVGElement>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = selectedId ? (placeById.get(selectedId) ?? null) : null;
  const kin = useMemo(
    () => new Set(selected ? siblingsOf(selected).map((p) => p.id) : []),
    [selected, siblingsOf],
  );

  const stops = useMemo(
    () =>
      AXIS_STOPS.map((s) => {
        const place = placeById.get(s.id);
        return place ? fitStop(s, place.name) : s;
      }),
    [placeById],
  );
  const stopById = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);

  const placed = useMemo(() => new Set(stops.map((s) => s.id)), [stops]);
  const elsewhere = places.filter((p) => !placed.has(p.id));

  // 选中的一站挪到屏幕上部约四分之一处，底部面板升起来也盖不住它和同曲的弧线
  const reveal = useCallback(
    (id: number) => {
      const stop = stopById.get(id);
      const svg = svgRef.current;
      if (!stop || !svg) return;
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / HANGING_W;
      const top =
        rect.top + window.scrollY + (stop.y - AXIS.y) * scale - window.innerHeight * 0.26;
      window.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
    },
    [stopById, reduce],
  );

  const pick = (id: number) => {
    setSelectedId(id);
    reveal(id);
  };

  // 同曲弧线往中线外侧拱开，不压地名
  const threads = useMemo(() => {
    if (!selected) return [];
    return threadsOf(selected, places, (id) => {
      const s = stopById.get(id);
      return s ? { x: s.x, y: s.y } : null;
    }).map((th) => {
      const [a, b] = th.from.y <= th.to.y ? [th.from, th.to] : [th.to, th.from];
      const bulge = Math.min(110, 34 + (b.y - a.y) * 0.16);
      const side = a.x + b.x > HANGING_W ? -1 : 1;
      return {
        ...th,
        ctrl: { x: (a.x + b.x) / 2 + side * bulge, y: (a.y + b.y) / 2 },
      };
    });
  }, [selected, places, stopById]);

  const dimmed = selected !== null;
  const prefix = "plain-axis";

  return (
    <div className="lg:hidden">
      <main className="pt-32 pb-24">
        <header className="flex items-end gap-6 px-6">
          <h1
            id={TOP_ID}
            className="shrink-0 font-calligraphy text-7xl leading-none text-slate-900 [writing-mode:vertical-rl] dark:text-slate-50"
          >
            {t("title")}
          </h1>
          <div className="min-w-0 pb-1">
            <p className="font-kaiti text-base leading-[2.05] text-slate-700 dark:text-slate-300">
              {t("tagline")}
            </p>
            <p className="mt-3 text-xs leading-loose tracking-[0.2em] text-slate-400 dark:text-slate-500">
              {count}
              <br />
              {t("credit")}
            </p>
          </div>
        </header>

        <p className="mt-12 text-center text-xs tracking-[0.3em] text-slate-400 dark:text-slate-500">
          自入海口溯流而上 · 点地名读词句
        </p>

        {/* 各段的锚点叠在图上，顶栏目录按它们跳转、标出读到哪一段 */}
        <div className="relative mt-2" onClick={() => setSelectedId(null)}>
          {HANGING_CHAPTERS.map((ch) => (
            <div
              key={ch.id}
              id={`axis-${ch.id}`}
              aria-hidden
              className="pointer-events-none absolute inset-x-0"
              style={{ top: `${((ch.y - 60 - AXIS.y) / AXIS.height) * 100}%` }}
            />
          ))}
          <svg
            ref={svgRef}
            viewBox={`0 ${AXIS.y} ${HANGING_W} ${AXIS.height}`}
            role="group"
            aria-label="河图志 · 溯洄"
            className="mx-auto block h-auto w-full max-w-md select-none"
          >
            <MapDefs prefix={prefix} />

            {/* 入海口的海波 */}
            <g style={{ opacity: dimmed ? 0.35 : 1 }}>
              <SeaWave x={215} y={222} scale={1.3} />
            </g>

            <g
              className="transition-opacity duration-500"
              style={{ opacity: dimmed ? 0.45 : 1 }}
            >
              {HANGING_MOUNTAINS.map((m) => (
                <Mountain key={m.id} m={m} prefix={prefix} />
              ))}
            </g>

            {/* 段名：贴着画幅边竖写的刻本大字，只作分段的提示 */}
            <g
              className="pointer-events-none transition-opacity duration-500"
              style={{ opacity: dimmed ? 0.12 : 0.4 }}
            >
              {HANGING_CHAPTERS.map((ch) => {
                const x = ch.side === "r" ? 396 : 24;
                return (
                  <g key={ch.id}>
                    <g
                      className="fill-slate-900 font-calligraphy dark:fill-slate-100"
                      style={{ fontSize: 22 }}
                    >
                      {[...ch.name].map((c, i) => (
                        <text key={i} x={x} y={ch.y + i * 24} textAnchor="middle">
                          {c}
                        </text>
                      ))}
                    </g>
                    <line
                      x1={x}
                      y1={ch.y + 100}
                      x2={x}
                      y2={ch.y + 130}
                      stroke="var(--tone)"
                      strokeWidth={0.9}
                    />
                  </g>
                );
              })}
            </g>

            <ellipse
              cx={210}
              cy={1322}
              rx={44}
              ry={26}
              fill={`url(#${prefix}-lake)`}
              stroke="var(--tone)"
              strokeOpacity={0.4}
              strokeWidth={0.8}
              className="transition-opacity duration-500"
              style={{ opacity: dimmed ? 0.4 : 1 }}
            />

            {HANGING_RIVERS.map((r) => (
              <PlainRiver
                key={r.id}
                river={r}
                dimmed={dimmed}
                reduce={reduce}
                labelSize={{ large: 24, small: 14 }}
              />
            ))}

            <AnimatePresence>
              {threads.map((th) => (
                <Thread
                  key={th.key}
                  from={th.from}
                  to={th.to}
                  ctrl={th.ctrl}
                  reduce={reduce}
                />
              ))}
            </AnimatePresence>

            {stops.map((stop) => {
              const place = placeById.get(stop.id);
              if (!place) return null;
              return (
                <StopMark
                  key={stop.id}
                  stop={stop}
                  name={place.name}
                  ariaLabel={place.fullName ?? place.name}
                  state={stateOf(stop.id, selectedId, kin)}
                  fontSize={AXIS_FONT}
                  hitRadius={19}
                  onPick={() => pick(stop.id)}
                />
              );
            })}
          </svg>
        </div>

        <p className="mt-10 text-center font-kaiti text-sm text-slate-400 dark:text-slate-500">
          到此已是源头
        </p>

        {elsewhere.length > 0 && (
          <p className="mt-10 px-6 text-xs leading-loose tracking-[0.2em] text-slate-400 dark:text-slate-500">
            {t("elsewhere")}
            {elsewhere.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedId(p.id)}
                className="ml-3 cursor-pointer tracking-widest text-(--tone)"
              >
                {p.name}
              </button>
            ))}
          </p>
        )}
      </main>

      {isNarrow && (
        <Drawer
          open={selected !== null}
          onOpenChange={(next) => {
            if (!next) setSelectedId(null);
          }}
        >
          {/* 遮罩不着色：面板上方要露出这一站和同曲的弧线 */}
          <DrawerContent
            transparentBackdrop
            className="max-h-[58dvh]"
            title={selected ? (selected.fullName ?? selected.name) : ""}
            description={selected ? `${selected.name}的词句与出处` : undefined}
          >
            {selected && (
              <div>
                <p className="mb-6 text-xs tracking-[0.2em] text-slate-400 dark:text-slate-500">
                  {selected.region}
                </p>
                <PlainReading
                  place={selected}
                  siblings={siblingsOf(selected)}
                  onGo={pick}
                  compact
                />
              </div>
            )}
          </DrawerContent>
        </Drawer>
      )}
    </div>
  );
}

// ─── 页面 ────────────────────────────────────────────────────────────────────

export default function PlainClient({ places }: { places: Place[] }) {
  const t = useTranslations("places");
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");

  const placeById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places],
  );
  const songCount = useMemo(
    () => new Set(places.flatMap((p) => [...songsOf(p)])).size,
    [places],
  );
  const siblingsOf = useCallback(
    (place: Place) => {
      const songs = songsOf(place);
      return places.filter(
        (p) => p.id !== place.id && p.entries.some((e) => songs.has(e.songId)),
      );
    },
    [places],
  );
  const count = t("count", { places: places.length, songs: songCount });

  return (
    <div
      className={`relative min-h-svh bg-[#FAFAFA] text-slate-800 dark:bg-[#0B0F19] dark:text-slate-200 ${THEME_VARS}`}
    >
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
              <LabModeNav active="plain" />
            </div>
            <div className="min-w-0 lg:hidden">
              <SectionPlaceNav
                title={t("title")}
                items={AXIS_SECTIONS}
                tocLabel="目录"
              />
            </div>
          </>
        }
      />
      <DesktopAtlas
        places={places}
        placeById={placeById}
        siblingsOf={siblingsOf}
        count={count}
        reduce={reduce}
      />
      <MobileAxis
        places={places}
        placeById={placeById}
        siblingsOf={siblingsOf}
        count={count}
        reduce={reduce}
      />
    </div>
  );
}
