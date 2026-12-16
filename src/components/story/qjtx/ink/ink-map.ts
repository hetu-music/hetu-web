/**
 * 墨的到达时间图：算出墨从落点渗到纸上每一处要多久。
 * 滚动时只拿进度和这个时间比大小，所以正滚晕开、倒滚收回，画面完全一致。
 *
 * 做法：先造一张「纸」——各处渗得有快有慢，还有几条走得特别快的纤维；
 * 再用快速行进法（fast marching）从落点往外推，得到每格的到达时间。
 */

export type InkKind = "blot" | "burst" | "drop";

interface InkRecipe {
  /** 纸的不均匀程度：越大边缘越崎岖 */
  rough: number;
  /** 纤维的走墨优势：越大须越长 */
  fiber: number;
  /** 溅出的墨点数与散布半径（0..0.5） */
  splash: number;
  spread: number;
}

const RECIPES: Record<InkKind, InkRecipe> = {
  blot: { rough: 1.5, fiber: 1.5, splash: 16, spread: 0.3 },
  burst: { rough: 2.1, fiber: 2.4, splash: 44, spread: 0.42 },
  drop: { rough: 1.0, fiber: 1.1, splash: 5, spread: 0.14 },
};

export const INK_SIZE = 320;

function randomizer(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 值噪声与分形叠加，约 -1..1 */
function createNoise(random: () => number) {
  const table = new Float32Array(65536);
  for (let i = 0; i < table.length; i++) table[i] = random() * 2 - 1;
  const at = (x: number, y: number) => table[((y & 255) << 8) | (x & 255)];
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let fx = x - ix;
    let fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
    const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
    return top + (bottom - top) * fy;
  };
  return (x: number, y: number, octaves: number) => {
    let sum = 0;
    let amp = 0.6;
    for (let i = 0; i < octaves; i++) {
      sum += noise(x, y) * amp;
      x = x * 2.03 + 17.1;
      y = y * 2.03 + 9.3;
      amp *= 0.5;
    }
    return sum;
  };
}

/** 返回 size × size 的到达时间，落点在正中；圆内最远处约为 1 */
export function createInkMap(
  kind: InkKind,
  seed: number,
  size = INK_SIZE,
): Float32Array {
  const recipe = RECIPES[kind];
  const random = randomizer(seed);
  const fbm = createNoise(random);
  const count = size * size;

  // 纸：slow 是走一格要花的时间
  const slow = new Float32Array(count);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 7;
      const v = (y / size) * 7;
      const wx = u + fbm(u + 40, v, 2) * 1.1;
      const wy = v + fbm(u, v + 80, 2) * 1.1;
      const clump = fbm(wx, wy, 5);
      // 脊状噪声：只有接近 0 的地方是纤维，墨沿着它先走
      const ridge = Math.max(
        0,
        1 - Math.abs(fbm(wx * 2.3 + 9, wy * 2.3, 3)) * 5,
      );
      slow[y * size + x] = Math.exp(
        -(clump * recipe.rough + ridge * recipe.fiber * 0.6),
      );
    }
  }

  const time = new Float32Array(count).fill(Infinity);
  const done = new Uint8Array(count);

  // 二叉堆，存 [时间, 格]
  const heapT: number[] = [];
  const heapI: number[] = [];
  const push = (t: number, i: number) => {
    let k = heapT.length;
    heapT.push(t);
    heapI.push(i);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapT[p] <= t) break;
      heapT[k] = heapT[p];
      heapI[k] = heapI[p];
      k = p;
    }
    heapT[k] = t;
    heapI[k] = i;
  };
  const pop = () => {
    const top = heapI[0];
    const t = heapT.pop()!;
    const i = heapI.pop()!;
    const n = heapT.length;
    if (n > 0) {
      let k = 0;
      for (;;) {
        let c = k * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && heapT[c + 1] < heapT[c]) c++;
        if (heapT[c] >= t) break;
        heapT[k] = heapT[c];
        heapI[k] = heapI[c];
        k = c;
      }
      heapT[k] = t;
      heapI[k] = i;
    }
    return top;
  };

  const seedAt = (x: number, y: number, t: number) => {
    const i = Math.round(y) * size + Math.round(x);
    if (t < time[i]) {
      time[i] = t;
      push(t, i);
    }
  };
  const mid = size / 2;
  seedAt(mid, mid, 0);
  // 溅出的墨点：离得越远落得越晚，但都赶在大片墨到之前
  for (let k = 0; k < recipe.splash; k++) {
    const angle = random() * Math.PI * 2;
    const r = recipe.spread * Math.pow(random(), 0.7) * size;
    seedAt(
      mid + Math.cos(angle) * r,
      mid + Math.sin(angle) * r,
      r * (0.1 + random() * 0.4),
    );
  }

  const value = (x: number, y: number) =>
    x < 0 || y < 0 || x >= size || y >= size ? Infinity : time[y * size + x];
  while (heapT.length > 0) {
    const i = pop();
    if (done[i]) continue;
    done[i] = 1;
    const x = i % size;
    const y = (i - x) / size;
    for (let d = 0; d < 4; d++) {
      const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
      const ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const j = ny * size + nx;
      if (done[j]) continue;
      const a = Math.min(value(nx - 1, ny), value(nx + 1, ny));
      const b = Math.min(value(nx, ny - 1), value(nx, ny + 1));
      const s = slow[j];
      const t =
        Math.abs(a - b) >= s
          ? Math.min(a, b) + s
          : (a + b + Math.sqrt(2 * s * s - (a - b) * (a - b))) / 2;
      if (t < time[j]) {
        time[j] = t;
        push(t, j);
      }
    }
  }

  // 按圆内 98% 的到达时间归一，个别渗不进的死角不拖慢整体
  const inside: number[] = [];
  for (let y = 0; y < size; y += 3) {
    for (let x = 0; x < size; x += 3) {
      if (Math.hypot(x - mid, y - mid) < mid) inside.push(time[y * size + x]);
    }
  }
  inside.sort((a, b) => a - b);
  const scale = 1 / inside[Math.floor(inside.length * 0.98)];
  for (let i = 0; i < count; i++) time[i] = Math.min(time[i] * scale, 1.15);
  return time;
}
