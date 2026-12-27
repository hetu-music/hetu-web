"use client";

import { cn } from "@/lib/utils/utils";
import { memo, useState } from "react";
import { DATA, type Passage, PASSAGES, type Track, TRACKS } from "./content";
import {
  barAt,
  clock,
  contourPath,
  noteName,
  passageEnd,
  passageStart,
  ribbonPath,
} from "./scale";

const pct = (time: number) => `${(time / DATA.duration) * 100}%`;

/** 旋律图的纵向范围（MIDI），比实际音域上下各宽一点 */
const LOW = 48;
const HIGH = 71;
const melodyY = (midi: number) => ((HIGH - midi) / (HIGH - LOW)) * 100;
/** 参考线画在主音上：F3、F4 */
const TONICS = [53, 65];

const GRID =
  "grid grid-cols-[2.5rem_minmax(0,1fr)] md:grid-cols-[4rem_minmax(0,1fr)] gap-x-3";

function lineAt(time: number): string | null {
  for (const line of DATA.lines) {
    const last = line.chars[line.chars.length - 1];
    if (time >= line.chars[0][1] - 0.1 && time <= last[1] + last[2] + 0.2)
      return line.text;
  }
  return null;
}

function Plot({ children }: { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full"
    >
      {children}
    </svg>
  );
}

const MelodyPlot = memo(function MelodyPlot() {
  // 全曲压在一屏里，隔一点取一个就够
  const values = DATA.contour.values.filter((_, i) => i % 2 === 0);
  return (
    <Plot>
      <path
        d={contourPath(values, 1000, melodyY)}
        vectorEffect="non-scaling-stroke"
        className="fill-none stroke-(--tone)"
        strokeWidth={1.25}
        strokeLinejoin="round"
      />
    </Plot>
  );
});

const TrackPlot = memo(function TrackPlot({ track }: { track: Track }) {
  if (track.envelope) {
    return (
      <Plot>
        <path
          d={ribbonPath(DATA.envelopes[track.envelope], 1000)}
          className="fill-(--tone)/55"
        />
      </Plot>
    );
  }
  return track.spans?.map(([from, to]) => (
    <span
      key={from}
      className={cn(
        "absolute top-1/2 border-t-2",
        track.basis === "unsure"
          ? "border-dashed border-slate-400 dark:border-slate-500"
          : "border-slate-500 dark:border-slate-400",
      )}
      style={{ left: pct(from), width: pct(to - from) }}
    />
  ));
});

