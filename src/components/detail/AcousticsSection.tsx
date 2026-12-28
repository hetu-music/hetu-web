"use client";

import { scrollToLine } from "@/components/detail/LyricsFolio";
import SectionHeading from "@/components/detail/SectionHeading";
import { usePlayerTime } from "@/hooks/player/usePlayerTime";
import type { SongAcoustics } from "@/lib/types";
import { cn } from "@/lib/utils/utils";
import {
  clock,
  keyAt,
  keyName,
  layoutScroll,
  lineIndexAt,
  modeTonic,
  noteName,
  octaveSpan,
} from "@/lib/utils/utils-acoustics";
import type { FolioLine } from "@/lib/utils/utils-folio";
import { usePlayerStore } from "@/store/player-store";
import { useTranslations } from "next-intl";
import React, { useEffect, useMemo, useState } from "react";

interface AcousticsSectionProps {
  songId: number;
  /** Seconds; without it nothing can be placed in time, so the scroll is left out */
  duration: number | null;
  acoustics: SongAcoustics;
  lines: FolioLine[];
}

/** Key, tempo and range set large, then the whole lyric hung along the song's rise and fall */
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

  return (
    <section id="acoustics" className="py-16 md:py-20">
      <SectionHeading label={t("sections.acoustics")} />

      <dl className="mt-12 flex flex-wrap gap-x-14 md:gap-x-20 gap-y-8">
        {opening && (
          <Fact
            note={[
              opening.mode && `1=${keyName(opening.tonic)}`,
              keys.length > 1 &&
                t("acoustics.changes", { count: keys.length - 1 }),
            ]}
          >
            {opening.mode
              ? t(`acoustics.${opening.mode}`, {
                  tonic: modeTonic(opening.tonic, opening.mode),
                })
              : `1=${keyName(opening.tonic)}`}
          </Fact>
        )}
        {bpm !== null && (
          <Fact note={[t("acoustics.perMinute")]}>
            {t("acoustics.beats", { bpm: Math.round(bpm) })}
          </Fact>
        )}
        {range && (
          <Fact
            note={[
              span && t(`acoustics.span.${span.kind}`, { n: span.octaves }),
            ]}
          >
            {t("acoustics.rangeValue", {
              low: noteName(range.low.midi, opening?.tonic),
              high: noteName(range.high.midi, opening?.tonic),
            })}
          </Fact>
        )}
      </dl>

      {duration !== null && duration > 0 && energy.length > 1 && (
        <Scroll
          songId={songId}
          duration={duration}
          acoustics={acoustics}
          lines={lines}
        />
      )}
    </section>
  );
}

function Fact({
  note,
  children,
}: {
  note: (string | false | null | undefined)[];
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className="font-serif text-2xl md:text-3xl text-ink">{children}</dt>
      <dd className="mt-2 text-xs tracking-[0.2em] text-ink-meta">
        {note.filter(Boolean).join(" · ")}
      </dd>
    </div>
  );
}

/**
 * Read right to left, like any vertically set Chinese text. Narrow screens slide it sideways, and
 * the rtl container makes that start at the beginning of the song.
 */
