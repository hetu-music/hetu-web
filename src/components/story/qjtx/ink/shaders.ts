/** 全部着色器。颜色直接按 sRGB 算，输出预乘 alpha */

const HEAD = /* glsl */ `#version 300 es
precision highp float;
`;

const NOISE = /* glsl */ `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
/** 0..1 */
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s / 0.9375;
}
`;

/** 墨到达某个像素的时间：查图，再补上比网格更细的毛边 */
const ARRIVE = /* glsl */ `
uniform sampler2D uInk;
uniform vec2 uInkC;    // 落点，设备像素
uniform float uInkS;   // 整张图铺多宽，设备像素
uniform float uInkR;   // 转个角度，同一张图就不像同一摊墨
uniform float uDpr;
float arrive(vec2 f) {
  vec2 q = (f - uInkC) / uInkS;
  float c = cos(uInkR), s = sin(uInkR);
  q = mat2(c, s, -s, c) * q;
  vec2 g = f / uDpr;
  q += (vec2(noise(g / 46.0), noise(g / 46.0 + 31.0)) - 0.5) * 0.016;
  float t = texture(uInk, q + 0.5).r;
  return t + (fbm(g / 15.0) - 0.5) * 0.05 + (noise(g / 1.7) - 0.5) * 0.012;
}
`;

export const fullscreenVertex = /* glsl */ `${HEAD}
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** 插图：墨先到，画在墨里慢慢显出来 */
export const plateFragment = /* glsl */ `${HEAD}
${NOISE}
${ARRIVE}
uniform sampler2D uImg;
uniform sampler2D uDepth;
uniform vec2 uRes;
uniform float uReady;
uniform float uP;
uniform float uSoft;
uniform vec3 uInkCol;
uniform float uFade;
uniform vec2 uAnchor;
uniform vec2 uCam;
uniform vec2 uScale;
uniform vec2 uShift;
uniform float uDolly;
uniform vec3 uScrim;
uniform float uScrimAmt;
uniform float uScrimSide;
uniform float uFlash;
uniform float uTime;
out vec4 outColor;

vec2 parallax(vec2 uv) {
  float h = texture(uDepth, uv).r;
  vec2 off = (h - 0.4) * (uShift + (uv - uCam) * uDolly);
  h = texture(uDepth, clamp(uv - off, 0.0, 1.0)).r;
  return clamp(uv - (h - 0.4) * (uShift + (uv - uCam) * uDolly), 0.0, 1.0);
}

