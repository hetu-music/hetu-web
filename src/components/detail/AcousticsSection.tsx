"use client";

import { scrollToLine } from "@/components/detail/LyricsFolio";
import SectionHeading from "@/components/detail/SectionHeading";
import { usePlaybackTick } from "@/hooks/player/usePlayerTime";
import type { SongAcoustics } from "@/lib/types";
import { cn } from "@/lib/utils/utils";
import {
  clock,
  energyPath,
  keyAt,
  keyName,
  lineIndexAt,
  modeTonic,
  noteName,
  octaveSpan,
} from "@/lib/utils/utils-acoustics";
import type { FolioLine } from "@/lib/utils/utils-folio";
import { usePlayerStore } from "@/store/player-store";
import { useTranslations } from "next-intl";
import React, { useCallback, useMemo, useRef, useState } from "react";

interface AcousticsSectionProps {
  songId: number;
  /** Seconds; without it nothing can be placed on the time axis, so the figure is left out */
  duration: number | null;
  acoustics: SongAcoustics;
  lines: FolioLine[];
}

/** Measured tempo, key and range beside the energy curve, tied back to the lyric lines */
export default function AcousticsSection({
  songId,
  duration,
  acoustics,
  lines,
}: AcousticsSectionProps) {
  const t = useTranslations("song.folio");
  const { bpm, keys, range, energy } = acoustics;
  const opening = keys[0];
  const span = range && octaveSpan(range.high.midi - range.low.midi);

  const extremes = range
    ? (["high", "low"] as const).flatMap((which) => {
        const { midi, at } = range[which];
        if (at === null) return [];
        const line = lineIndexAt(lines, at);
        if (line < 0) return [];
        // Spelled in the key of that moment, which may not be the opening one
        const note = noteName(midi, keyAt(keys, at)?.tonic);
        return [{ which, at, note, line }];
      })
    : [];

  return (
    <section id="acoustics" className="py-16 md:py-20">
      <SectionHeading label={t("sections.acoustics")} />

      <div className="mt-12 grid gap-12 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-x-16">
        <div>
          <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-x-8 gap-y-6">
            {bpm !== null && (
              <Fact label={t("acoustics.tempo")}>
                {t("acoustics.bpm", { bpm: Math.round(bpm) })}
              </Fact>
            )}
            {opening && (
              <Fact
                label={t("acoustics.key")}
                note={
                  keys.length > 1
                    ? t("acoustics.changes", { count: keys.length - 1 })
                    : null
                }
              >
                1={keyName(opening.tonic)}
                {opening.mode &&
                  ` · ${t(`acoustics.${opening.mode}`, { tonic: modeTonic(opening.tonic, opening.mode) })}`}
              </Fact>
            )}
            {range && (
              <Fact
                label={t("acoustics.range")}
                note={
                  span && t(`acoustics.span.${span.kind}`, { n: span.octaves })
                }
              >
                {t("acoustics.rangeValue", {
                  low: noteName(range.low.midi, opening?.tonic),
                  high: noteName(range.high.midi, opening?.tonic),
                })}
              </Fact>
            )}
          </dl>
          <p className="mt-8 text-xs text-ink-meta">{t("acoustics.source")}</p>
        </div>

        <div className="min-w-0 space-y-10">
          {duration !== null && duration > 0 && energy.length > 1 && (
            <EnergyFigure
              songId={songId}
              duration={duration}
              acoustics={acoustics}
              lines={lines}
            />
          )}

          {extremes.length > 0 && (
            <dl className="space-y-5">
              {extremes.map(({ which, at, note, line }) => (
                <div
                  key={which}
                  className="sm:flex sm:items-baseline sm:gap-x-6"
                >
                  <dt className="shrink-0 sm:w-44 text-xs text-ink-meta tabular-nums">
                    {t(`acoustics.${which}est`)}
                    <span className="ml-3 text-ink-muted">{note}</span>
                    <span className="ml-3">{clock(at)}</span>
                  </dt>
                  <dd className="mt-1.5 sm:mt-0 min-w-0">
                    <button
                      type="button"
                      onClick={() => scrollToLine(line)}
                      title={t("acoustics.goLine")}
                      className="text-left font-serif text-lg leading-relaxed text-ink-body hover:text-(--tone) transition-colors wrap-break-word"
                    >
                      {lines[line].text}
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </section>
  );
}

function Fact({
  label,
  note,
  children,
}: {
  label: string;
  note?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs tracking-[0.2em] text-ink-meta">{label}</dt>
      <dd className="mt-1.5 text-sm text-ink-body">
        {children}
        {note && (
          <span className="block mt-1 text-xs text-ink-muted">{note}</span>
        )}
      </dd>
    </div>
  );
}

/** Hover or drag to read a moment; while this song is playing, click to jump there */
function EnergyFigure({
  songId,
  duration,
  acoustics: { keys, range, energy },
  lines,
}: {
  songId: number;
  duration: number;
  acoustics: SongAcoustics;
  lines: FolioLine[];
}) {
  const t = useTranslations("song.folio.acoustics");
  const [cursor, setCursor] = useState<number | null>(null);
  const isCurrentTrack = usePlayerStore(
    (s) => s.currentTrack?.songId === songId,
  );
  const seek = usePlayerStore((s) => s.seek);
  const path = useMemo(() => energyPath(energy), [energy]);

  const left = (at: number) => `${Math.min(100, (at / duration) * 100)}%`;
  const timeAt = (e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - box.left) / box.width;
    return Math.min(1, Math.max(0, ratio)) * duration;
  };

  const modulates = keys.length > 1;
  const cursorLine = cursor === null ? -1 : lineIndexAt(lines, cursor);
  const cursorKey = cursor === null ? null : keyAt(keys, cursor);

  return (
    <div>
      {/* A fixed-height row of its own, so the figure does not jump while reading */}
      <p className="h-7 flex items-baseline gap-x-4 text-xs text-ink-meta tabular-nums whitespace-nowrap overflow-hidden">
        {cursor === null ? (
          <>
            <span className="tracking-[0.2em]">{t("energy")}</span>
            <span>{t("energyHint")}</span>
          </>
        ) : (
          <>
            <span className="text-(--tone) shrink-0">{clock(cursor)}</span>
            {modulates && cursorKey && (
              <span className="shrink-0">1={keyName(cursorKey.tonic)}</span>
            )}
            {cursorLine >= 0 && (
              <span className="min-w-0 truncate font-serif text-sm text-ink-body">
                {lines[cursorLine].text}
              </span>
            )}
          </>
        )}
      </p>

      <div
        role="img"
        aria-label={t("energy")}
        onPointerMove={(e) => setCursor(timeAt(e))}
        onPointerDown={(e) => setCursor(timeAt(e))}
        onPointerLeave={() => setCursor(null)}
        onPointerCancel={() => setCursor(null)}
        onClick={(e) => isCurrentTrack && seek(timeAt(e))}
        className={cn(
          "relative py-6 touch-pan-y select-none",
          isCurrentTrack && "cursor-pointer",
        )}
      >
        {range &&
          (["high", "low"] as const).map((which) => {
            const { at } = range[which];
            if (at === null) return null;
            const high = which === "high";
            return (
              <span
                key={which}
                className={cn(
                  "absolute w-px bg-slate-300 dark:bg-slate-700",
                  high ? "top-5 bottom-6" : "top-6 bottom-5",
                )}
                style={{ left: left(at) }}
              >
                <span
                  className={cn(
                    "absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] leading-none text-ink-muted",
                    high ? "bottom-full mb-1" : "top-full mt-1",
                  )}
                >
                  {t(which)}
                </span>
              </span>
            );
          })}
        <svg
          aria-hidden
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
          className="relative block h-24 w-full overflow-visible"
        >
          <path
            d={`${path}L1000 100L0 100Z`}
            className="fill-(--tone) opacity-10"
          />
          <path
            d={path}
            vectorEffect="non-scaling-stroke"
            strokeWidth={1.25}
            strokeLinejoin="round"
            className="fill-none stroke-(--tone)"
          />
        </svg>
        {cursor !== null && (
          <span
            aria-hidden
            className="absolute inset-y-6 w-px bg-(--tone)/60"
            style={{ left: left(cursor) }}
          />
        )}
        {isCurrentTrack && <Playhead duration={duration} />}
      </div>

      {modulates && (
        <div className="relative h-6 border-t border-slate-200 dark:border-slate-800">
          {keys.map((k) => (
            <span
              key={k.at}
              className="absolute top-0 border-l border-slate-300 dark:border-slate-700 pl-0.5 md:pl-1 pt-1.5 text-[11px] leading-none text-ink-muted"
              style={{ left: left(k.at) }}
            >
              {keyName(k.tonic)}
            </span>
          ))}
        </div>
      )}
      <div
        aria-hidden
        className="flex justify-between text-[11px] text-ink-meta tabular-nums"
      >
        <span>0:00</span>
        <span>{clock(duration)}</span>
      </div>
    </div>
  );
}

/** Mounted only for the current track; moved through the DOM, without re-rendering the figure */
function Playhead({ duration }: { duration: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  usePlaybackTick(
    useCallback(
      (now: number) => {
        if (ref.current)
          ref.current.style.left = `${Math.min(100, (now / duration) * 100)}%`;
      },
      [duration],
    ),
  );
  return (
    <span
      ref={ref}
      aria-hidden
      className="absolute left-0 inset-y-6 w-0.5 -translate-x-1/2 bg-(--tone)"
    />
  );
}
