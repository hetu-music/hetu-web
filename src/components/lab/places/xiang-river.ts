/**
 * 湘水的河形：由各站在页面上的位置算出，不手排坐标。
 * 河心线是 y 的函数（页面往下就是往上游），所以任意高度都能直接问出河在哪里、有多宽。
 */

export interface RiverNode {
  y: number;
  x: number;
}

export interface Course {
  top: number;
  bottom: number;
  x: (y: number) => number;
  /** 半宽 */
  half: (y: number) => number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

export function makeCourse(
  nodes: RiverNode[],
  mouth: number,
  source: number,
  /** 洲所在的高度：河身在这里放宽 */
  shoals: { y: number; reach: number; extra: number }[],
): Course {
  const top = nodes[0].y;
  const bottom = nodes[nodes.length - 1].y;
  const span = bottom - top || 1;
  return {
    top,
    bottom,
    x: (y) => {
      let i = 1;
      while (i < nodes.length - 1 && nodes[i].y < y) i++;
      const a = nodes[i - 1];
      const b = nodes[i];
      const t = Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y || 1)));
      // 直段也略有摆动，免得像一条线轨
      const sway = 4 * Math.sin(y / 83) + 2.2 * Math.sin(y / 31 + 1);
      return a.x + (b.x - a.x) * smooth(t) + sway;
    },
    half: (y) => {
      const t = Math.min(1, Math.max(0, (y - top) / span));
      const base = source + (mouth - source) * Math.pow(1 - t, 0.8);
      const press = 1 + 0.16 * Math.sin(y / 127) + 0.07 * Math.sin(y / 43 + 2);
      let w = (base * press) / 2;
      for (const s of shoals) {
        const d = (y - s.y) / s.reach;
        if (Math.abs(d) < 1)
          w += s.extra * Math.pow(Math.cos((d * Math.PI) / 2), 2);
      }
      return w;
    },
  };
}

type Pt = [number, number];

const path = (pts: Pt[]) =>
  pts
    .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join("");

/** 中心线偏出 offset 倍半宽、再加 extra 像素的一条线 */
export function courseLine(c: Course, offset = 0, extra = 0, step = 7): string {
  return path(coursePoints(c, step).map((p) => side(p, offset, extra)));
}

interface CoursePt {
  x: number;
  y: number;
  nx: number;
  ny: number;
  half: number;
}

function coursePoints(c: Course, step: number): CoursePt[] {
  const pts: CoursePt[] = [];
  for (let y = c.top; y <= c.bottom; y += step) {
    const slope = (c.x(y + 2) - c.x(y - 2)) / 4;
    const len = Math.hypot(1, slope);
    pts.push({ x: c.x(y), y, nx: 1 / len, ny: -slope / len, half: c.half(y) });
  }
  return pts;
}

function side(p: CoursePt, offset: number, extra = 0): Pt {
  const d = p.half * offset + extra;
  return [p.x + p.nx * d, p.y + p.ny * d];
}

/** 河身；from、to 取其中一条（-1 西岸，1 东岸），用来叠浓淡 */
export function courseBody(c: Course, from = -1, to = 1): string {
  const pts = coursePoints(c, 6);
  return `${path([
    ...pts.map((p) => side(p, from)),
    ...pts.reverse().map((p) => side(p, to)),
  ])}Z`;
}

/** 支流、分水：一条三次曲线，从 w0 收到 w1 */
export function brushCurve(
  [p0, p1, p2, p3]: [Pt, Pt, Pt, Pt],
  w0: number,
  w1: number,
): string {
  const left: Pt[] = [];
  const right: Pt[] = [];
  const N = 48;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const u = 1 - t;
    const at = (k: 0 | 1) =>
      u * u * u * p0[k] +
      3 * u * u * t * p1[k] +
      3 * u * t * t * p2[k] +
      t * t * t * p3[k];
    const d = (k: 0 | 1) =>
      3 * u * u * (p1[k] - p0[k]) +
      6 * u * t * (p2[k] - p1[k]) +
      3 * t * t * (p3[k] - p2[k]);
    const len = Math.hypot(d(0), d(1)) || 1;
    const h =
      ((w0 + (w1 - w0) * Math.pow(t, 0.8)) * (1 + 0.12 * Math.sin(t * 13))) / 2;
    left.push([at(0) - (d(1) / len) * h, at(1) + (d(0) / len) * h]);
    right.push([at(0) + (d(1) / len) * h, at(1) - (d(0) / len) * h]);
  }
  return `${path([...left, ...right.reverse()])}Z`;
}

/** 洞庭的水纹：一道道横波从两边往里收，中间空出来放字 */
export function lakeWaves(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): string[] {
  const out: string[] = [];
  const rows = Math.round((ry * 2) / 15);
  for (let i = 1; i < rows; i++) {
    const y = cy - ry + (i / rows) * ry * 2;
    const chord = rx * Math.sqrt(1 - Math.pow((y - cy) / ry, 2));
    for (const dir of [-1, 1]) {
      const seed = i * 1.7 + dir * 2.3;
      const outer = chord * (0.9 + 0.1 * Math.sin(seed * 2.1));
      const len = chord * (0.24 + 0.16 * Math.sin(seed * 2.6 + 1));
      const pts: Pt[] = [];
      for (let s = 0; s <= len; s += 4) {
        pts.push([
          cx + dir * (outer - s),
          y + 1.9 * Math.sin(s / 8.5 + seed) * Math.sin((s / len) * Math.PI),
        ]);
      }
      if (pts.length > 3) out.push(path(pts));
    }
  }
  return out;
}

/** 江心洲：两头尖的一片 */
export function shoalShape(
  c: Course,
  y: number,
  reach: number,
  w: number,
): string {
  const l: Pt[] = [];
  const r: Pt[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const yy = y - reach + t * reach * 2;
    const h = w * Math.pow(Math.sin(t * Math.PI), 0.8);
    l.push([c.x(yy) - h, yy]);
    r.push([c.x(yy) + h * 0.8, yy]);
  }
  return `${path([...l, ...r.reverse()])}Z`;
}