void main() {
  vec2 f = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float develop = 1.0, cover = 1.0;
  vec3 film = vec3(0.0);
  if (uP < 1.6) {
    float d = uP - arrive(f);
    cover = smoothstep(0.0, 0.010 + uSoft * 0.25, d);
    if (cover <= 0.0) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    // 前沿积墨最浓，往里渐淡，画随之显影
    float rim = exp(-max(d, 0.0) * 55.0);
    float body = exp(-max(d, 0.0) * 5.0);
    float grain = 0.72 + 0.5 * fbm(f / uDpr / 60.0 + 5.0);
    film = uInkCol * (0.30 + 0.85 * rim + 0.34 * body) * grain;
    develop = smoothstep(0.035, 0.30 + uSoft, d);
  }
  develop *= uReady;

  vec3 col = film;
  if (develop > 0.0) {
    vec2 uv = parallax(uCam + (f - uAnchor) / uScale);
    vec3 img = texture(uImg, uv).rgb;
    float luma = dot(img, vec3(0.299, 0.587, 0.114));
    // 刚显影时颜色还没吃进去
    img = mix(vec3(luma) * 0.85, img, smoothstep(0.2, 1.0, develop));

    float x = f.x / uRes.x;
    float side = uScrimSide == 0.0 ? 1.0
      : smoothstep(0.64, 0.14, uScrimSide < 0.0 ? x : 1.0 - x);
    img = mix(img, uScrim, uScrimAmt * side);

    vec2 c = f / uRes - 0.5;
    img *= 1.0 - 0.55 * smoothstep(0.35, 0.85, length(c * vec2(1.0, 0.9)));
    img += (hash(f + fract(uTime) * 61.0) - 0.5) * 0.035;
    img *= 1.0 + uFlash * 1.6;
    col = mix(film, img, develop);
  }
  outColor = vec4(col * cover * uFade, 1.0);
}`;

/** 一摊纯色的墨：开场的朱砂、线上滴落的、终章那滴泪 */
export const stainVertex = /* glsl */ `${HEAD}
uniform vec2 uRes;
uniform vec2 uInkC;
uniform float uInkS;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5;
  vec2 p = uInkC + q * uInkS;
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
}`;

export const stainFragment = /* glsl */ `${HEAD}
${NOISE}
${ARRIVE}
uniform vec2 uRes;
uniform float uP;
uniform vec3 uInkCol;
uniform float uAlpha;
out vec4 outColor;
void main() {
  vec2 f = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float d = uP - arrive(f);
  float cover = smoothstep(0.0, 0.012, d);
  if (cover <= 0.0) discard;
  float rim = exp(-d * 48.0);
  float density = (0.86 + 0.1 * fbm(f / uDpr / 240.0) + 0.1 * (noise(f / uDpr / 1.3) - 0.5)) * (0.8 + 0.5 * rim);
  float a = cover * uAlpha;
  outColor = vec4(uInkCol * density * a, a);
}`;

/** 线：带状网格，毛边与飞白在这里 */
export const lineVertex = /* glsl */ `${HEAD}
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aSideAlong;
layout(location = 2) in vec3 aState; // 宽、朱、浓
uniform vec2 uRes;
out vec2 vSA;
out vec3 vState;
void main() {
  vSA = aSideAlong;
  vState = aState;
  gl_Position = vec4(aPos.x / uRes.x * 2.0 - 1.0, 1.0 - aPos.y / uRes.y * 2.0, 0.0, 1.0);
}`;

export const lineFragment = /* glsl */ `${HEAD}
${NOISE}
uniform float uPad;
uniform float uAlpha;
in vec2 vSA;
in vec3 vState;
out vec4 outColor;
void main() {
  float hw = vState.x * 0.5;
  float x = vSA.x * (hw + uPad);
  float n = noise(vec2(vSA.y * 0.09, sign(x) * 7.0)) * 2.0 - 1.0;
  float e = hw * (1.0 + 0.32 * n);
  float core = 1.0 - smoothstep(e - 0.6, e + 0.6, abs(x));
  // 飞白只在线够粗时才看得出来
  float streak = noise(vec2(vSA.y * 0.02, x * 1.6 + 20.0));
  core *= mix(1.0, smoothstep(0.16, 0.5, streak), 0.6 * smoothstep(2.0, 5.0, vState.x));
  core *= 0.78 + 0.22 * noise(vec2(vSA.y * 0.011, 3.0));
  float glow = exp(-pow(abs(x) / (hw * 1.5 + 4.0), 2.0)) * 0.24 * vState.y;
  vec3 col = mix(vec3(0.56, 0.57, 0.60), vec3(0.77, 0.10, 0.12), vState.y);
  float a = (core + glow * (1.0 - core)) * vState.z * uAlpha;
  outColor = vec4(col * a, a);
}`;

/** 大字：被墨一点点吃出来，再被墨吃回去 */
export const glyphVertex = /* glsl */ `${HEAD}
uniform vec2 uRes;
uniform vec4 uRect;
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = uRect.xy + vUv * uRect.zw;
  gl_Position = vec4(p.x / uRes.x * 2.0 - 1.0, 1.0 - p.y / uRes.y * 2.0, 0.0, 1.0);
}`;

export const glyphFragment = /* glsl */ `${HEAD}
${NOISE}
uniform sampler2D uMap;
uniform vec4 uRect;
uniform float uDpr;
uniform vec3 uColor;
uniform vec3 uWet;
uniform float uIn;
uniform float uOut;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 g = vUv * uRect.zw / uDpr;
  float n = fbm(g / 42.0 + 3.0) * 0.75 + noise(g / 5.0) * 0.25;
  float age = uIn * 1.35 - n;
  float shown = smoothstep(0.0, 0.07, age);
  float wet = shown * (1.0 - smoothstep(0.05, 0.35, age));
  float a = texture(uMap, vUv).a;
  float bleed = textureLod(uMap, vUv, 3.5).a * wet * 0.7;
  float gone = smoothstep(0.0, 0.1, uOut * 1.3 - n);
  float alpha = max(a * shown, bleed) * (1.0 - gone);
  outColor = vec4(mix(uColor, uWet, wet * 0.85) * alpha, alpha);
}`;

/** 氛围粒子：位置全由编号与时间算出，不占缓冲 */
export const airVertex = /* glsl */ `${HEAD}
uniform vec2 uRes;
uniform float uDpr;
uniform float uTime;
uniform vec4 uMove;   // 下落、飘摆、横风、粒径
uniform vec3 uShape;  // 拉长、翻滚、闪烁
uniform float uScroll;
out vec2 vQ;
out float vBlur;
out float vA;
float h(float n) { return fract(sin(n * 91.345 + 7.13) * 47453.5453); }
void main() {
  float id = float(gl_InstanceID);
  vec4 s = vec4(h(id), h(id + 0.31), h(id + 0.57), h(id + 0.83));
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float z = mix(0.16, 1.0, s.z);
  float speed = mix(0.7, 1.3, s.w) / z;
  float ph = uTime * mix(0.3, 1.0, s.w) + s.x * 40.0;
  // 近处的粒子随滚动走得更多，滚动时空间就有了纵深
  float y = fract(s.y + uTime * uMove.x * speed - uScroll * 0.10 / z);
  float x = fract(s.x + uTime * uMove.z / z + sin(ph) * uMove.y / z);
  vec2 c = (vec2(x, y) * 1.2 - 0.1) * uRes;
  float near = smoothstep(0.42, 0.16, z);
  vec2 size = vec2(uMove.w / z * (1.0 + near * 1.6)) * uDpr;
  size.y *= uShape.x;
  float spin = uShape.y > 0.0 ? ph * uShape.y : atan(-uMove.z, uMove.x) * step(1.5, uShape.x);
  vec2 p = q * size;
  if (uShape.y > 0.0) p.y *= 0.35 + 0.65 * abs(cos(ph * 1.7));
  p = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * p;
  vec2 w = c + p;
  gl_Position = vec4(w.x / uRes.x * 2.0 - 1.0, 1.0 - w.y / uRes.y * 2.0, 0.0, 1.0);
  vQ = q;
  vBlur = near;
  vA = mix(0.35, 1.0, 1.0 - s.z) * (1.0 - near * 0.55)
     * mix(1.0, 0.5 + 0.5 * sin(uTime * mix(0.6, 2.2, s.x) + s.y * 30.0), uShape.z);
}`;

export const airFragment = /* glsl */ `${HEAD}
uniform vec3 uColor;
uniform float uAlpha;
uniform float uAdd;
in vec2 vQ;
in float vBlur;
in float vA;
out vec4 outColor;
void main() {
  float r = length(vQ);
  float a = (1.0 - smoothstep(0.5 - vBlur * 0.45, 1.0, r)) * vA * uAlpha;
  outColor = vec4(uColor * a, a * (1.0 - uAdd));
}`;
