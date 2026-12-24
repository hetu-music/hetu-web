"use client";

/**
 * 字图（/lab/places/zi）：不用线，只用字画的一张舆图。
 *
 * 河是歌词一个字一个字排成的，照真实的走向，字直立、不随河转，像旧地图上写水名；
 * 每句词落在离它写到的地方最近的那段河里。地名就是图上的城池山川，写到的歌越多字越大。
 * 选一处地名，河里属于它的词句浮出来，其余退下去。
 * 位置、字号、避让都是算的：加一处地点只要经纬度。
 */

import TopBar from "@/components/shared/topbar/TopBar";
import { Link } from "@/i18n/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { LabModeNav, phrases, sampleSpline } from "./shared";
import { RIVERS, type LatLng, type ZiSpot, type ZiVerse } from "./zi-data";

/** 河里的一句：每个字各有位置 */
interface Run {
  text: string;
  xs: number[];
  ys: number[];
  size: number;
  ink: number;
  /** 属于哪几处地名 */
  spots: number[];
}

interface Label {
  spot: number;
  x: number;
  y: number;
  size: number;
  gap: number;
}

interface Sheet {
  width: number;
  height: number;
  runs: Run[];
  labels: Label[];
  /** 河底的一层淡晕，把散字拢成一条水 */
  beds: string[];
}

type Box = [x0: number, y0: number, x1: number, y1: number];

/** 不用 Math.random：每次重排墨色要一样 */
const noise = (n: number) => {
  const v = Math.sin(n * 127.1) * 43758.5453;
  return v - Math.floor(v);
};

