"use client";

/**
 * 素本舆图（/lab/places/plain）：绢本舆图去掉绢本。
 *
 * 留下的是构图：提按变宽的河、总图加三幅厢图、同曲弧线、左栏竖排词句。
 * 去掉的是道具：米黄底、朱砂、边框、噪点、远山、海波纹、印章、四种地标符。
 * 颜色回到全站：页面底色、slate 文字、唯一的强调色 --tone（河也用它）。地点只画一道短横，
 * 与 docs/PLACES.md 里详情页旁注标地点的那一笔相同。
 *
 * 窄屏不拖不缩：整页往下读，每个地域一节，节首是一幅按手机竖幅排的小图，下面是地点与引句；
 * 点地名从底部面板读词句。地域的跳转交给顶栏的目录（PlaceNav）。
 */

import SectionHeading from "@/components/detail/SectionHeading";
import { SONG_TITLE_ID, SectionPlaceNav } from "@/components/detail/SectionNav";
import TopBar from "@/components/shared/topbar/TopBar";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { useMediaQuery } from "@/hooks/ui/useMediaQuery";
import { Link } from "@/i18n/navigation";
import type { Place } from "@/lib/places/types";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CLUSTERS,
  COASTLINE_PTS,
  DONGTING_LAKE_PATH,
  OVERVIEW_RIVERS,
  OVERVIEW_SEAS,
  OVERVIEW_STOPS,
  clusterOfPlace,
  type AtlasCluster,
  type ClusterId,
  type LabelDir,
  type OrganicRiver,
} from "./atlas-data";
import { FOLIO_H, FOLIO_PAGES, FOLIO_W, type FolioPage } from "./mobile-data";
import {
  LabModeNav,
  brushRiverPath,
  phrases,
  splineCenterPath,
} from "./shared";

const EASE = [0.23, 1, 0.32, 1] as const;

/** 总图的画幅四周空着一大圈，裁到水系的范围，地名才放得大 */
const OVERVIEW_CROP = { x: 100, y: 30, width: 1340, height: 900 };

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

