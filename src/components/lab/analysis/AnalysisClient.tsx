"use client";

import SectionHeading from "@/components/detail/SectionHeading";
import {
  type NavItem,
  ReadingProgress,
  SectionPlaceNav,
  SONG_TITLE_ID,
} from "@/components/detail/SectionNav";
import SiteMark from "@/components/shared/SiteMark";
import TopBar from "@/components/shared/topbar/TopBar";
import { Link } from "@/i18n/navigation";
import { getCoverUrl } from "@/lib/utils/utils-song";
import { INK_TONE } from "@/lib/utils/utils-tone";
import Image from "next/image";
import React, { useState } from "react";
import {
  type Basis,
  BASIS_LABEL,
  DATA,
  FIGURES,
  PASSAGES,
  TRACKS,
} from "./content";
import Overview from "./Overview";
import {
  clock,
  contourPath,
  noteName,
  passageEnd,
  passageStart,
} from "./scale";
import SungLine from "./SungLine";

const SONG = { id: 4, hascover: true, title: "永定四十年" };

const TOC: NavItem[] = [
  { id: "info", label: "卷首" },
  { id: "overview", label: "总览" },
  { id: "instruments", label: "配器" },
  { id: "voice", label: "唱法" },
  { id: "recording", label: "录音" },
  { id: "parallels", label: "同腔" },
  { id: "basis", label: "凡例" },
];

const FACTS: [string, string][] = [
  ["调", "F 大调"],
  ["速度", "每分钟 95 拍"],
  ["拍号", "4/4"],
  ["篇幅", "4 分 40 秒，约 110 小节"],
  ["音域", "D3 – A4"],
  ["曲式", "主歌、副歌各两番，间奏后副歌再现"],
];

const TWO_COLUMNS =
  "mt-12 grid gap-y-12 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-x-16";

function BasisMark({ basis }: { basis: Basis }) {
  return (
    <span className="ml-2 font-sans text-[11px] tracking-widest text-ink-meta whitespace-nowrap">
      {BASIS_LABEL[basis]}
    </span>
  );
}

/** 单个长音的放大图：纵向固定上下各一个半音，几处的颤音幅度可以直接相比 */
function VoiceFigure({ figure }: { figure: (typeof FIGURES)[number] }) {
  const values = DATA.figures[figure.id];
  const voiced = values.filter((v): v is number => v !== null);
  // 以占时最久的音为中线
  const center = [...voiced].sort((a, b) => a - b)[
    Math.floor(voiced.length / 2)
  ];
  const y = (m: number) => 50 - (m - center) * 50;
  return (
    <figure className="min-w-0">
      <div className="relative h-24 border-b border-slate-200 dark:border-slate-800">
        <span
          aria-hidden
          className="absolute inset-x-0 top-1/2 h-px bg-slate-200/70 dark:bg-slate-800/70"
        />
        <svg
          aria-hidden
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
          className="absolute inset-y-0 left-0 h-full"
          // 每秒等宽（每点 0.01 秒），最长的约 2.8 秒占满
          style={{ width: `${Math.min(100, values.length / 2.8)}%` }}
        >
          <path
            d={contourPath(values, 1000, y)}
            vectorEffect="non-scaling-stroke"
            className="fill-none stroke-(--tone)"
            strokeWidth={1.75}
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <figcaption className="mt-3">
        <p className="flex items-baseline gap-3">
          <span className="font-serif text-lg text-ink">{figure.word}</span>
          <span className="text-xs text-ink-meta tabular-nums">
            {clock(figure.time)} · {noteName(center)}
          </span>
        </p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">
          {figure.caption}
        </p>
      </figcaption>
    </figure>
  );
}