function Scroll({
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
  const [picked, setPicked] = useState<number | null>(null);
  const [playing, setPlaying] = useState(-1);
  const isCurrentTrack = usePlayerStore(
    (s) => s.currentTrack?.songId === songId,
  );
  const seek = usePlayerStore((s) => s.seek);

  const highAt = range?.high.at ?? null;
  const lowAt = range?.low.at ?? null;
  const layout = useMemo(
    () =>
      layoutScroll(lines, energy, duration, {
        high: highAt === null ? -1 : lineIndexAt(lines, highAt),
        low: lowAt === null ? -1 : lineIndexAt(lines, lowAt),
      }),
    [lines, energy, duration, highAt, lowAt],
  );
  const active = picked ?? (isCurrentTrack && playing >= 0 ? playing : null);
  const activeTime = active === null ? null : lines[active].time;
  // The song runs right to left
  const from = (x: number) => ({
    right: `${((x / layout.width) * 100).toFixed(3)}%`,
  });

  const go = (line: number) => {
    const time = lines[line].time;
    if (isCurrentTrack && time !== null) seek(time);
    else scrollToLine(line);
  };

  return (
    <figure className="mt-12 md:mt-14">
      {isCurrentTrack && <NowSinging lines={lines} onChange={setPlaying} />}

      <div dir="rtl" className="-mx-6 px-6 lg:mx-0 lg:px-0 overflow-x-auto">
        <div
          role="img"
          aria-label={t("figure")}
          className="relative"
          style={{ minWidth: layout.width, height: layout.height }}
          onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}
        >
          <svg
            aria-hidden
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full -scale-x-100"
          >
            <defs>
              <linearGradient
                id="acoustics-wash"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="0"
                x2="0"
                y2={layout.height * 0.8}
              >
                <stop stopColor="var(--tone)" stopOpacity={0.16} />
                <stop offset="1" stopColor="var(--tone)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <path
              d={`${layout.path}V${layout.height}H0Z`}
              fill="url(#acoustics-wash)"
            />
            <path
              d={layout.path}
              vectorEffect="non-scaling-stroke"
              strokeWidth={1}
              strokeLinejoin="round"
              className="fill-none stroke-(--tone) opacity-50"
            />
          </svg>

          {layout.columns.map(({ line, x, y, size, force, mark }) => {
            const note =
              mark &&
              range &&
              noteName(
                range[mark].midi,
                keyAt(keys, range[mark].at ?? 0)?.tonic,
              );
            const lit = active === line;
            return (
              <div
                key={line}
                onPointerEnter={() => setPicked(line)}
                onClick={(e) => {
                  // A tap only picks the line; the caption then leads on
                  if ((e.nativeEvent as PointerEvent).pointerType !== "touch")
                    go(line);
                }}
                className={cn(
                  "absolute bottom-0 translate-x-1/2 cursor-pointer flex flex-col items-center",
                  mark ? "w-11" : "w-4",
                )}
                style={{ ...from(x), top: y }}
              >
                <span
                  dir="ltr"
                  className={cn(
                    "whitespace-nowrap leading-none [writing-mode:vertical-rl] transition-[color,opacity] duration-300",
                    mark
                      ? "font-calligraphy tracking-[0.15em] text-(--tone)"
                      : "font-serif tracking-widest text-ink-prose",
                    lit && "text-(--tone)",
                  )}
                  style={{
                    fontSize: size,
                    opacity: lit || mark ? 1 : 0.5 + 0.5 * force,
                  }}
                >
                  {lines[line].text}
                </span>
                {mark && (
                  <span
                    dir="ltr"
                    className="mt-3 whitespace-nowrap text-[11px] leading-none tracking-widest text-ink-meta [writing-mode:vertical-rl]"
                  >
                    {t(mark === "high" ? "noteHigh" : "noteLow", {
                      note: note ?? "",
                    })}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div
          aria-hidden
          className="relative h-5 text-[11px] leading-none text-ink-meta"
          style={{ minWidth: layout.width }}
        >
          {keys.length > 1 &&
            keys.map((k) => (
              <span
                key={k.at}
                dir="ltr"
                className="absolute top-0"
                style={from((k.at / duration) * layout.width)}
              >
                {k.at === 0
                  ? `1=${keyName(k.tonic)}`
                  : t("changed", { key: keyName(k.tonic) })}
              </span>
            ))}
        </div>
      </div>

      <figcaption className="mt-6 min-h-7 flex items-baseline gap-x-4 text-xs text-ink-meta">
        {active === null || activeTime === null ? (
          <span className="font-kaiti text-sm">{t("hint")}</span>
        ) : (
          <>
            <span className="shrink-0 tabular-nums text-(--tone)">
              {clock(activeTime)}
            </span>
            <button
              type="button"
              onClick={() => go(active)}
              title={t("goLine")}
              className="min-w-0 text-left font-serif text-lg leading-7 text-ink-body hover:text-(--tone) transition-colors"
            >
              {lines[active].text}
            </button>
          </>
        )}
      </figcaption>
    </figure>
  );
}

/** Mounted only for the current track, so other songs do not re-render every second */
function NowSinging({
  lines,
  onChange,
}: {
  lines: FolioLine[];
  onChange: (line: number) => void;
}) {
  const { currentTime } = usePlayerTime();
  const line = lineIndexAt(lines, currentTime);
  useEffect(() => onChange(line), [line, onChange]);
  return null;
}
