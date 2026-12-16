/**
 * 《倾尽天下》的画布：垫在正常滚动的网页后面，原生 WebGL2，没有依赖。
 *
 * 版面全归 DOM 管，这里只量位置：每一帧按滚动位置算出墨、画、线、字该是什么样子，
 * 所以倒着滚和正着滚看到的一样。只有飘着的粒子和极轻的呼吸跟着时间走。
 */

import { createInkMap, INK_SIZE, type InkKind } from "./ink-map";
import {
  type Air,
  type Cam,
  LINE,
  SCENES,
  type SceneConfig,
  THREAD,
} from "./scenes";
import {
  airFragment,
  airVertex,
  fullscreenVertex,
  glyphFragment,
  glyphVertex,
  lineFragment,
  lineVertex,
  plateFragment,
  stainFragment,
  stainVertex,
} from "./shaders";

// ── 小工具 ────────────────────────────────────────────────────────────────

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const inOut = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const wave = (x: number) =>
  Math.sin(x) * 0.5 +
  Math.sin(x * 2.3 + 1.7) * 0.3 +
  Math.sin(x * 5.1 + 0.4) * 0.2;

type RGB = [number, number, number];
const CINNABAR: RGB = [0.62, 0.07, 0.09];
const BRIGHT: RGB = [0.77, 0.1, 0.12];
const PALE: RGB = [0.34, 0.36, 0.4];

/** 笔尖停在屏幕的这个高度，故事从它下面写出来 */
const TIP = 0.55;

// ── WebGL ─────────────────────────────────────────────────────────────────

type Value = number | readonly number[];

function createProgram(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (
      !gl.getShaderParameter(shader, gl.COMPILE_STATUS) &&
      !gl.isContextLost()
    ) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const locations = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!locations.has(name))
      locations.set(name, gl.getUniformLocation(program, name));
    return locations.get(name)!;
  };
  return {
    use(
      values: Record<string, Value>,
      textures: Record<string, WebGLTexture> = {},
    ) {
      gl.useProgram(program);
      for (const name in values) {
        const v = values[name];
        const l = at(name);
        if (typeof v === "number") gl.uniform1f(l, v);
        else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
        else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
        else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
      }
      Object.entries(textures).forEach(([name, texture], unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(at(name), unit);
      });
    },
  };
}

// ── 氛围 ──────────────────────────────────────────────────────────────────

interface AirPreset {
  count: number;
  move: [fall: number, sway: number, wind: number, size: number];
  shape: [stretch: number, spin: number, twinkle: number];
  color: RGB;
  alpha: number;
  /** 1 为叠加发光 */
  add: number;
}

const AIR: Record<Air, AirPreset> = {
  rain: {
    count: 420,
    move: [0.55, 0, 0.05, 0.55],
    shape: [22, 0, 0],
    color: [0.8, 0.9, 0.88],
    alpha: 0.3,
    add: 0,
  },
  snow: {
    count: 620,
    move: [0.045, 0.012, 0.012, 1.3],
    shape: [1, 0, 0],
    color: [1, 1, 1],
    alpha: 0.85,
    add: 0,
  },
  embers: {
    count: 240,
    move: [-0.07, 0.02, 0.012, 1],
    shape: [1.5, 0, 0.8],
    color: [1, 0.45, 0.14],
    alpha: 0.95,
    add: 1,
  },
  petals: {
    count: 70,
    move: [0.03, 0.03, 0.02, 2.6],
    shape: [0.6, 1.4, 0],
    color: [0.78, 0.1, 0.13],
    alpha: 0.85,
    add: 0,
  },
  fireflies: {
    count: 70,
    move: [-0.006, 0.03, 0.002, 2.2],
    shape: [1, 0, 1],
    color: [1, 0.86, 0.45],
    alpha: 0.75,
    add: 1,
  },
  mist: {
    count: 16,
    move: [0, 0.02, 0.006, 70],
    shape: [0.5, 0, 0.3],
    color: [0.5, 0.62, 0.75],
    alpha: 0.05,
    add: 0,
  },
  dust: {
    count: 160,
    move: [-0.005, 0.02, 0.003, 0.9],
    shape: [1, 0, 0.7],
    color: [1, 0.86, 0.62],
    alpha: 0.7,
    add: 1,
  },
};

// ── 版面（量出来的） ──────────────────────────────────────────────────────

interface Box {
  top: number;
  bottom: number;
}

