// 연출.js — 움직이는 그림(맵 추첨·룰렛·레이드)에 함께 쓰는 효과. 모두 그림판의 RGB 버퍼에 실제 픽셀 좌표로 바로 그린다.
const WHITE = [255, 255, 255];

const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = t => { const v = clamp01(t); return v * v * (3 - 2 * v); };   // 천천히 시작해 천천히 멈춘다
const easeOut = (t, p = 3) => 1 - (1 - clamp01(t)) ** p;                     // 빠르게 시작해 천천히 멈춘다
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);                // 두 색 사이

// 늘 같은 순서로 나오는 난수(같은 판은 언제 그려도 같은 그림)
function dice(seed) {
  let s = (seed % 2147483646) + 1;
  return () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
}

// 화면 전체를 한 색 쪽으로 섞는다
function wash(p, color, a) {
  if (a <= 0) return;
  for (let i = 0; i < p.buf.length; i += 3) for (let c = 0; c < 3; c++) p.buf[i + c] += (color[c] - p.buf[i + c]) * a;
}
// 화면 전체를 밀어 흔든다(드러난 가장자리는 끝 칸을 늘인다)
function shake(p, dx, dy) {
  dx = Math.round(dx); dy = Math.round(dy);
  if (!dx && !dy) return;
  const { w, h, buf } = p, from = Buffer.from(buf);
  for (let y = 0; y < h; y++) {
    const sy = Math.max(0, Math.min(h - 1, y - dy)) * w;
    for (let x = 0; x < w; x++) { const o = (sy + Math.max(0, Math.min(w - 1, x - dx))) * 3, i = (y * w + x) * 3; buf[i] = from[o]; buf[i + 1] = from[o + 1]; buf[i + 2] = from[o + 2]; }
  }
}
// 둥근 사각 틀(가운데 cx, cy)과 그 바깥으로 번지는 빛. line 틀 두께, reach 번지는 거리, power 번지는 빛의 세기
function frameLight(p, { cx, cy, w, h, r = 11 }, color, { line = 3, reach = 12, power = 0.45, alpha = 1 } = {}) {
  const hw = w / 2, hh = h / 2;
  for (let y = Math.max(0, Math.floor(cy - hh - reach)); y < Math.min(p.h, cy + hh + reach); y++) for (let x = Math.max(0, Math.floor(cx - hw - reach)); x < Math.min(p.w, cx + hw + reach); x++) {
    const qx = Math.abs(x + 0.5 - cx) - hw + r, qy = Math.abs(y + 0.5 - cy) - hh + r, d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    const a = (d >= reach || d <= -line - 1 ? 0 : d > 0 ? power * (1 - d / reach) ** 2 + (1 - clamp01(d)) * (1 - power) : clamp01(d + line + 1)) * alpha;
    if (a > 0) p.blend((y * p.w + x) * 3, color, a);
  }
}
// (cx, cy)에서 퍼지는 빛줄기. crisp 가 클수록 가장자리가 또렷하다. 칸마다의 각도와 거리는 늘 같아 한 번만 잰다
const polar = new Map();
function rays(p, cx, cy, color, power, turn, { beams = 12, reach = 320, core = 0.15, crisp = 0 } = {}) {
  if (power <= 0) return;
  const id = [p.w, p.h, cx, cy, beams, reach, core].join();
  if (!polar.has(id)) polar.set(id, Float32Array.from({ length: p.w * p.h * 2 }, (_, i) => { const n = i >> 1, dx = n % p.w - cx, dy = Math.floor(n / p.w) - cy; return i & 1 ? clamp01(1 + core - Math.hypot(dx, dy) / reach) : Math.atan2(dy, dx) * beams; }));
  const at = polar.get(id);
  for (let n = 0; n < p.w * p.h; n++) {
    const wave = 0.5 + 0.5 * Math.sin(at[n * 2] + turn), a = power * (crisp ? smooth((wave - 0.5) * crisp + 0.5) : wave * wave) * at[n * 2 + 1];
    if (a > 0.01) p.blend(n * 3, color, a);
  }
}

// 반짝이는 네 갈래 별(그림판 좌표)
function twinkle(p, x, y, r, color, alpha = 1, turn = 0) {
  if (r < 0.5 || alpha <= 0) return;
  const star = (R, inner) => Array.from({ length: 16 }, (_, i) => { const a = turn + (i >> 1) / 4 * Math.PI, d = (i >> 1) % 2 ? inner : R; return i % 2 ? y + Math.sin(a) * d : x + Math.cos(a) * d; });
  p.poly(star(r, r * 0.2), color, alpha);
  p.poly(star(r * 0.55, r * 0.16), '#ffffff', alpha);
}
// 꼬리가 가늘어지는 빛줄기: (x0, y0) 꼬리 → (x1, y1) 머리
function streak(p, x0, y0, x1, y1, w, color, alpha = 1) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  if (L < 0.5 || alpha <= 0) return;
  const ux = (x1 - x0) / L, uy = (y1 - y0) / L, k = w / 2;
  p.poly([x0, y0, x1 - ux * k - uy * k, y1 - uy * k + ux * k, x1 + ux * k, y1 + uy * k, x1 - ux * k + uy * k, y1 - uy * k - ux * k], color, alpha);
}

module.exports = { WHITE, clamp01, smooth, easeOut, mix, dice, wash, shake, frameLight, rays, twinkle, streak };