/** 总览：段落、旋律与各声部在同一条时间轴上，拖动或移过时读出那一刻 */
export default function Overview({
  selected,
  onSelect,
}: {
  selected: Passage;
  onSelect: (p: Passage) => void;
}) {
  const [cursor, setCursor] = useState<number | null>(null);

  const at = cursor === null ? null : Math.min(cursor, DATA.duration - 0.1);
  const passage = at === null ? null : PASSAGES.find((p) => at < passageEnd(p));
  const pitch =
    at === null
      ? null
      : (DATA.contour.values[Math.round(at / DATA.contour.step)] ?? null);
  const line = at === null ? null : lineAt(at);

  return (
    <div>
      {/* 读数单独占一行，高度固定，移动时图不会上下跳 */}
      <p className="h-6 flex items-baseline gap-x-4 text-xs text-ink-muted tabular-nums whitespace-nowrap overflow-hidden">
        {at === null ? (
          <span className="text-ink-meta">
            在图上移动或拖动，读出那一刻；点段名看细节
          </span>
        ) : (
          <>
            <span className="text-(--tone) w-8 shrink-0">{clock(at)}</span>
            <span className="shrink-0">
              第 {barAt(at)} 小节 · {passage?.label}
            </span>
            {pitch !== null && (
              <span className="w-7 shrink-0">{noteName(pitch)}</span>
            )}
            {line && (
              <span className="font-serif text-sm text-ink-body truncate">
                {line}
              </span>
            )}
          </>
        )}
      </p>

      {/* 段落 */}
      <div className={cn(GRID, "mt-4")}>
        <span className="self-end pb-1.5 text-[11px] text-ink-meta">段落</span>
        <div className="relative h-9">
          {PASSAGES.map((p) => {
            const active = p.id === selected.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(p)}
                className={cn(
                  "absolute inset-y-0 border-b pb-1.5 flex items-end justify-start text-[11px] md:text-xs md:tracking-widest whitespace-nowrap transition-colors",
                  active
                    ? "text-(--tone) border-(--tone)"
                    : "text-ink-muted border-slate-200 dark:border-slate-800 hover:text-ink",
                )}
                style={{
                  left: pct(passageStart(p)),
                  width: `calc(${pct(passageEnd(p) - passageStart(p))} - 3px)`,
                }}
              >
                {/* 窄屏放不下「主歌一」，只留前两字；间奏、尾奏太短，只写一字 */}
                <span className="md:hidden">
                  {p.label.slice(0, p.bars < 9 ? 1 : 2)}
                </span>
                <span className="hidden md:inline">
                  {p.id === "outro" ? "尾" : p.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={GRID}>
        <div className="flex flex-col text-[11px] text-ink-meta">
          <div className="relative h-28 md:h-36">
            <span className="absolute top-3">旋律</span>
            {TONICS.map((m) => (
              <span
                key={m}
                className="absolute right-0 -translate-y-1/2 text-[10px]"
                style={{ top: `${melodyY(m)}%` }}
              >
                {noteName(m)}
              </span>
            ))}
          </div>
          {TRACKS.map((t) => (
            <span key={t.name} className="h-7 flex items-center">
              {t.name}
            </span>
          ))}
        </div>

        <div className="relative">
          {/* 选中的段落垫一层极淡的底，直贯各声部 */}
          <span
            aria-hidden
            className="absolute inset-y-0 bg-(--tone)/6 transition-[left,width] duration-500 ease-page"
            style={{
              left: pct(passageStart(selected)),
              width: pct(passageEnd(selected) - passageStart(selected)),
            }}
          />
          <div className="relative h-28 md:h-36">
            {TONICS.map((m) => (
              <span
                key={m}
                aria-hidden
                className="absolute inset-x-0 h-px bg-slate-200 dark:bg-slate-800"
                style={{ top: `${melodyY(m)}%` }}
              />
            ))}
            <MelodyPlot />
          </div>
          {TRACKS.map((t) => (
            <div key={t.name} className="relative h-7">
              <TrackPlot track={t} />
            </div>
          ))}

          {at !== null && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px bg-ink-prose"
              style={{ left: pct(at) }}
            />
          )}
          {/* 透明的滑块盖在图上：触摸拖动、键盘方向键都由它负责，鼠标另听移动 */}
          <input
            type="range"
            min={0}
            max={DATA.duration}
            step={0.5}
            value={at ?? 0}
            aria-label="时间"
            aria-valuetext={
              at === null
                ? undefined
                : `${clock(at)}，${passage?.label ?? ""}${line ? `，${line}` : ""}`
            }
            onChange={(e) => setCursor(Number(e.target.value))}
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse") return;
              const box = e.currentTarget.getBoundingClientRect();
              const ratio = (e.clientX - box.left) / box.width;
              setCursor(Math.max(0, Math.min(1, ratio)) * DATA.duration);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") setCursor(null);
            }}
            onBlur={() => setCursor(null)}
            className="absolute inset-0 h-full w-full m-0 opacity-0 cursor-crosshair touch-pan-y"
          />
        </div>
      </div>

      <div className={cn(GRID, "mt-2")}>
        <span />
        <div className="relative h-4 text-[10px] text-ink-meta tabular-nums">
          {[0, 60, 120, 180, 240].map((s) => (
            <span key={s} className="absolute" style={{ left: pct(s) }}>
              {clock(s)}
            </span>
          ))}
        </div>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-ink-meta">
        起伏的色带是分轨测得的音量；细线是听辨的进出，虚线尚存疑。横线为主音 F。
      </p>
    </div>
  );
}