interface Glyph {
  el: HTMLElement;
  /** 所在 sticky 段的文档位置，与字在这一屏里的位置 */
  stage: Box;
  x: number;
  y: number;
  w: number;
  h: number;
  texture: WebGLTexture | null;
  color: RGB;
}

interface Chapter {
  id: string;
  config: SceneConfig;
  open: Box;
  title: Box;
  close: Box;
  glyph: Glyph | null;
  quote: HTMLElement | null;
  /** 各回的墨转不同的角度 */
  turn: number;
}

interface Plate {
  img: WebGLTexture;
  depth: WebGLTexture;
  aspect: number;
  since: number;
}

type LineState = readonly [
  width: number,
  cinnabar: number,
  alpha: number,
  tremor: number,
];
type Point = [
  x: number,
  y: number,
  along: number,
  width: number,
  cinnabar: number,
  alpha: number,
];

export interface InkEngine {
  destroy: () => void;
}

/** 线的带子比笔画宽出这么多，留给辉光 */
const PAD = 12;
const MAX_POINTS = 420;

export function createInkEngine(
  canvas: HTMLCanvasElement,
  root: HTMLElement,
  onLost: () => void,
): InkEngine | null {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "high-performance",
  });
  if (!gl) return null;

  const plateProgram = createProgram(gl, fullscreenVertex, plateFragment);
  const stainProgram = createProgram(gl, stainVertex, stainFragment);
  const lineProgram = createProgram(gl, lineVertex, lineFragment);
  const glyphProgram = createProgram(gl, glyphVertex, glyphFragment);
  const airProgram = createProgram(gl, airVertex, airFragment);

  const emptyVao = gl.createVertexArray();
  const lineVao = gl.createVertexArray();
  const lineBuffer = gl.createBuffer();
  const lineData = new Float32Array(MAX_POINTS * 2 * 7);
  gl.bindVertexArray(lineVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, lineData.byteLength, gl.DYNAMIC_DRAW);
  [2, 2, 3].forEach((size, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, 28, [0, 8, 16][i]);
  });

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 1);

  const texture = (mipmap: boolean, upload: () => void) => {
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    upload();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
    );
    if (mipmap) gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  };

  const inks = new Map<InkKind, WebGLTexture>();
  const inkOf = (kind: InkKind) => {
    let t = inks.get(kind);
    if (!t) {
      const data = createInkMap(kind, { blot: 7, burst: 21, drop: 9 }[kind]);
      t = texture(false, () =>
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R16F,
          INK_SIZE,
          INK_SIZE,
          0,
          gl.RED,
          gl.FLOAT,
          data,
        ),
      );
      inks.set(kind, t);
    }
    return t;
  };

  // ── 量版面 ──────────────────────────────────────────────────────────────

  let W = 1;
  let H = 1;
  let dpr = 1;
  let quality = 1;
  let axis = 0;
  let chapters: Chapter[] = [];
  let nodes: { el: HTMLElement; id: number; y: number }[] = [];
  let texts: { el: HTMLElement; y: number; shown: number }[] = [];
  let keys: { y: number; state: LineState }[] = [];
  let stains: {
    big: boolean;
    x: number;
    y: number;
    size: number;
    alpha: number;
    turn: number;
  }[] = [];
  let fall: Box | null = null;
  let fallGlyph: Glyph | null = null;
  let fallLines: HTMLElement[] = [];
  let finale: Box | null = null;
  let finaleEl: HTMLElement | null = null;
  let heroEl: HTMLElement | null = null;
  let destroyed = false;

  const res = () => [canvas.width, canvas.height] as const;

  const box = (el: Element | null): Box => {
    if (!el) return { top: 0, bottom: 0 };
    const r = el.getBoundingClientRect();
    return { top: r.top + window.scrollY, bottom: r.bottom + window.scrollY };
  };

  const sizeCanvas = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2) * quality;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const drawGlyph = (g: Glyph) => {
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(g.w * scale));
    cv.height = Math.max(1, Math.round(g.h * scale));
    const ctx = cv.getContext("2d")!;
    const style = getComputedStyle(g.el);
    const chars = Array.from(g.el.textContent ?? "");
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${parseFloat(style.fontSize) * scale}px ${style.fontFamily}`;
    const vertical = style.writingMode.startsWith("vertical");
    const step = (vertical ? cv.height : cv.width) / chars.length;
    chars.forEach((c, i) => {
      const p = step * (i + 0.5);
      if (vertical) ctx.fillText(c, cv.width / 2, p);
      else ctx.fillText(c, p, cv.height / 2);
    });
    g.texture = texture(true, () =>
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv),
    );
  };

  const measureGlyph = (el: HTMLElement | null): Glyph | null => {
    const sticky = el?.closest<HTMLElement>("[data-sticky]");
    if (!el || !sticky) return null;
    const r = el.getBoundingClientRect();
    const s = sticky.getBoundingClientRect();
    const rgb = getComputedStyle(el)
      .getPropertyValue("--glyph")
      .trim()
      .split(" ")
      .map(Number);
    const glyph: Glyph = {
      el,
      stage: box(sticky.parentElement),
      x: r.left - s.left,
      y: r.top - s.top,
      w: r.width,
      h: r.height,
      texture: null,
      color: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255],
    };
    drawGlyph(glyph);
    return glyph;
  };

  const measure = () => {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    sizeCanvas();

    const all = (selector: string, from: ParentNode = root) =>
      Array.from(from.querySelectorAll<HTMLElement>(selector));
    axis = all("[data-axis]")[0]?.getBoundingClientRect().left ?? W / 2;

    for (const g of [fallGlyph, ...chapters.map((c) => c.glyph)]) {
      if (g?.texture) gl.deleteTexture(g.texture);
    }

    chapters = all("[data-chapter]").map((el, i) => ({
      id: el.dataset.chapter!,
      config: SCENES[el.dataset.chapter!],
      open: box(el.querySelector("[data-part=open]")),
      title: box(el.querySelector("[data-part=title]")),
      close: box(el.querySelector("[data-part=close]")),
      glyph: measureGlyph(el.querySelector("[data-part=title] [data-glyph]")),
      quote: el.querySelector<HTMLElement>("[data-quote]"),
      turn: i * 2.1,
    }));

    nodes = all("[data-node]").map((el) => {
      const b = box(el.querySelector("[data-dot]"));
      return { el, id: Number(el.dataset.node), y: (b.top + b.bottom) / 2 };
    });

    texts = all("[data-line]").map((el) => ({
      el,
      // 竖排时一段里各列同高，按列序错开，浮现的次序才是从右往左
      y: box(el).top + (el.dataset.vertical ? Number(el.dataset.line) * 44 : 0),
      shown: -1,
    }));

    const fallEl = all("[data-part=fall]")[0] ?? null;
    fall = fallEl ? box(fallEl) : null;
    fallGlyph = measureGlyph(
      fallEl?.querySelector<HTMLElement>("[data-glyph]") ?? null,
    );
    fallLines = fallEl ? all("[data-fall-line]", fallEl) : [];

    finaleEl = all("[data-finale]")[0] ?? null;
    finale = finaleEl ? box(finaleEl) : null;
    heroEl = all("[data-hero]")[0] ?? null;

    keys = [
      { y: TIP * H, state: [2.6, 1, 1, 0] },
      { y: (TIP + 0.7) * H, state: LINE["1"] },
    ];
    for (const n of nodes) {
      const state = LINE[String(n.id)];
      if (state) keys.push({ y: n.y, state });
    }
    if (finale) keys.push({ y: finale.top, state: [2.2, 1, 1, 0] });

    // #16 小产、废后自缢：线上滴下一滴；#19 恩宠至极：朱砂漫成一片
    const yOf = (id: number) => nodes.find((n) => n.id === id)?.y;
    const drop = yOf(16);
    const peak = yOf(19);
    stains = [];
    if (drop)
      stains.push({
        big: false,
        x: axis + 2,
        y: drop + H * 0.1,
        size: 170,
        alpha: 0.9,
        turn: 1,
      });
    if (peak)
      stains.push({
        big: true,
        x: axis,
        y: peak,
        size: Math.max(W, H) * 1.5,
        alpha: 0.42,
        turn: 4,
      });
  };

  // ── 素材：只留眼前和下一回 ──────────────────────────────────────────────

  const plates = new Map<string, Plate | "loading">();
  const loadBitmap = async (src: string) => {
    const response = await fetch(src);
    if (!response.ok) throw new Error(`${response.status} ${src}`);
    return createImageBitmap(await response.blob(), {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    });
  };
  const uploadBitmap = (b: ImageBitmap, mipmap: boolean) => {
    const t = texture(mipmap, () =>
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b),
    );
    b.close();
    return t;
  };
  const loadPlate = async (id: string) => {
    plates.set(id, "loading");
    try {
      const [img, depth] = await Promise.all([
        loadBitmap(`/story/qjtx/${id}.avif`),
        loadBitmap(`/story/qjtx/depth/${id}.webp`),
      ]);
      if (destroyed) return;
      const aspect = img.width / img.height;
      plates.set(id, {
        img: uploadBitmap(img, true),
        depth: uploadBitmap(depth, false),
        aspect,
        since: performance.now(),
      });
    } catch (error) {
      console.error("[qjtx] 插图加载失败", id, error);
    }
  };
  const managePlates = (scroll: number) => {
    for (const c of chapters) {
      const near =
        scroll > c.open.top - H * 5 && scroll < c.close.bottom + H * 2;
      const plate = plates.get(c.id);
      if (near && !plate) void loadPlate(c.id);
      else if (!near && plate && plate !== "loading") {
        gl.deleteTexture(plate.img);
        gl.deleteTexture(plate.depth);
        plates.delete(c.id);
      }
    }
  };

  // ── 画线、画墨、画字 ────────────────────────────────────────────────────

  const lineAt = (y: number): LineState => {
    let i = 1;
    while (i < keys.length - 1 && keys[i].y < y) i++;
    const a = keys[i - 1];
    const b = keys[i];
    const t = smooth(a.y, b.y, y);
    const thin = W < 768 ? 0.72 : 1;
    return [
      Math.max(0.8, lerp(a.state[0], b.state[0], t) * thin),
      lerp(a.state[1], b.state[1], t),
      lerp(a.state[2], b.state[2], t),
      lerp(a.state[3], b.state[3], t),
    ];
  };

  /** 开场那一点在正中；窄屏上线靠左，要从正中弯过去 */
  const lineX = (y: number) =>
    lerp(W / 2, axis, smooth(TIP * H + 10, (TIP + 0.75) * H, y));

  const drawLine = (points: Point[], alpha: number) => {
    const n = Math.min(points.length, MAX_POINTS);
    if (n < 2 || alpha <= 0.002) return;
    let o = 0;
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const half = p[3] / 2 + PAD;
      for (const side of [-1, 1]) {
        lineData[o++] = (p[0] - (dy / len) * half * side) * dpr;
        lineData[o++] = (p[1] + (dx / len) * half * side) * dpr;
        lineData[o++] = side;
        lineData[o++] = p[2];
        lineData[o++] = p[3];
        lineData[o++] = p[4];
        lineData[o++] = p[5];
      }
    }
    gl.bindVertexArray(lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, lineData.subarray(0, o));
    lineProgram.use({ uRes: res(), uPad: PAD, uAlpha: alpha });
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n * 2);
    gl.bindVertexArray(emptyVao);
  };

  const drawStain = (
    kind: InkKind,
    x: number,
    y: number,
    size: number,
    p: number,
    alpha: number,
    color: RGB,
    turn = 0,
  ) => {
    if (p <= 0 || alpha <= 0.002) return;
    if (y + size / 2 < 0 || y - size / 2 > H) return;
    stainProgram.use(
      {
        uRes: res(),
        uDpr: dpr,
        uInkC: [x * dpr, y * dpr],
        uInkS: size * dpr,
        uInkR: turn,
        uP: p,
        uInkCol: color,
        uAlpha: alpha,
      },
      { uInk: inkOf(kind) },
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const drawText = (
    g: Glyph,
    scroll: number,
    show: number,
    hide: number,
    dx = 0,
    dy = 0,
  ) => {
    if (!g.texture || show <= 0 || hide >= 1) return;
    // 和 DOM 里的 sticky 同样的算法：没到就跟着走，到了就停住
    const stuck =
      scroll < g.stage.top
        ? g.stage.top - scroll
        : Math.min(0, g.stage.bottom - H - scroll);
    glyphProgram.use(
      {
        uRes: res(),
        uDpr: dpr,
        uRect: [
          (g.x + dx) * dpr,
          (g.y + stuck + dy) * dpr,
          g.w * dpr,
          g.h * dpr,
        ],
        uColor: g.color,
        uWet: CINNABAR,
        uIn: show,
        uOut: hide,
      },
      { uMap: g.texture },
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const resolveCam = (c: Chapter, aspect: number, a: number, b: number) => {
    const [from, mid, to]: readonly Cam[] =
      W < H ? c.config.narrow : c.config.wide;
    const pick = (i: 0 | 1 | 2) => lerp(lerp(from[i], mid[i], a), to[i], b);
    const base = Math.max(W / aspect, H);
    const zoom = pick(2);
    const sx = aspect * base * zoom;
    const sy = base * zoom;
    // 画面不露出图外的黑边
    return {
      x: clamp(pick(0), W / 2 / sx, 1 - W / 2 / sx),
      y: clamp(pick(1), H / 2 / sy, 1 - H / 2 / sy),
      sx,
      sy,
      zoom,
    };
  };

  // ── 一帧 ────────────────────────────────────────────────────────────────

  let eased = window.scrollY;
  let pointerX = 0;
  let pointerY = 0;
  let px = 0;
  let py = 0;
  let born = performance.now();
  let last = born;
  let raf = 0;
  let slowFrames = 0;
  let managedAt = -1e9;

  const draw = (now: number) => {
    raf = requestAnimationFrame(draw);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const time = (now - born) / 1000;
    const scroll = window.scrollY;
    // 墨与镜头略微滞后于手，滚轮一格一格时才不顿；线和字贴着版面，不滞后
    eased += (scroll - eased) * (1 - Math.exp(-dt * 9));
    if (Math.abs(scroll - eased) > H * 3) eased = scroll;
    px += (pointerX - px) * (1 - Math.exp(-dt * 3));
    py += (pointerY - py) * (1 - Math.exp(-dt * 3));
    if (Math.abs(scroll - managedAt) > H * 0.3) {
      managedAt = scroll;
      managePlates(scroll);
    }

    // 持续掉帧就降分辨率，不做机型分档
    slowFrames = dt > 0.024 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
    if (slowFrames > 50 && quality > 0.5 && time > 4) {
      quality *= 0.8;
      slowFrames = 0;
      sizeCanvas();
    }

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindVertexArray(emptyVao);

    const tipY = TIP * H;
    const tipDoc = scroll + tipY;
    const tipX = lineX(tipDoc);
    let lineAlpha = 1;
    let plateShown = 0;
    let threadMix = 0;
    let threadPts: [number, number][] | null = null;

    // ── 画 ──
    for (const c of chapters) {
      const { cut } = c.config;
      const openP = clamp(
        (eased + tipY - c.open.top) / (c.title.top - c.open.top),
      );
      const closeP = clamp(
        (eased - (c.close.top - H * 0.55)) /
          ((c.close.bottom - c.close.top) * 0.85),
      );
      if (openP <= 0 || closeP >= 1) continue;

      const loaded = plates.get(c.id);
      const plate = loaded && loaded !== "loading" ? loaded : null;
      const readP = clamp((eased - c.title.top) / (c.close.top - c.title.top));
      const cam = resolveCam(
        c,
        plate?.aspect ?? 1.6,
        inOut(openP),
        inOut(readP),
      );

      let p = 2;
      let soft = 0;
      let fade = 1;
      let flash = 0;
      let kind: InkKind = "blot";
      let turn = c.turn;
      if (closeP > 0) {
        // 收：画退回墨里，墨退回笔尖
        p = 1.5 * (1 - smooth(0, 0.96, closeP));
        soft = 0.12;
        turn += 1.3;
        kind = "drop";
        lineAlpha = smooth(0.62, 1, closeP);
      } else if (openP < 1) {
        if (cut === "hard") {
          fade = openP > 0.42 ? 1 : 0;
          flash = fade * Math.exp(-(openP - 0.42) * 9);
          lineAlpha = 1 - fade;
        } else if (cut === "thread") {
          fade =
            0.4 * smooth(0.08, 0.4, openP) + 0.6 * smooth(0.62, 0.95, openP);
          threadMix = inOut(smooth(0.1, 0.6, openP));
          threadPts = THREAD.map(([u, v]) => [
            W / 2 + (u - cam.x) * cam.sx,
            H / 2 + (v - cam.y) * cam.sy,
          ]);
          lineAlpha = 1 - smooth(0.84, 0.97, openP);
        } else {
          p = 1.5 * Math.pow(openP, cut === "burst" ? 0.8 : 1.15);
          soft = cut === "dissolve" ? 0.45 : 0;
          kind = cut === "burst" ? "burst" : "blot";
          lineAlpha = 1 - smooth(0.05, 0.4, openP);
        }
      } else {
        lineAlpha = 0;
      }
      const opened = cut === "hard" ? fade : smooth(0, 0.6, openP);
      plateShown = Math.max(
        plateShown,
        closeP > 0 ? 1 - smooth(0.45, 0.95, closeP) : opened,
      );

      const cinnabar = lineAt(c.open.top)[1];
      const tint = PALE.map((v, i) => lerp(v, CINNABAR[i], cinnabar));
      const [sr, sg, sb, amount] = c.config.scrim;
      const scrim =
        amount *
        (W < H ? 0.8 : 1) *
        (0.55 * smooth(c.title.top - H * 0.2, c.title.top + H * 0.2, eased) +
          0.45 * smooth(c.title.bottom - H, c.title.bottom - H * 0.4, eased)) *
        (1 - smooth(0, 0.3, closeP));
      const ready = plate ? smooth(0, 700, now - plate.since) : 0;
      // 晕开时没有视差，线才能和画里的红线严丝合缝
      const depth = smooth(0.7, 1, openP);
      const reach =
        2 * Math.hypot(Math.max(tipX, W - tipX), Math.max(tipY, H - tipY));
      plateProgram.use(
        {
          uRes: res(),
          uDpr: dpr,
          uInkC: [tipX * dpr, tipY * dpr],
          uInkS: reach * 1.04 * dpr,
          uInkR: turn,
          uP: p,
          uSoft: soft,
          uInkCol: tint,
          uFade: fade,
          uReady: ready,
          uAnchor: [(W / 2) * dpr, (H / 2) * dpr],
          uCam: [cam.x, cam.y],
          uScale: [cam.sx * dpr, cam.sy * dpr],
          uShift: [
            depth *
              (-0.05 * (cam.x - 0.5) -
                0.012 * px +
                0.003 * Math.sin(time * 0.31)),
            depth *
              (-0.03 * (cam.y - 0.5) -
                0.008 * py +
                0.003 * Math.cos(time * 0.23)),
          ],
          uDolly: depth * 0.16 * Math.log(cam.zoom),
          uScrim: [sr / 255, sg / 255, sb / 255],
          uScrimAmt: scrim,
          uScrimSide:
            W < H || c.config.side === "center"
              ? 0
              : c.config.side === "left"
                ? -1
                : 1,
          uFlash: flash,
          uTime: time,
        },
        {
          uInk: inkOf(kind),
          ...(plate ? { uImg: plate.img, uDepth: plate.depth } : {}),
        },
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 氛围跟着画一起进出
      const air = AIR[c.config.air];
      const airAlpha =
        air.alpha *
        ready *
        (closeP > 0
          ? 1 - smooth(0.1, 0.6, closeP)
          : cut === "hard"
            ? fade
            : smooth(0.4, 0.95, openP));
      if (airAlpha > 0.004) {
        airProgram.use({
          uRes: res(),
          uDpr: dpr,
          uTime: time,
          uMove: air.move,
          uShape: air.shape,
          uColor: air.color,
          uAlpha: airAlpha,
          uAdd: air.add,
          uScroll: eased / H,
        });
        const count = air.count * c.config.density * (W < H ? 0.5 : 1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(count));
      }

      const { top, bottom } = c.title;
      const hide = smooth(bottom - H * 1.2, bottom - H * 0.72, eased);
      if (c.glyph) {
        const show = smooth(top - H * 0.28, top + H * 0.3, eased);
        drawText(c.glyph, scroll, show, hide);
      }
      if (c.quote) {
        const show = smooth(top + H * 0.15, top + H * 0.45, eased);
        c.quote.style.opacity = (show * (1 - hide)).toFixed(3);
      }
    }

    // ── 线上滴落与漫开的朱砂 ──
    for (const s of stains) {
      const past = (tipDoc - s.y) / H;
      const p = smooth(0, 0.75, past + 0.1);
      const fading = s.big ? 1 - smooth(0.45, 1.1, past) : 1;
      drawStain(
        s.big ? "blot" : "drop",
        s.x,
        s.big ? tipY : s.y - scroll,
        s.size,
        p * (s.big ? 0.95 : 0.8),
        s.alpha * fading * lineAlpha,
        CINNABAR,
        s.turn,
      );
    }

    // ── #26：线断，坠落，全黑，城陷 ──
    let fallP = 0;
    if (fall) {
      fallP = clamp((eased - fall.top) / (fall.bottom - fall.top - H));
    }
    const broken = fallP > 0.41 && fallP < 1;

    // ── 终章：线收成一滴泪 ──
    let finaleP = 0;
    if (finale) {
      const from = finale.top - H * 0.5;
      finaleP = clamp((eased - from) / (finale.bottom - H - from));
    }

    const lineTop = Math.max(-30, tipY - scroll);
    const strand = (y0: number, y1: number) => {
      const points: Point[] = [];
      const n = Math.max(
        2,
        Math.min(MAX_POINTS, Math.ceil(Math.abs(y1 - y0) / 4)),
      );
      for (let i = 0; i < n; i++) {
        const y = lerp(y0, y1, i / (n - 1));
        const doc = y + scroll;
        const [width, red, alpha, tremor] = lineAt(doc);
        const shake =
          tremor *
          (wave(doc * 0.045) * 3.4 + wave(doc * 0.013 + time * 2.2) * 2.4);
        points.push([
          lineX(doc) + shake,
          y,
          doc,
          width * clamp((y1 - y) / 14, 0.35, 1),
          red,
          alpha,
        ]);
      }
      return points;
    };

    if (threadPts) {
      // 线入画：竖线从笔尖开始弯，一点点变成画里那根红线
      const path = threadPts;
      const seg = path.length - 1;
      const n = 170;
      const [width, , alpha] = lineAt(tipDoc);
      const points: Point[] = [];
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const k = Math.min(Math.floor(t * seg), seg - 1);
        const f = t * seg - k;
        const [p0, p1, p2, p3] = [k - 1, k, k + 1, k + 2].map(
          (j) => path[clamp(j, 0, seg)],
        );
        const curve = (axisIndex: 0 | 1) => {
          const [a, b, d, e] = [p0, p1, p2, p3].map((q) => q[axisIndex]);
          return (
            0.5 *
            (2 * b +
              (d - a) * f +
              (2 * a - 5 * b + 4 * d - e) * f * f +
              (3 * b - a - 3 * d + e) * f * f * f)
          );
        };
        const y = lerp(lineTop, tipY, t);
        const m = smooth(0, 1, threadMix * 1.6 - (1 - t) * 0.6);
        points.push([
          lerp(lineX(y + scroll), curve(0), m),
          lerp(y, curve(1), m),
          t * 900,
          width,
          1,
          alpha,
        ]);
      }
      drawLine(points, lineAlpha);
    } else if (broken) {
      // 上半截缩回去，下半截一边歪一边坠出屏幕
      const cutY = H * 0.3;
      const t = clamp((fallP - 0.42) / 0.14);
      const upper = cutY - t * H * 0.26;
      if (upper > lineTop)
        drawLine(strand(lineTop, upper), 1 - smooth(0.44, 0.55, fallP));
      const turn = t * 0.35;
      if (t < 1) {
        drawLine(
          strand(cutY, tipY).map((q): Point => {
            const dy = q[1] - cutY;
            return [
              q[0] - Math.sin(turn) * dy,
              cutY + Math.cos(turn) * dy + t * t * H * 1.25,
              q[2],
              q[3],
              q[4],
              q[5],
            ];
          }),
          1,
        );
      }
    } else {
      const from = lerp(lineTop, tipY, smooth(0, 0.16, finaleP));
      if (tipY - from > 2) drawLine(strand(from, tipY), lineAlpha);
    }

    // ── 笔尖那一点 ──
    if (!threadPts && !broken && finaleP < 0.02) {
      const [width, red, alpha] = lineAt(tipDoc);
      // 开场：一滴朱砂落在黑里，慢慢洇开；一滚就被拉成线
      const hero = 1 - smooth(0, H * 0.45, scroll);
      if (hero > 0.01) {
        const bloom = 1 - Math.exp(-Math.max(0, time - 0.5) * 0.9);
        const breath = 1 + 0.03 * Math.sin(time * 1.3);
        drawStain(
          "drop",
          W / 2,
          tipY,
          Math.min(W, H) * 0.34,
          0.3 * hero * bloom * breath,
          1,
          [0.74, 0.08, 0.1],
          0.6,
        );
      }
      const tint = PALE.map((v, i) => lerp(v * 1.5, BRIGHT[i], red)) as RGB;
      drawStain(
        "drop",
        tipX,
        tipY,
        24 + Math.min(width, 5) * 7,
        0.42,
        lineAlpha * alpha * (1 - hero),
        tint,
        2,
      );
    }

    // ── 城陷 ──
    if (fallGlyph && fallP > 0) {
      const hit = clamp((fallP - 0.64) / 0.02);
      const ring = hit * Math.exp(-Math.max(0, fallP - 0.64) * 34);
      drawStain(
        "burst",
        W / 2,
        H / 2,
        Math.hypot(W, H) * 1.2,
        hit * (0.42 + 0.3 * smooth(0.64, 0.95, fallP)),
        hit * (1 - smooth(0.9, 1, fallP)) * 0.85,
        [0.4, 0.03, 0.05],
        1,
      );
      drawText(
        fallGlyph,
        scroll,
        smooth(0.635, 0.68, fallP),
        smooth(0.9, 0.99, fallP),
        Math.sin(fallP * 900) * 16 * ring,
        Math.cos(fallP * 700) * 12 * ring,
      );
    }
    fallLines.forEach((el, i) => {
      const late = i >= 3;
      const at = late ? 0.72 + (i - 3) * 0.045 : 0.03 + i * 0.11;
      const out = late ? 0.9 : 0.46;
      el.style.opacity = (
        smooth(at, at + 0.05, fallP) *
        (1 - smooth(out, out + 0.08, fallP))
      ).toFixed(3);
    });

    if (finale && finaleP > 0) {
      // 泪先在笔尖聚起来，坠下，晕成满屏朱砂
      const drop = clamp((finaleP - 0.18) / 0.14);
      const landY = H * 0.8;
      if (drop < 1) {
        drawStain(
          "drop",
          tipX,
          lerp(tipY, landY, drop * drop),
          30 + 26 * smooth(0.06, 0.16, finaleP),
          0.42,
          1,
          BRIGHT,
          2,
        );
      } else {
        drawStain(
          "burst",
          tipX,
          landY,
          2.1 * Math.hypot(Math.max(tipX, W - tipX), landY),
          0.04 + 1.3 * smooth(0.32, 0.8, finaleP),
          1,
          [0.5, 0.045, 0.065],
          2.6,
        );
      }
    }
    finaleEl?.style.setProperty("--in", smooth(0.62, 0.86, finaleP).toFixed(3));

    // ── 网页上的字：经过屏幕时浮现、离开时隐去 ──
    if (heroEl) {
      heroEl.style.opacity = (1 - smooth(H * 0.05, H * 0.4, scroll)).toFixed(3);
    }
    for (const n of nodes) {
      const y = n.y - scroll;
      if (y < -H || y > H * 2) continue;
      const near =
        y > tipY
          ? 1 - 0.8 * smooth(0, H * 0.42, y - tipY)
          : 1 - 0.75 * smooth(H * 0.2, H * 0.5, tipY - y);
      n.el.style.opacity =
        n.id === 26 ? "1" : (near * (1 - plateShown)).toFixed(3);
      n.el.dataset.passed = y <= tipY + 1 ? "1" : "";
    }
    for (const t of texts) {
      const y = t.y - scroll;
      const o =
        y < -H * 1.5 || y > H * 1.5
          ? 0
          : (1 - smooth(H * 0.7, H * 0.94, y)) * smooth(-H * 0.12, H * 0.1, y);
      if (Math.abs(o - t.shown) < 0.004) continue;
      t.shown = o;
      t.el.style.opacity = o.toFixed(3);
    }
  };

  // ── 起停 ────────────────────────────────────────────────────────────────

  let measureTimer = 0;
  const observer = new ResizeObserver(() => {
    window.clearTimeout(measureTimer);
    measureTimer = window.setTimeout(() => {
      measure();
      managePlates(window.scrollY);
    }, 120);
  });
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    pointerX = (e.clientX / W) * 2 - 1;
    pointerY = (e.clientY / H) * 2 - 1;
  };
  const onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    if (!destroyed) onLost();
  };

  // 大字要等刻本字体到了才能画进纹理
  void Promise.all(
    Array.from(root.querySelectorAll<HTMLElement>("[data-glyph]"), (el) =>
      document.fonts
        .load(`80px ${getComputedStyle(el).fontFamily}`, el.textContent ?? "")
        .catch(() => undefined),
    ),
  ).then(() => {
    if (destroyed) return;
    measure();
    root.dataset.ready = "1";
    observer.observe(canvas);
    observer.observe(root);
    eased = window.scrollY;
    born = last = performance.now();
    raf = requestAnimationFrame(draw);
    // 墨图各要几十毫秒，趁读者看开场时分开算好
    (["blot", "burst"] as const).forEach((kind, i) =>
      window.setTimeout(() => !destroyed && inkOf(kind), 900 + i * 500),
    );
  });

  window.addEventListener("pointermove", onPointer, { passive: true });
  canvas.addEventListener("webglcontextlost", onContextLost);

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(measureTimer);
      observer.disconnect();
      window.removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      delete root.dataset.ready;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