/** 河：提按变宽的河身，只用强调色一种颜色；古河道与海岸是虚线 */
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
  const label = river.label;
  const size = label?.large ? labelSize.large : labelSize.small;
  const labelClass = label?.large
    ? "fill-(--tone) font-serif font-semibold"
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
          className="stroke-slate-300 dark:stroke-slate-700"
          strokeWidth={1.4}
          strokeDasharray="4 6"
          strokeLinecap="round"
        />
      ) : (
        <path d={body} fill="var(--tone)" opacity={0.82} />
      )}

      {label &&
        (label.vertical ? (
          <g className={labelClass} style={{ fontSize: size, opacity: 0.8 }}>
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
              opacity: 0.8,
              letterSpacing: label.large ? "0.08em" : "0.2em",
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
      <circle cx={x} cy={y} r={hitRadius} fill="transparent" />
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

/** 总图上的厢图入口：一个空心小圈加地名，点开换成厢图 */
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
  const tx = left ? x - 16 : x + 16;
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
      <circle cx={x} cy={y} r={34} fill="transparent" />
      <circle
        cx={x}
        cy={y}
        r={7}
        className="fill-[#FAFAFA] dark:fill-[#0B0F19]"
        stroke="var(--tone)"
        strokeWidth={1.6}
      />
      <text
        x={tx}
        y={y + 7}
        textAnchor={left ? "end" : "start"}
        className={`font-serif font-semibold transition-colors duration-300 group-hover:fill-(--tone) ${
          lit ? "fill-(--tone)" : "fill-slate-900 dark:fill-slate-100"
        }`}
        style={{ fontSize: 24 }}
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

/** 同一首歌的两站之间的弧线 */
function Thread({ from, to, reduce }: { from: Pt; to: Pt; reduce: boolean }) {
  const [a, b] = from.x <= to.x ? [from, to] : [to, from];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const bulge = Math.min(95, dist * 0.22);
  const cx = (a.x + b.x) / 2 + (dy / dist) * bulge;
  const cy = (a.y + b.y) / 2 - (dx / dist) * bulge;
  return (
    <motion.path
      d={`M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`}
      fill="none"
      stroke="var(--tone)"
      strokeWidth={1.3}
      strokeDasharray="4 5"
      strokeLinecap="round"
      initial={{ pathLength: 0, opacity: 0 }}
      animate={{ pathLength: 1, opacity: 0.75 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduce ? 0 : 0.6, ease: EASE }}
    />
  );
}

/** 湖与江心洲：湖是一层极淡的强调色，洲是页面底色挖出来的 */
function Water({
  d,
  kind,
  dimmed,
  transform,
}: {
  d: string;
  kind: "lake" | "islet";
  dimmed: boolean;
  transform?: string;
}) {
  return kind === "lake" ? (
    <path
      d={d}
      transform={transform}
      fill="var(--tone)"
      fillOpacity={0.1}
      stroke="var(--tone)"
      strokeOpacity={0.45}
      strokeWidth={1}
      className="transition-opacity duration-500"
      style={{ opacity: dimmed ? 0.4 : 1 }}
    />
  ) : (
    <path
      d={d}
      transform={transform}
      className="fill-[#FAFAFA] transition-opacity duration-500 dark:fill-[#0B0F19]"
      stroke="var(--tone)"
      strokeOpacity={0.6}
      strokeWidth={1}
      style={{ opacity: dimmed ? 0.4 : 1 }}
    />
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

/** 一处地点在目录里的一行引句：取第一句；没有挂句的只写歌名 */
function firstQuote(place: Place): { quote: string | null; title: string } {
  const entry = place.entries.find((e) => e.verses.length > 0);
  if (entry) return { quote: entry.verses[0].text, title: entry.title };
  return { quote: null, title: place.entries[0]?.title ?? "" };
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

  const tabs: { id: ClusterId | null; label: string }[] = [
    { id: null, label: "总图" },
    ...CLUSTERS.map((c) => ({ id: c.id, label: c.name })),
  ];

  return (
    <div className="mx-auto hidden min-h-svh max-w-[1600px] gap-x-14 px-10 pt-20 lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] xl:px-14">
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
                <h1 className="mt-3 font-serif text-6xl font-semibold leading-[1.1] tracking-tight text-slate-900 dark:text-slate-50">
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
              {!cluster && (
                <g
                  className="transition-opacity duration-500"
                  style={{ opacity: dimmed ? 0.4 : 1 }}
                >
                  <path
                    d={coastPath}
                    fill="none"
                    className="stroke-slate-300 dark:stroke-slate-700"
                    strokeWidth={1.2}
                    strokeDasharray="5 7"
                  />
                  {OVERVIEW_SEAS.map((s) => (
                    <g
                      key={s.name}
                      className="fill-slate-400 font-serif dark:fill-slate-500"
                      style={{ fontSize: 15 }}
                    >
                      {[...s.name].map((ch, i) => (
                        <text key={i} x={s.x} y={s.y + i * 18} textAnchor="middle">
                          {ch}
                        </text>
                      ))}
                    </g>
                  ))}
                  <Water d={DONGTING_LAKE_PATH} kind="lake" dimmed={false} />
                </g>
              )}

              {rivers.map((r) => (
                <PlainRiver
                  key={r.id}
                  river={r}
                  dimmed={dimmed}
                  reduce={reduce}
                  labelSize={
                    cluster ? { large: 24, small: 15 } : { large: 30, small: 16 }
                  }
                />
              ))}

              {cluster?.islets?.map((d, i) => (
                <Water key={i} d={d} kind="islet" dimmed={dimmed} />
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

// ─── 窄屏：一节一个地域 ──────────────────────────────────────────────────────

const TOP_ID = SONG_TITLE_ID;

const MOBILE_SECTIONS = [
  { id: TOP_ID, label: "卷首" },
  // 顶栏左边还有站名，窄屏只放得下两个字
  ...FOLIO_PAGES.map((p) => ({ id: `region-${p.id}`, label: p.shortTitle })),
];

/** 窄屏卷首的小总图只当目录用：只画河，标地域名，不标地名。裁掉总图四周的空白 */
const MINI_VIEW = OVERVIEW_CROP;

/** 一处地点在总图上的位置：独立的站或它所在的厢图 */
function overviewCoord(id: number): Pt | null {
  const s = OVERVIEW_STOPS.find((st) => st.id === id);
  if (s) return { x: s.x, y: s.y };
  const c = clusterOfPlace(id);
  return c ? { x: c.x, y: c.y } : null;
}

/** 地域名写在它几处地点的中心；个别挤在一起的手动挪开 */
const REGION_NUDGE: Record<string, Pt> = {
  chutian: { x: 40, y: -70 },
  xiaoxiang: { x: 20, y: 70 },
  wuling: { x: -90, y: 40 },
};

function regionAnchor(page: FolioPage): Pt {
  const pts = page.stops
    .map((s) => overviewCoord(s.id))
    .filter((p): p is Pt => p !== null);
  const x = pts.reduce((a, p) => a + p.x, 0) / (pts.length || 1);
  const y = pts.reduce((a, p) => a + p.y, 0) / (pts.length || 1);
  const n = REGION_NUDGE[page.id] ?? { x: 0, y: 0 };
  return { x: x + n.x, y: y + n.y };
}

function MiniOverview({ onJump }: { onJump: (sectionId: string) => void }) {
  const coastPath = useMemo(() => splineCenterPath(COASTLINE_PTS, 14), []);
  const dots = useMemo(() => {
    const seen = new Set<string>();
    const out: Pt[] = [];
    for (const page of FOLIO_PAGES) {
      for (const s of page.stops) {
        const p = overviewCoord(s.id);
        if (!p) continue;
        const k = `${p.x},${p.y}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(p);
      }
    }
    return out;
  }, []);

  return (
    <svg
      viewBox={`${MINI_VIEW.x} ${MINI_VIEW.y} ${MINI_VIEW.width} ${MINI_VIEW.height}`}
      role="group"
      aria-label="地域"
      className="block h-auto w-full select-none"
    >
      <path
        d={coastPath}
        fill="none"
        className="stroke-slate-300 dark:stroke-slate-700"
        strokeWidth={3}
        strokeDasharray="10 14"
      />
      {OVERVIEW_RIVERS.filter((r) => !r.dashed).map((r) => (
        <path
          key={r.id}
          d={brushRiverPath(r.pts, r.mouthWidth * 1.6, 1.4, {
            bothTaper: r.bothTaper,
          })}
          fill="var(--tone)"
          opacity={0.35}
        />
      ))}
      {dots.map((p) => (
        <circle
          key={`${p.x},${p.y}`}
          cx={p.x}
          cy={p.y}
          r={7}
          className="fill-slate-400 dark:fill-slate-500"
        />
      ))}
      {FOLIO_PAGES.map((page) => {
        const a = regionAnchor(page);
        return (
          <g
            key={page.id}
            role="button"
            tabIndex={0}
            aria-label={`跳到${page.title}`}
            className="group cursor-pointer outline-none"
            onClick={() => onJump(`region-${page.id}`)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onJump(`region-${page.id}`);
              }
            }}
          >
            <rect
              x={a.x - 90}
              y={a.y - 60}
              width={180}
              height={90}
              fill="transparent"
            />
            <text
              x={a.x}
              y={a.y}
              textAnchor="middle"
              paintOrder="stroke"
              strokeWidth={14}
              strokeLinejoin="round"
              className="fill-slate-900 stroke-[#FAFAFA] font-serif font-semibold transition-colors group-hover:fill-(--tone) dark:fill-slate-100 dark:stroke-[#0B0F19]"
              style={{ fontSize: 54 }}
            >
              {page.shortTitle}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** 册页数据按 M2 的小字号排的，这里字大一号，个别地名要换一边写 */
const FOLIO_STOP_FIX: Record<number, Partial<Stop>> = {
  43: { dir: "r" }, // 长白山：写在上方会压住「松花江」
};

const FOLIO_FONT = 17;

/** 册页画幅按 3:4 留了大片空白；按河、地名与河名实际占到的范围裁紧，图就不会和列表隔得太远 */
function folioBounds(page: FolioPage, stops: Stop[]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const r of page.rivers) {
    for (const [x, y] of r.pts) add(x, y);
    if (r.label) {
      const n = [...r.name].length;
      const size = r.label.large ? 22 : 14;
      if (r.label.vertical) {
        add(r.label.x, r.label.y - size);
        add(r.label.x, r.label.y + n * (size + 2));
      } else {
        add(r.label.x, r.label.y - size);
        add(r.label.x + n * size * 1.2, r.label.y);
      }
    }
  }
  for (const w of page.waterShapes ?? []) {
    const nums = w.d.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    for (let i = 0; i + 1 < nums.length; i += 2) add(nums[i], nums[i + 1]);
  }
  for (const st of stops) {
    const len = 4 * (FOLIO_FONT + 1.5) + GAP;
    add(st.x, st.y);
    if (st.dir === "r") add(st.x + len + 10, st.y);
    if (st.dir === "l") add(st.x - len - 10, st.y);
    if (st.dir === "a") add(st.x, st.y - (st.vertical ? len : GAP + FOLIO_FONT));
    if (st.dir === "b") add(st.x, st.y + (st.vertical ? len : GAP + FOLIO_FONT));
  }
  const pad = 16;
  return {
    x: Math.max(0, x0 - pad),
    y: Math.max(0, y0 - pad),
    width: Math.min(FOLIO_W, x1 + pad) - Math.max(0, x0 - pad),
    height: Math.min(FOLIO_H, y1 + pad) - Math.max(0, y0 - pad),
  };
}

/** 一个地域的小图：手机竖幅原样排，不拖不缩 */
function FolioMap({
  page,
  placeById,
  selectedId,
  kin,
  reduce,
  onPick,
  places,
}: {
  page: FolioPage;
  placeById: Map<number, Place>;
  selectedId: number | null;
  kin: Set<number>;
  reduce: boolean;
  onPick: (id: number) => void;
  places: Place[];
}) {
  const stops = useMemo<Stop[]>(
    () => page.stops.map((s) => ({ ...s, ...FOLIO_STOP_FIX[s.id] })),
    [page],
  );
  const box = useMemo(() => folioBounds(page, stops), [page, stops]);
  const here = page.stops.some((s) => s.id === selectedId);
  const dimmed = selectedId !== null && here;
  const selected = here && selectedId ? (placeById.get(selectedId) ?? null) : null;
  const threads = useMemo(
    () =>
      threadsOf(selected, places, (id) => {
        const s = stops.find((st) => st.id === id);
        return s ? { x: s.x, y: s.y } : null;
      }),
    [selected, places, stops],
  );

  return (
    <svg
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      role="group"
      aria-label={`${page.title}图`}
      className="mx-auto block h-auto w-full max-w-md select-none"
    >
      {page.waterShapes?.map((w, i) => (
        <Water key={i} d={w.d} kind={w.kind} dimmed={dimmed} />
      ))}
      {page.rivers.map((r) => (
        <PlainRiver
          key={r.id}
          river={r}
          dimmed={dimmed}
          reduce={reduce}
          labelSize={{ large: 22, small: 14 }}
        />
      ))}
      <AnimatePresence>
        {threads.map((th) => (
          <Thread key={th.key} from={th.from} to={th.to} reduce={reduce} />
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
            state={here ? stateOf(stop.id, selectedId, kin) : kin.has(stop.id) ? "kin" : "rest"}
            fontSize={FOLIO_FONT}
            hitRadius={22}
            onPick={() => onPick(stop.id)}
          />
        );
      })}
    </svg>
  );
}

function PlaceRow({
  place,
  state,
  onPick,
}: {
  place: Place;
  state: StopState;
  onPick: () => void;
}) {
  const t = useTranslations("places");
  const { quote, title } = firstQuote(place);
  const venue = !quote && place.entries[0]?.relation === "venue";
  const lit = state === "current" || state === "kin";
  return (
    <li id={`place-${place.id}`}>
      <button
        type="button"
        aria-pressed={state === "current"}
        onClick={onPick}
        className="block w-full cursor-pointer py-3.5 text-left"
      >
        <span className="flex items-baseline justify-between gap-4">
          <span
            className={`min-w-0 font-serif text-[17px] transition-colors ${
              lit
                ? "text-(--tone)"
                : "text-slate-900 dark:text-slate-100"
            } ${state === "current" ? "font-semibold" : ""}`}
          >
            {place.name}
          </span>
          <span className="shrink-0 text-xs tracking-[0.2em] text-slate-400 dark:text-slate-500">
            {place.region.split(" · ").slice(-1)[0]}
          </span>
        </span>
        <span className="mt-1 block font-kaiti text-sm leading-[1.85] text-slate-500 wrap-break-word dark:text-slate-400">
          {quote ? `「${quote}」` : venue ? `${t("venue")} ` : ""}
          <span className="text-slate-400 dark:text-slate-500">《{title}》</span>
        </span>
      </button>
    </li>
  );
}

function MobileAtlas({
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
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = selectedId ? (placeById.get(selectedId) ?? null) : null;
  const kin = useMemo(
    () => new Set(selected ? siblingsOf(selected).map((p) => p.id) : []),
    [selected, siblingsOf],
  );

  const placed = useMemo(
    () => new Set(FOLIO_PAGES.flatMap((p) => p.stops.map((s) => s.id))),
    [],
  );
  const elsewhere = places.filter((p) => !placed.has(p.id));

  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    window.scrollTo({
      top: el.getBoundingClientRect().top + window.scrollY - 80,
      behavior: reduce ? "auto" : "smooth",
    });
  };

  // 在面板里点「同一首歌还到过」：换成那一处，并把页面挪到它那一行，收起面板时正好看到
  const goSibling = (id: number) => {
    setSelectedId(id);
    document
      .getElementById(`place-${id}`)
      ?.scrollIntoView({ block: "center", behavior: "auto" });
  };

  return (
    <div className="lg:hidden">
      <main className="px-6 pt-32 pb-32">
        <header className="flex items-end gap-6">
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

        <div className="mt-14">
          <MiniOverview onJump={jump} />
          <p className="mt-3 text-center text-xs tracking-[0.25em] text-slate-400 dark:text-slate-500">
            点地域名跳到那一节
          </p>
        </div>

        {FOLIO_PAGES.map((page) => {
          const rows = page.stops
            .map((s) => placeById.get(s.id))
            .filter((p): p is Place => p !== undefined);
          return (
            <section
              key={page.id}
              id={`region-${page.id}`}
              className="pt-16"
            >
              <SectionHeading label={page.title}>
                <span className="text-xs tracking-[0.2em] text-slate-400 dark:text-slate-500">
                  {rows.length} 处
                </span>
              </SectionHeading>
              <p className="mt-3 text-xs tracking-[0.25em] text-slate-400 dark:text-slate-500">
                {page.subtitle}
              </p>
              <div className="mt-6">
                <FolioMap
                  page={page}
                  placeById={placeById}
                  selectedId={selectedId}
                  kin={kin}
                  reduce={reduce}
                  places={places}
                  onPick={setSelectedId}
                />
              </div>
              <ul className="mt-4 divide-y divide-slate-200/70 dark:divide-slate-800">
                {rows.map((place) => (
                  <PlaceRow
                    key={place.id}
                    place={place}
                    state={stateOf(place.id, selectedId, kin)}
                    onPick={() => setSelectedId(place.id)}
                  />
                ))}
              </ul>
            </section>
          );
        })}

        {elsewhere.length > 0 && (
          <section className="pt-16">
            <SectionHeading label={t("elsewhere")} />
            <ul className="mt-6 divide-y divide-slate-200/70 dark:divide-slate-800">
              {elsewhere.map((place) => (
                <PlaceRow
                  key={place.id}
                  place={place}
                  state={stateOf(place.id, selectedId, kin)}
                  onPick={() => setSelectedId(place.id)}
                />
              ))}
            </ul>
          </section>
        )}
      </main>

      {isNarrow && (
        <Drawer
          open={selected !== null}
          onOpenChange={(next) => {
            if (!next) setSelectedId(null);
          }}
        >
          <DrawerContent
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
                  onGo={goSibling}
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
    <div className="min-h-svh bg-[#FAFAFA] text-slate-800 dark:bg-[#0B0F19] dark:text-slate-200">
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
                items={MOBILE_SECTIONS}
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
      <MobileAtlas
        places={places}
        placeById={placeById}
        siblingsOf={siblingsOf}
        count={count}
        reduce={reduce}
      />
    </div>
  );
}
