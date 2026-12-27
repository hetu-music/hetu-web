import { DATA, type SungChar } from "./content";
import { clock, contourPath } from "./scale";

/** 各句用同一把时间尺，句子长短、字的疏密才能互相比较 */
const SPAN = 7.6;
const LOW = 47;
const HIGH = 71;
const y = (midi: number) => ((HIGH - midi) / (HIGH - LOW)) * 100;

/** 相邻两字至少隔这么久（秒），约一个字宽：个别字对得不准，照实放会叠在一起 */
const MIN_GAP = 0.27;

function charPositions(chars: readonly SungChar[]): number[] {
  const at: number[] = [];
  for (const [, start] of chars)
    at.push(Math.max(start, (at.at(-1) ?? -Infinity) + MIN_GAP));
  return at;
}

/** 一句唱词：上面是音高线，字写在各自开口的位置 */
export default function SungLine({ index }: { index: number }) {
  const line = DATA.lines[index];
  const start = line.chars[0][1] - 0.04;
  const last = line.chars[line.chars.length - 1];
  // 不越过下一句的开头，免得把后一句的音画进来
  const next = DATA.lines[index + 1]?.chars[0][1] ?? Infinity;
  const end = Math.min(
    last[1] + Math.max(last[2], 0.3) + 0.1,
    next,
    start + SPAN,
  );
  const positions = charPositions(line.chars);
  const { step, values } = DATA.contour;
  const slice = values.slice(Math.round(start / step), Math.round(end / step));

  return (
    <figure className="min-w-0">
      <div className="flex items-end gap-3">
        <span className="w-7 shrink-0 pb-0.5 text-[10px] text-ink-meta tabular-nums">
          {clock(line.chars[0][1])}
        </span>
        <div className="relative flex-1 min-w-0">
          <svg
            aria-hidden
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            className="block h-14"
            style={{ width: `${((end - start) / SPAN) * 100}%` }}
          >
            <path
              d={contourPath(slice, 1000, y)}
              vectorEffect="non-scaling-stroke"
              className="fill-none stroke-(--tone)"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <figcaption
            aria-label={line.text}
            className="relative h-6 font-serif text-[11px] sm:text-sm text-ink-body"
          >
            {line.chars.map(([char], i) => (
              <span
                key={i}
                aria-hidden
                className="absolute top-0"
                style={{ left: `${((positions[i] - start) / SPAN) * 100}%` }}
              >
                {char}
              </span>
            ))}
          </figcaption>
        </div>
      </div>
    </figure>
  );
}