/** 各音唱了多久 */
function Tessitura() {
  const rows = DATA.histogram.filter(([m]) => m >= 50 && m <= 69);
  const max = Math.max(...rows.map(([, s]) => s));
  return (
    <figure>
      <div className="flex items-end gap-0.5 h-32">
        {rows.map(([m, s]) => (
          <div
            key={m}
            title={`${noteName(m)}，共 ${s} 秒`}
            className="group flex-1 h-full flex items-end"
          >
            <span
              className="w-full rounded-t-sm bg-(--tone)/55 group-hover:bg-(--tone) transition-colors"
              style={{ height: `${Math.max(1, (s / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-0.5 text-[10px] text-ink-meta">
        {rows.map(([m]) => (
          <span key={m} className="flex-1 text-center whitespace-nowrap">
            {/* 只标主音、属音与两端，其余悬停可读 */}
            {[50, 53, 57, 60, 65, 69].includes(m) ? noteName(m) : ""}
          </span>
        ))}
      </div>
    </figure>
  );
}

export default function AnalysisClient() {
  const [passage, setPassage] = useState(PASSAGES[1]);
  const [from, to] = passage.lines ?? [0, 0];
  const sungLines = Array.from({ length: to - from }, (_, i) => from + i);

  return (
    <div
      className="relative min-h-screen overflow-x-clip bg-[#FAFAFA] dark:bg-[#0B0F19] transition-colors duration-500 [--tone:var(--tone-light)] dark:[--tone:var(--tone-dark)]"
      style={
        {
          // 这张封面近乎无彩，取色会得到灰，当前段落就看不出来，改用全站的墨蓝
          "--tone-light": INK_TONE.light,
          "--tone-dark": INK_TONE.dark,
        } as React.CSSProperties
      }
    >
      <TopBar
        exit={{ kind: "back" }}
        nav={<SectionPlaceNav title={SONG.title} items={TOC} tocLabel="目录" />}
      >
        <ReadingProgress />
      </TopBar>

      <main className="relative pt-32 md:pt-40 pb-32 max-w-6xl mx-auto px-6">
        <header id="info" className="pb-16 md:pb-20">
          <div className="flex items-end gap-6 md:gap-10">
            <Link
              href={`/song/${SONG.id}`}
              aria-label="回到作品页"
              className="group block w-24 md:w-40 shrink-0 aspect-square overflow-hidden rounded-md ring-1 ring-slate-900/5 dark:ring-white/10"
            >
              <Image
                src={getCoverUrl(SONG)}
                alt={SONG.title}
                width={320}
                height={320}
                sizes="(min-width: 768px) 160px, 96px"
                preload
                className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
              />
            </Link>
            <div className="min-w-0">
              <p className="mb-3 md:mb-5 text-xs tracking-[0.35em] text-(--tone)">
                音乐分析
              </p>
              <h1
                id={SONG_TITLE_ID}
                className="font-serif text-4xl md:text-6xl font-semibold leading-[1.1] tracking-tight text-ink text-balance"
              >
                {SONG.title}
              </h1>
              <p className="mt-4 text-[15px] text-ink-muted">
                河图 作曲、编曲、演唱
              </p>
            </div>
          </div>
          <dl className="mt-12 grid grid-cols-2 md:grid-cols-3 gap-x-8 gap-y-6">
            {FACTS.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs tracking-[0.2em] text-ink-meta">
                  {label}
                </dt>
                <dd className="mt-1.5 text-[15px] text-ink-body">{value}</dd>
              </div>
            ))}
          </dl>
        </header>

        <section id="overview" className="py-16 md:py-20">
          <SectionHeading label="总览" />
          <div className="mt-10">
            <Overview selected={passage} onSelect={setPassage} />
          </div>

          <div className="mt-16" aria-live="polite">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
              <h3 className="text-2xl text-ink">{passage.label}</h3>
              <span className="text-xs text-ink-meta tabular-nums">
                {clock(passageStart(passage))} – {clock(passageEnd(passage))} ·{" "}
                {passage.bars} 小节
              </span>
            </div>
            <div className="mt-6 grid gap-y-8 lg:grid-cols-2 lg:gap-x-16">
              <ul className="space-y-2 text-[15px] leading-relaxed text-ink-prose">
                {passage.notes.map((n) => (
                  <li key={n.text}>
                    {n.text}
                    <BasisMark basis={n.basis} />
                  </li>
                ))}
              </ul>
              {passage.chords && (
                <dl>
                  <dt className="text-xs tracking-[0.2em] text-ink-meta">
                    和弦
                    <BasisMark basis="unsure" />
                  </dt>
                  <dd className="mt-2 font-serif text-lg text-ink-body">
                    {passage.chords}
                  </dd>
                </dl>
              )}
            </div>
            {sungLines.length > 0 && (
              <div className="mt-10 grid gap-y-6 lg:grid-cols-2 lg:gap-x-16">
                {sungLines.map((i) => (
                  <SungLine key={i} index={i} />
                ))}
              </div>
            )}
          </div>
        </section>

        <section id="instruments" className="py-16 md:py-20">
          <SectionHeading label="配器" />
          <dl className="mt-12 grid md:grid-cols-2 gap-x-16 gap-y-8">
            {TRACKS.map((t) => (
              <div key={t.name} className="flex gap-6 min-w-0">
                <dt className="w-12 shrink-0 font-serif text-lg text-ink">
                  {t.name}
                </dt>
                <dd className="min-w-0 pt-0.5 text-[15px] leading-relaxed text-ink-prose">
                  {t.role}
                  <BasisMark basis={t.basis} />
                  {t.remark && (
                    <p className="mt-1 text-[13px] text-ink-muted">
                      {t.remark}
                    </p>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="voice" className="py-16 md:py-20">
          <SectionHeading label="唱法" />
          <div className={TWO_COLUMNS}>
            <div>
              <h3 className="text-xs tracking-[0.3em] text-ink-meta">
                常用音区
              </h3>
              <p className="mt-4 text-[15px] leading-relaxed text-ink-prose">
                主歌有一半时间停在 A3、C4、D4 三个音上，最高只到 F4；副歌上推到
                G4、A4，也更常落到 D3。
              </p>
            </div>
            <Tessitura />
          </div>

          <h3 className="mt-20 text-xs tracking-[0.3em] text-ink-meta">
            句尾长音
          </h3>
          <div className="mt-8 grid sm:grid-cols-2 gap-x-16 gap-y-12">
            {FIGURES.map((f) => (
              <VoiceFigure key={f.id} figure={f} />
            ))}
          </div>

          <dl className="mt-20 space-y-8 text-[15px] leading-relaxed text-ink-prose max-w-[40em]">
            <div>
              <dt className="font-serif text-lg text-ink">最高处</dt>
              <dd className="mt-1.5">
                「簪花带酒」的花、「一杯入口」的杯、「灞陵别酒」的陵、「三百首」的三，都落在同一处旋律上，触到
                A4。
                <BasisMark basis="measured" />
              </dd>
            </div>
            <div>
              <dt className="font-serif text-lg text-ink">一字多音</dt>
              <dd className="mt-1.5">
                副歌的「云何」「如豆」「乱头」「传世」，前一字都拖过一秒，连转几个音才落到下一字。
                <BasisMark basis="measured" />
              </dd>
            </div>
            <div>
              <dt className="font-serif text-lg text-ink">气声</dt>
              <dd className="mt-1.5">
                两番主歌都以气声开口：「立春之后」「清明之后」。
                <BasisMark basis="heard" />
              </dd>
            </div>
          </dl>
        </section>

        <section id="recording" className="py-16 md:py-20">
          <SectionHeading label="录音" />
          <dl className="mt-12 grid md:grid-cols-3 gap-x-12 gap-y-10">
            {(
              [
                [
                  "起伏",
                  "约 9 分贝",
                  "主歌开头最静；鼓进入后升约 3 分贝，到副歌再升约 5 分贝。",
                ],
                [
                  "整体响度",
                  "−13.7 LUFS",
                  "响度范围 11 LU，真峰值 −0.4 dBTP。",
                ],
                [
                  "重复使用",
                  "副歌三",
                  "人声与副歌二应是同一条录音；副歌一则是另唱的。",
                ],
              ] as const
            ).map(([label, value, text]) => (
              <div key={label}>
                <dt className="text-xs tracking-[0.2em] text-ink-meta">
                  {label}
                  <BasisMark basis="measured" />
                </dt>
                <dd className="mt-2">
                  <span className="font-serif text-2xl text-ink">{value}</span>
                  <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
                    {text}
                  </p>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="parallels" className="py-16 md:py-20">
          <SectionHeading label="同腔" />
          <p className="mt-10 max-w-[40em] text-[15px] leading-relaxed text-ink-prose">
            上下两阕唱的是同一套旋律。左右并读，每一行的两句落在同样的音上。
            <BasisMark basis="measured" />
          </p>
          <ol className="mt-10 font-serif text-ink-prose">
            {DATA.pairs.map(([a, b, ta, tb], i) => (
              <li
                key={ta}
                className={
                  // 第十句之后转入副歌，空一段
                  i === 10
                    ? "mt-10 grid sm:grid-cols-2 gap-x-16 py-2.5"
                    : "grid sm:grid-cols-2 gap-x-16 py-2.5"
                }
              >
                {(
                  [
                    [a, ta],
                    [b, tb],
                  ] as const
                ).map(([text, time], side) => (
                  <span
                    key={time}
                    className={
                      side === 1
                        ? "flex items-baseline gap-4 min-w-0 text-ink-muted sm:text-ink-prose"
                        : "flex items-baseline gap-4 min-w-0"
                    }
                  >
                    <span className="w-8 shrink-0 font-sans text-[11px] text-ink-meta tabular-nums">
                      {clock(time)}
                    </span>
                    {text}
                  </span>
                ))}
              </li>
            ))}
          </ol>
        </section>

        <section id="basis" className="py-16 md:py-20">
          <SectionHeading label="凡例" />
          <dl className="mt-12 space-y-6 max-w-[40em] text-[15px] leading-relaxed text-ink-prose">
            <div className="flex gap-6">
              <dt className="shrink-0 font-serif text-ink">测得</dt>
              <dd>由音频直接量出：速度、音高、时长、音量与声部分轨。</dd>
            </div>
            <div className="flex gap-6">
              <dt className="shrink-0 font-serif text-ink">听辨</dt>
              <dd>
                乐器、织体与音色。本页暂由 AI
                模型反复听过，取一致的说法，尚未经人校订。
              </dd>
            </div>
            <div className="flex gap-6">
              <dt className="shrink-0 font-serif text-ink">存疑</dt>
              <dd>几次听辨不一，或与测量不合，留待校订。</dd>
            </div>
          </dl>
          <SiteMark className="mt-24" />
        </section>
      </main>
    </div>
  );
}
