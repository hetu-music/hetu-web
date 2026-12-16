"use client";

/**
 * 《倾尽天下》滚动叙事（轻量版）。
 * 这里就是一篇正常滚动的网页：事件、回目、正文都在文档流里；
 * 画布垫在后面，只按滚动位置作画（见 engine.ts）。没有 WebGL 时退成图文。
 */

import { useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { usePlayerStore } from "@/store/player-store";
import type { TimelineEvent } from "../types";
import { createInkEngine } from "./engine";
import { gapBefore, SCENES, type SceneConfig } from "./scenes";

export default function InkStory({ events }: { events: TimelineEvent[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  const { pause, setPlayerVisible } = usePlayerStore();

  useEffect(() => {
    pause();
    setPlayerVisible(false);
    document.documentElement.classList.add("qjtx-ink");
    return () => {
      setPlayerVisible(true);
      document.documentElement.classList.remove("qjtx-ink");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    const host = hostRef.current;
    if (!root || !host) return;
    // 每次都用新画布：上下文丢失后旧的那块不能再用
    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full";
    host.appendChild(canvas);
    const engine = createInkEngine(canvas, root, () => setRun((n) => n + 1));
    if (!engine) root.dataset.plain = "1";
    return () => {
      engine?.destroy();
      canvas.remove();
    };
  }, [run]);

  return (
    <div
      ref={rootRef}
      className="group/story relative bg-black font-serif text-zinc-300 selection:bg-red-900 selection:text-white"
    >
      <style href="qjtx-ink" precedence="default">{`
        html.qjtx-ink, html.qjtx-ink body { background: #000; scrollbar-width: none; scrollbar-gutter: auto; }
        html.qjtx-ink::-webkit-scrollbar { display: none; }
      `}</style>

      <div ref={hostRef} className="fixed inset-x-0 top-0 h-lvh" aria-hidden />
      <div
        data-axis
        className="absolute top-0 left-9 w-0 md:left-1/2"
        aria-hidden
      />

      <div className="relative">
        <Opening />
        {events.map((event) => (
          <StorySection key={event.id} event={event} />
        ))}
        <Finale />
      </div>
    </div>
  );
}

function Opening() {
  return (
    <header className="relative h-[140lvh]">
      <div data-hero className="absolute inset-x-0 top-0 h-lvh">
        {/* 题句停在那一点朱砂上方，字尽处就是朱砂 */}
        <div className="absolute bottom-[calc(45%+min(8vw,7vh))] left-1/2 flex -translate-x-1/2 flex-row-reverse items-start gap-5 font-kaiti text-[min(18px,2.4vh)] tracking-[0.4em] text-zinc-300 md:gap-7 md:text-[min(24px,2.9vh)]">
          <p className="[writing-mode:vertical-rl]">血染江山的画</p>
          <p className="pt-[2em] [writing-mode:vertical-rl]">
            怎敌你眉间一点<span className="text-[#c5262c]">朱砂</span>
          </p>
        </div>
        <h1 className="absolute inset-x-0 bottom-[9%] text-center text-xs tracking-[0.6em] text-zinc-500 md:text-sm">
          倾尽天下 · 编年史
        </h1>
      </div>
    </header>
  );
}

function StorySection({ event }: { event: TimelineEvent }) {
  const scene = event.detail ? SCENES[event.id] : undefined;
  return (
    <section id={event.id} data-chapter={scene ? event.id : undefined}>
      {event.id === "26" ? (
        <Fall event={event} />
      ) : (
        <Annal event={event} gap={gapBefore(Number(event.id))} />
      )}
      {scene && <Chapter event={event} scene={scene} />}
    </section>
  );
}

/** 编年里的一条：年月在线左，事在线右 */
function Annal({ event, gap }: { event: TimelineEvent; gap: number }) {
  const month = event.month && event.month !== "无考" ? event.month : null;
  return (
    <div
      data-node={event.id}
      className="group/node relative"
      style={{ paddingTop: `${gap}vh` }}
    >
      <div className="relative pr-6 pl-16 md:grid md:grid-cols-2 md:px-0">
        <span
          data-dot
          className="absolute top-3 left-9 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-zinc-600 bg-black transition-colors duration-500 group-data-[passed=1]/node:border-zinc-300 group-data-[passed=1]/node:bg-zinc-300 md:left-1/2"
        />
        <p className="mb-2 flex items-baseline gap-3 leading-6 md:mb-0 md:justify-end md:pr-12">
          <span className="text-base tracking-[0.25em] text-zinc-300 md:text-lg">
            {event.year}
          </span>
          {month && (
            <span className="text-xs tracking-[0.25em] text-[#b5383c] md:text-sm">
              {month}
            </span>
          )}
        </p>
        <div
          className={`max-w-md space-y-1.5 leading-[1.9] tracking-[0.14em] md:pl-12 ${
            event.important
              ? "text-base text-zinc-100 md:text-lg"
              : "text-sm text-zinc-400 md:text-[15px]"
          }`}
        >
          {event.content?.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 画布就绪后大字由画布来画，DOM 里的只占位置、供朗读与查找 */
const GLYPH =
  "font-calligraphy leading-none whitespace-nowrap group-data-[ready=1]/story:text-transparent";

function Chapter({
  event,
  scene,
}: {
  event: TimelineEvent;
  scene: SceneConfig;
}) {
  const detail = event.detail!;
  const { side, vertical } = scene;
  const color = scene.ink ?? "#f1ece2";
  const justify = {
    left: "md:justify-start",
    right: "md:justify-end",
    center: "md:justify-center",
  }[side];
  const align = {
    left: "items-start",
    right: "items-end",
    center: "items-center",
  }[side];
  const size = vertical
    ? "text-[min(17vw,15vh)] [writing-mode:vertical-rl] md:text-[min(10vw,17vh)]"
    : "text-[19vw] md:text-[min(11vw,20vh)]";
  const stanza = vertical
    ? `h-[64vh] leading-[2.2] tracking-[0.16em] [writing-mode:vertical-rl] ${
        side === "center"
          ? "text-2xl md:text-[34px]"
          : "text-[17px] md:text-[21px]"
      }`
    : "w-full max-w-[30rem] text-base leading-[2.2] tracking-[0.12em] md:text-xl";

  return (
    <>
      <div
        data-part="open"
        className={scene.cut === "thread" ? "h-[220lvh]" : "h-[150lvh]"}
      />

      <div data-part="title" className="relative h-[180lvh]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/story/qjtx/${event.id}.avif`}
          alt=""
          loading="lazy"
          className="hidden w-full opacity-70 group-data-[plain=1]/story:block"
        />
        <div
          data-sticky
          className={`sticky top-0 flex h-lvh items-end justify-center px-[8vw] pb-[15vh] md:items-center md:pb-0 ${justify}`}
        >
          <div
            className={`flex gap-6 md:gap-9 ${
              vertical
                ? "flex-row-reverse items-center"
                : "flex-col items-start"
            }`}
          >
            <h2
              data-glyph
              className={`${GLYPH} ${size}`}
              style={
                { color, "--glyph": hexToRgb(color) } as React.CSSProperties
              }
            >
              {detail.title}
            </h2>
            {detail.quote && (
              <p
                data-quote
                className={`font-kaiti text-sm tracking-[0.4em] md:text-lg ${
                  vertical ? "max-h-[60vh] [writing-mode:vertical-rl]" : "pl-1"
                }`}
                style={{ color }}
              >
                {detail.quote}
              </p>
            )}
          </div>
        </div>
      </div>

      <div
        data-part="body"
        className={`flex flex-col gap-[32vh] px-7 md:px-[9vw] ${align}`}
        style={{ color }}
      >
        {scene.stanzas.map(([from, to]) => (
          <div key={from} className={stanza}>
            {detail.body.slice(from, to + 1).map((line, i) => (
              <p
                key={i}
                data-line={i}
                data-vertical={vertical ? "1" : undefined}
              >
                {line}
              </p>
            ))}
          </div>
        ))}
        {detail.closing && (
          <p
            data-line={0}
            className="text-xs tracking-[0.35em] opacity-80 md:text-sm"
          >
            {detail.closing}
          </p>
        )}
      </div>

      <div data-part="close" className="h-[120lvh]" />
    </>
  );
}

/** #26：线在这里断。先三句，断，黑，「天岁城陷」，再三句 */
function Fall({ event }: { event: TimelineEvent }) {
  const lines = event.content ?? [];
  return (
    <div data-node={event.id} style={{ paddingTop: "20vh" }}>
      <span data-dot className="block h-0" />
      <div data-part="fall" className="relative h-[460lvh]">
        <div data-sticky className="sticky top-0 h-lvh overflow-hidden">
          <div className="absolute top-[30%] left-16 space-y-5 pr-6 text-base leading-[1.9] tracking-[0.16em] text-zinc-100 md:left-1/2 md:pl-12 md:text-xl">
            {lines.slice(0, 3).map((line) => (
              <p key={line} data-fall-line>
                {line}
              </p>
            ))}
          </div>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-[6vh]">
            <p
              data-glyph
              aria-hidden
              className={`${GLYPH} text-[21vw] text-zinc-100 md:text-[min(17vw,34vh)]`}
              style={{ "--glyph": "246 240 232" } as React.CSSProperties}
            >
              天岁城陷
            </p>
            <div className="space-y-2 px-8 text-center text-sm leading-[1.9] tracking-[0.18em] text-zinc-200 md:text-base">
              {lines.slice(3).map((line) => (
                <p key={line} data-fall-line>
                  {line}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Finale() {
  return (
    <footer data-finale className="relative h-[340lvh]">
      <div
        className="sticky top-0 flex h-lvh flex-col items-center justify-center gap-12"
        style={{ opacity: "var(--in, 1)" }}
      >
        <p className="flex flex-row-reverse gap-8 font-calligraphy text-[min(13vw,11vh)] leading-none text-[#f6efe6] md:gap-12">
          <span className="[writing-mode:vertical-rl]">山河万里</span>
          <span className="pt-[1.2em] [writing-mode:vertical-rl]">
            故人长绝
          </span>
        </p>
        <Link
          href="/"
          className="text-xs tracking-[0.5em] text-[#f0d9d2]/70 transition-colors hover:text-white"
        >
          河图作品勘鉴
        </Link>
      </div>
    </footer>
  );
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${n >> 16} ${(n >> 8) & 255} ${n & 255}`;
}