function lay(spots: ZiSpot[], width: number): Sheet {
  const wide = width >= 900;
  // 窄屏只框住东部，西边的几处收到边上
  const [west, east, south, north] = wide
    ? [88, 129.5, 22.4, 42.8]
    : [102.2, 122.4, 22.2, 42.4];
  const k = width / ((east - west) * 0.83);
  const height = (north - south) * k * (wide ? 1.04 : 1.2);
  const project = ([lat, lng]: LatLng): [number, number] => [
    (lng - west) * 0.83 * k,
    ((north - lat) / (north - south)) * height,
  ];

  const u = wide ? width / 1440 : 1;
  const glyph = wide ? Math.max(9.5, 11.5 * u) : 6.6;
  const rivers = RIVERS.map((r) => {
    const pts = r.course.map(project);
    return {
      ...r,
      samples: sampleSpline(r.reverse ? pts.reverse() : pts, 90),
      size: glyph * (r.minor ? 0.86 : 1),
    };
  });
  /** 干流的水面，地名尽量不压在上面 */
  const water = rivers
    .filter((r) => !r.minor)
    .flatMap((r) => r.samples.filter((_, i) => i % 12 === 0));

  // 地名：大的先占位，后来的在原处附近找空；宽屏左下角留给题名
  const taken: Box[] = wide ? [[0, height - 400, 170, height]] : [];
  const free = (q: Box) =>
    !taken.some(
      (t) => q[0] < t[2] && t[0] < q[2] && q[1] < t[3] && t[1] < q[3],
    );
  const names: Box[] = [];
  const labels: Label[] = [];
  const order = spots
    .map((_, i) => i)
    .sort((p, q) => spots[q].weight - spots[p].weight);
  for (const i of order) {
    const spot = spots[i];
    const size =
      (wide ? 12.5 : 9.5) * (wide ? Math.max(0.9, u) : 1) +
      Math.pow(spot.weight, 0.66) * (wide ? 12 * u : 5.4);
    const gap = spot.area ? size * (wide ? 1.2 : 0.7) : size * 0.05;
    const n = [...spot.name].length;
    const w = n * size + (n - 1) * gap;
    const [px, py] = project(spot.at);
    const pad = wide ? 5 : 2.5;
    const boxAt = (x: number, y: number, m: number): Box => [
      x - w / 2 - m,
      y - size / 2 - m,
      x + w / 2 + m,
      y + size / 2 + m,
    ];
    const keep = (x: number) =>
      Math.min(width - w / 2 - 12, Math.max(w / 2 + 12, x));
    let best: [number, number] = [keep(px), py];
    let bestCost = Infinity;
    for (let r = 0; r < (wide ? 120 : 64); r += wide ? 5 : 3) {
      if (r > bestCost) break;
      for (let t = 0; t < 16; t++) {
        const x = keep(px + Math.cos((t * Math.PI) / 8) * r);
        const y = py + Math.sin((t * Math.PI) / 8) * r;
        const q = boxAt(x, y, pad);
        if (!free(q)) continue;
        const wet = water.filter(
          (p) => p.x > q[0] && p.x < q[2] && p.y > q[1] && p.y < q[3],
        ).length;
        const cost = r + wet * (wide ? 9 : 5);
        if (cost < bestCost) {
          bestCost = cost;
          best = [x, y];
        }
      }
    }
    taken.push(boxAt(...best, pad));
    names.push(boxAt(...best, 1));
    labels.push({ spot: i, x: best[0] - w / 2, y: best[1], size, gap });
  }

  // 词句按远近填进河里：写到长安的，落在长安边上
  const spotXY = spots.map((p) => project(p.at));
  const spotsOfSong = new Map<number, number[]>();
  spots.forEach((p, i) =>
    p.verses.forEach((v) =>
      spotsOfSong.set(v.songId, [...(spotsOfSong.get(v.songId) ?? []), i]),
    ),
  );
  const used = new Set<string>();
  const pick = (x: number, y: number): ZiVerse | null => {
    let best: ZiVerse | null = null;
    let bestD = Infinity;
    (["verses", "more"] as const).forEach((key, pass) => {
      spots.forEach((p, i) => {
        const d =
          Math.hypot(spotXY[i][0] - x, spotXY[i][1] - y) + pass * width * 0.05;
        if (d >= bestD) return;
        const v = p[key].find((c) => !used.has(c.text));
        if (v) {
          best = v;
          bestD = d;
        }
      });
    });
    if (best) used.add((best as ZiVerse).text);
    return best;
  };

  // 已经写下的字，按格子存，急弯处内侧的几行才不会叠
  const cell = glyph * 2;
  const grid = new Map<string, [number, number][]>();
  const clear = (x: number, y: number, d: number) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [ox, oy] of grid.get(`${cx + i},${cy + j}`) ?? [])
          if (Math.abs(ox - x) < d && Math.abs(oy - y) < d) return false;
    return true;
  };

  const runs: Run[] = [];
  const beds: Sheet["beds"] = [];
  for (const river of rivers) {
    const { samples, size, lanes } = river;
    // 晕随河变宽：源头只托住一行字
    const edge = (sign: number) =>
      samples
        .filter((_, i) => i % 6 === 0)
        .map((p) => {
          const h =
            sign * size * (0.55 + (lanes - 1) * 0.62 * Math.min(1, p.t * 1.25));
          return `${(p.x + p.nx * h).toFixed(1)} ${(p.y + p.ny * h).toFixed(1)}`;
        });
    beds.push(`M${[...edge(1), ...edge(-1).reverse()].join("L")}Z`);
    for (let lane = 0; lane < lanes; lane++) {
      // 每多一行，起点就更靠下游，河自然越来越宽
      const from = lane === 0 ? 0 : 0.06 + (lane / lanes) * 0.62;
      const rank = Math.ceil(lane / 2) * (lane % 2 ? 1 : -1);
      let queue: string[] = [];
      let run: Run | null = null;
      let last: [number, number] | null = null;
      let dry = false;
      for (const p of samples) {
        if (dry) break;
        if (p.t < from || p.x < -30 || p.x > width + 30) continue;
        const open = Math.min(1, (p.t - from) / 0.1);
        const fan = 1 + Math.max(0, p.t - 0.9) * 6;
        const off = rank * size * 1.16 * open * fan;
        const x = p.x + p.nx * off;
        const y = p.y + p.ny * off;
        if (last && Math.hypot(x - last[0], y - last[1]) < size * 1.1) continue;
        if (!clear(x, y, size * 0.96)) continue;
        if (
          names.some(
            (q) =>
              x + size / 2 > q[0] &&
              x - size / 2 < q[2] &&
              y + size / 2 > q[1] &&
              y - size / 2 < q[3],
          )
        )
          continue;
        last = [x, y];
        if (queue.length === 0) {
          const v = pick(x, y);
          if (!v) {
            dry = true;
            continue;
          }
          queue = [...phrases(v.text).join("")];
          const seed = runs.length;
          const depth = river.minor ? 0.42 : 0.5 + p.t * 0.22;
          run = {
            text: "",
            xs: [],
            ys: [],
            size: size * (0.97 + noise(seed) * 0.08),
            ink: Math.min(0.95, depth + noise(seed + 9) * 0.3),
            spots: spotsOfSong.get(v.songId) ?? [],
          };
          runs.push(run);
        }
        const ch = queue.shift();
        if (!ch || !run) continue;
        run.text += ch;
        run.xs.push(Math.round((x - size / 2) * 10) / 10);
        run.ys.push(Math.round((y + size * 0.36) * 10) / 10);
        const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
        grid.set(key, [...(grid.get(key) ?? []), [x, y]]);
      }
    }
  }
  return { width, height, runs, labels, beds };
}

export default function ZiClient({ spots }: { spots: ZiSpot[] }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setWidth(Math.round(el.clientWidth)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const sheet = useMemo(
    () => (width > 0 ? lay(spots, width) : null),
    [spots, width],
  );
  const active = hover ?? picked;
  const songs = new Set(spots.flatMap((s) => s.verses.map((v) => v.songId)))
    .size;
  const open = picked === null ? null : spots[picked];

  const readRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (picked === null) return;
    const top = readRef.current?.getBoundingClientRect().top;
    // 只让词句露个头，图还留在眼前：河里浮出来的那几句才看得见
    const rest = window.innerHeight * 0.7;
    if (top !== undefined && top > rest) {
      window.scrollBy({ top: top - rest, behavior: "smooth" });
    }
  }, [picked]);

  return (
    <div className="relative min-h-svh overflow-x-clip bg-[#FAFAFA] text-slate-800 dark:bg-[#0B0F19] dark:text-slate-200">
      <TopBar
        exit={{ kind: "logo" }}
        nav={
          <div className="hidden lg:block">
            <LabModeNav active="zi" />
          </div>
        }
      />
      <main className="relative mx-auto max-w-[100rem] pt-24 pb-24">
        <div className="relative mx-auto lg:max-w-[calc((100svh-6.5rem)*1.48)]">
          <header className="flex items-end gap-x-6 px-6 lg:pointer-events-none lg:absolute lg:bottom-6 lg:left-8 lg:z-10 lg:block lg:px-0">
            <h1 className="font-calligraphy text-[3.4rem] leading-[1.04] font-normal text-slate-900 [writing-mode:vertical-rl] lg:text-[5rem] dark:text-slate-50">
              河图志
            </h1>
            <p className="pb-1 text-xs leading-loose tracking-[0.2em] text-slate-400 lg:mt-6 dark:text-slate-500">
              {spots.length} 处 · {songs} 首
              <br />
              河里的字，都是歌词
            </p>
          </header>
          <div
            ref={boxRef}
            className="mt-6 w-full lg:mt-0"
            onClick={() => setPicked(null)}
          >
            {sheet && (
              <svg
                width={sheet.width}
                height={sheet.height}
                viewBox={`0 0 ${sheet.width} ${sheet.height}`}
                className="block overflow-visible select-none"
              >
                <g
                  aria-hidden
                  fill="var(--tone)"
                  opacity={0.09}
                  style={{ filter: "blur(4px)" }}
                >
                  {sheet.beds.map((d, i) => (
                    <path key={i} d={d} />
                  ))}
                </g>
                <g aria-hidden className="fill-(--tone) font-kaiti">
                  {sheet.runs.map((r, i) => (
                    <text
                      key={i}
                      x={r.xs.join(" ")}
                      y={r.ys.join(" ")}
                      fontSize={r.size.toFixed(1)}
                      opacity={
                        active === null
                          ? r.ink
                          : r.spots.includes(active)
                            ? 1
                            : 0.16
                      }
                      className="transition-opacity duration-500"
                    >
                      {r.text}
                    </text>
                  ))}
                </g>
                {sheet.labels.map((l) => {
                  const s = spots[l.spot];
                  const on = active === l.spot;
                  const chars = [...s.name];
                  const rest = s.area
                    ? 0.26
                    : Math.min(1, 0.6 + s.weight * 0.1);
                  return (
                    <g
                      key={s.name}
                      role="button"
                      tabIndex={0}
                      aria-label={`${s.name}，${s.verses.length} 首`}
                      aria-pressed={picked === l.spot}
                      className={`cursor-pointer font-calligraphy outline-none transition-[opacity,fill] duration-500 ${
                        on
                          ? "fill-(--tone)"
                          : "fill-slate-900 dark:fill-slate-50"
                      }`}
                      opacity={on ? 1 : active === null ? rest : rest * 0.35}
                      onPointerEnter={(e) =>
                        e.pointerType === "mouse" && setHover(l.spot)
                      }
                      onPointerLeave={() => setHover(null)}
                      onFocus={() => setHover(l.spot)}
                      onBlur={() => setHover(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPicked(l.spot);
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        setPicked(l.spot);
                      }}
                    >
                      <rect
                        x={l.x - 6}
                        y={l.y - Math.max(l.size / 2 + 2, 16)}
                        width={
                          chars.length * l.size +
                          (chars.length - 1) * l.gap +
                          12
                        }
                        height={Math.max(l.size + 4, 32)}
                        fill="transparent"
                      />
                      {chars.map((ch, i) => (
                        <text
                          key={i}
                          x={l.x + i * (l.size + l.gap)}
                          y={l.y + l.size * 0.36}
                          fontSize={l.size}
                        >
                          {ch}
                        </text>
                      ))}
                    </g>
                  );
                })}
              </svg>
            )}
          </div>
        </div>

        {open && (
          <section ref={readRef} className="mx-6 mt-10 lg:mx-auto lg:max-w-5xl">
            <h2 className="font-calligraphy text-4xl font-normal text-slate-900 dark:text-slate-50">
              {open.name}
            </h2>
            <div className="mt-8 flex flex-row-reverse flex-wrap justify-end gap-x-7 gap-y-10">
              {open.verses.map((v) => (
                <Link
                  key={v.songId}
                  href={`/song/${v.songId}?line=${v.index}`}
                  prefetch={false}
                  className="font-kaiti text-xl leading-[1.7] tracking-[0.12em] transition-colors [writing-mode:vertical-rl] hover:text-(--tone)"
                >
                  {phrases(v.text).map((p, i) => (
                    <span
                      key={i}
                      className="block"
                      style={{ paddingTop: `${i}em` }}
                    >
                      {p}
                    </span>
                  ))}
                  <span className="mt-1 block font-serif text-xs tracking-widest text-slate-400 dark:text-slate-500">
                    {v.title}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
