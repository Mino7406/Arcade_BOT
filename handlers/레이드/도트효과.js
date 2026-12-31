// 도트효과.js — 레이드의 움직이는 그림에 쓰는 도트 효과 도구(타격연출.js · 기술연출.js · 턴연출.js 가 쓴다).
// 몬스터와 어울리게 모든 효과를 같은 격자(CELL)에 찍고, 색은 정해 둔 몇 단계만 쓴다. 단계 사이는 점을 섞어(디더링) 잇는다.
// 효과 하나는 "그 자리가 얼마나 뜨거운가"(0~1)를 돌려주는 함수이고, dots 가 그 값을 색 단계로 바꿔 찍는다.
// 좌표는 모두 설계 크기(900×640), 시간은 ms.
const { kit } = require('./그림');
const { clamp01, smooth, easeOut, dice } = require('../공통/연출');
const { W, H, S, STEP, rgb } = require('./연출도구');

const CELL = 4, Q = Math.round(CELL * S), GW = W / CELL, GH = H / CELL; // 한 칸 = 실제 3픽셀
const TAU = Math.PI * 2;
// 색 단계: 어두운 가장자리 → 가장 뜨거운 가운데
const RAMP = Object.fromEntries(Object.entries({
  sword: ['#27407e', '#4c80dc', '#9ccaff', '#e4f3ff', '#ffffff'],
  archer: ['#7c3a10', '#dd8128', '#ffbe48', '#fff0b0', '#ffffff'],
  tank: ['#1f3c92', '#3f7ae6', '#86bcff', '#ffe08a', '#ffffff'],
  healer: ['#a83a62', '#f47c9c', '#ffc2cc', '#fff2d8', '#ffffff'],
  fire: ['#571210', '#c03414', '#ff7a1c', '#ffcb3e', '#fff8cc'],
  water: ['#123c80', '#1f80d4', '#4cc6f6', '#b8f1ff', '#ffffff'],
  thunder: ['#6c4a0e', '#dca010', '#ffe338', '#fffbb4', '#ffffff'],
  ice: ['#2a5c90', '#5aaae0', '#a8e4ff', '#e6f9ff', '#ffffff'],
  heal: ['#12603a', '#2cb866', '#7cff9a', '#d8ffd2', '#ffffff'],
  gold: ['#7a4a10', '#cc8a1c', '#ffd04a', '#fff1b2', '#ffffff'],
  guard: ['#1c3f86', '#3f86e8', '#8cc6ff', '#dcf0ff', '#ffffff'],
  smoke: ['#1c1614', '#3a2e2a', '#5c4a42', '#7c665a', '#a48e80'],
  fog: ['#23232b', '#3d3d48', '#5d5d6b', '#83838f', '#aeaeb8'],
  dust: ['#3a2c20', '#6a523c', '#9a7c5a', '#c8aa80', '#efdcb4'],
  gas: ['#3e3414', '#7a6a2a', '#b0a04c', '#dcd088', '#f6f0c4'],
  poison: ['#34124c', '#7430a0', '#b060e0', '#e0b0ff', '#ffffff'],
  lime: ['#2c4a14', '#5c9026', '#a0d840', '#e0ff98', '#ffffff'],
  mint: ['#0e4a4c', '#1f9490', '#5ce8d4', '#c8fff2', '#ffffff'],
  ghost: ['#2a1c5c', '#5f45b8', '#a48cf4', '#dcd2ff', '#ffffff'],
  dragon: ['#26040c', '#6e0a1e', '#cc1630', '#ff5c54', '#ffd4c8', '#ffffff'],
  miasma: ['#16040c', '#320a1c', '#56102c', '#8a1c3c', '#c43a50'],
  aldragon: ['#3c0a3a', '#8c1a78', '#e0449c', '#ffa0d0', '#ffffff'],
  wound: ['#5c0a10', '#c8202c', '#ff6a58', '#ffd0c0', '#ffffff'],
  void: ['#2c040c', '#8e1024', '#ff2e4a', '#ff9eac', '#ffffff'],
  cyan: ['#06282e', '#0f7886', '#3ce8f6', '#c4faff', '#ffffff'],
  steel: ['#33415c', '#6c84a8', '#a8c0dc', '#e4f0ff', '#ffffff'],
  meteor: ['#2c0610', '#6e0c1c', '#c81a30', '#ff6a30', '#ffc860', '#fff6d4'],
}).map(([k, list]) => [k, list.map(rgb)]));

// ── 점 찍기 ───────────────────────────────────────────────────
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16 - 0.5);
function cell(p, gx, gy, c, a = 1) {
  if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) return;
  for (let y = gy * Q; y < gy * Q + Q; y++) for (let x = gx * Q, i = (y * p.w + x) * 3; x < gx * Q + Q; x++, i += 3) p.blend(i, c, a);
}
function dots(p, x0, y0, x1, y1, ramp, heat, alpha = 1) {
  const n = ramp.length, X0 = Math.max(0, Math.floor(x0 / CELL)), X1 = Math.min(GW - 1, Math.ceil(x1 / CELL)), Y1 = Math.min(GH - 1, Math.ceil(y1 / CELL));
  for (let gy = Math.max(0, Math.floor(y0 / CELL)); gy <= Y1; gy++) for (let gx = X0; gx <= X1; gx++) {
    const v = heat((gx + 0.5) * CELL, (gy + 0.5) * CELL);
    if (!(v > 0)) continue;
    const k = Math.floor(v * (n + 0.5) - 0.5 + BAYER[(gy & 3) * 4 + (gx & 3)]); // 0 에 가까우면 점이 드문드문해지다 사라진다
    if (k >= 0) cell(p, gx, gy, ramp[Math.min(n - 1, k)], alpha);
  }
}
// 부드럽게 이어지는 얼룩(0~1). 불길과 흩어지는 가장자리에 쓴다
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };
function noise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy), a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const cloud = (x, y, s) => noise(x, y, s) * 0.62 + noise(x * 2.1, y * 2.1, s + 9) * 0.38;

// ── 모양 ──────────────────────────────────────────────────────
// 칼이 지나간 초승달. 바깥 날은 또렷하고 안쪽과 꼬리로 갈수록 점으로 흩어진다. half: 1 앞쪽 반만, -1 뒤쪽 반만
function crescent(p, cx, cy, tail, head, ramp, { rx = 150, ry = rx, tilt = 0, thick = 0.4, fade = 0, seed = 1, half = 0 } = {}) {
  const c = Math.cos(tilt), s = Math.sin(tilt), dir = Math.sign(head - tail), len = Math.min(TAU, Math.abs(head - tail)), from = head - dir * len, R = Math.max(rx, ry) + CELL;
  if (len < 0.05 || fade >= 1) return;
  dots(p, cx - R, cy - R, cx + R, cy + R, ramp, (x, y) => {
    const dx = x - cx, dy = y - cy, a = (dx * c + dy * s) / rx, b = (dy * c - dx * s) / ry, r = Math.hypot(a, b);
    if (r > 1 || r < 1 - thick || (half && b * half < 0)) return 0;
    let u = ((Math.atan2(b, a) - from) * dir) % TAU;
    if (u < 0) u += TAU;
    if (u > len) return 0;
    u /= len;
    const w = thick * (0.12 + 0.88 * u ** 0.9) * Math.min(1, (1 - u) * 9) ** 0.5, q = (1 - r) / w;
    return q > 1 ? 0 : (1.08 - q * 0.8) * (0.4 + 0.6 * u) - fade * (0.45 + 1.1 * cloud(x / 24, y / 24, seed));
  });
}
// 양 끝이 뾰족한 빛줄기. w0, w1: 시작과 끝의 굵기, fade 만큼 꼬리부터 사라진다
function ray(p, x0, y0, x1, y1, ramp, { w0 = 2, w1 = 10, fade = 0, power = 1, seed = 1 } = {}) {
  const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, w = Math.max(w0, w1) + CELL;
  if (L < 1) return;
  dots(p, Math.min(x0, x1) - w, Math.min(y0, y1) - w, Math.max(x0, x1) + w, Math.max(y0, y1) + w, ramp, (x, y) => {
    const s = ((x - x0) * ux + (y - y0) * uy) / L;
    if (s < 0 || s > 1) return 0;
    const wide = (w0 + (w1 - w0) * s) * Math.min(1, (1 - s) * 7 + 0.15), d = Math.abs((y - y0) * ux - (x - x0) * uy);
    return d > wide ? 0 : power * (1.1 - 0.75 * d / wide) * (0.35 + 0.65 * s) - fade * (1.35 - 0.6 * s + 0.7 * (noise(x / 14, y / 14, seed) - 0.5));
  });
}
// 맞은 순간의 네 갈래 섬광
function flare(p, x, y, R, ramp, turn = 0, power = 1) {
  const c = Math.cos(turn), s = Math.sin(turn);
  dots(p, x - R, y - R, x + R, y + R, ramp, (X, Y) => {
    const dx = X - x, dy = Y - y, a = Math.abs(dx * c + dy * s) / R, b = Math.abs(dy * c - dx * s) / R, m = Math.abs(a + b) / 0.86, n = Math.abs(a - b) / 0.86;
    return power * 2.1 * Math.max(1 - (a ** 0.55 + b ** 0.55), 0.92 - (m ** 0.55 + n ** 0.55) * 1.25);
  });
}
// 퍼지는 고리. flat 은 눌린 정도, turn 은 눌린 방향, rough 만큼 들쭉날쭉하게 끊긴다, half: 1 앞쪽 반만, -1 뒤쪽 반만
function ring(p, x, y, R, ramp, { flat = 1, turn = 0, thick = 0.2, power = 1, half = 0, rough = 0 } = {}) {
  const c = Math.cos(turn), s = Math.sin(turn), B = R * Math.max(1, flat) + CELL, V = turn ? B : R * flat + CELL;
  dots(p, x - B, half > 0 ? y : y - V, x + B, half < 0 ? y - CELL : y + V, ramp, (X, Y) => {
    const dx = X - x, dy = Y - y, r = Math.hypot((dx * c + dy * s) / R, (dy * c - dx * s) / (R * flat));
    return r > 1 ? 0 : power * (1 - (1 - r) / thick) - (rough ? rough * noise(Math.atan2(dy, dx) * 9 + 30, r * 3, 5) : 0);
  });
}
// 튀는 조각. dir 과 spread(라디안)로 튀는 쪽을 정하고, drop 만큼 떨어진다(음수면 떠오른다)
function chips(p, x, y, age, ramp, { n = 12, far = 90, dir = 0, spread = TAU, drop = 60, life = 380, seed = 1, size = 2, flat = 0.8 } = {}) {
  if (age < 0 || age >= life) return;
  const rand = dice(seed * 97 + 5);
  for (let i = 0; i < n; i++) {
    const a = dir + (rand() - 0.5) * spread, d = far * (0.35 + 0.8 * rand()), last = life * (0.55 + 0.45 * rand()), big = rand() < 0.45 ? size : 1;
    for (const [lag, dim] of [[STEP * 0.6, 1], [0, 0]]) { // 조금 전 자리를 어둡게 남겨 튀는 방향이 보이게
      const t = age - lag, q = t / last;
      if (t < 0 || q >= 1) continue;
      const go = d * easeOut(q, 2.4), gx = Math.floor((x + Math.cos(a) * go) / CELL), gy = Math.floor((y + Math.sin(a) * go * flat + drop * q * q) / CELL);
      const c = ramp[Math.max(0, Math.min(ramp.length - 1, Math.round((1 - q) * (ramp.length - 0.6)) - dim * 2))], s = dim || q > 0.55 ? 1 : big;
      for (let v = 0; v < s; v++) for (let w = 0; w < s; w++) cell(p, gx + w, gy + v, c);
    }
  }
}
// 둥근 빛덩이. rough 만큼 가장자리가 일렁인다
function orb(p, x, y, R, ramp, { power = 1, rough = 0, t = 0, seed = 1 } = {}) {
  const B = R * (1 + rough);
  dots(p, x - B, y - B, x + B, y + B, ramp, (X, Y) => {
    const r = Math.hypot(X - x, Y - y) / R;
    return power * (1.15 - r ** 1.6) + rough * 1.6 * (cloud(X / 13, (Y + t * 0.16) / 13, seed) - 0.5);
  });
}
// 부풀며 터지는 불덩이. 가운데부터 식는다
function blast(p, x, y, age, R, ramp, { life = 340, seed = 1, flat = 0.85, rise = 0 } = {}) {
  if (age < 0 || age >= life) return;
  const q = age / life, now = R * (0.45 + 0.55 * easeOut(q * 2.2, 2.4)), B = now * 1.25;
  y -= rise * q;
  dots(p, x - B, y - B, x + B, y + B, ramp, (X, Y) => {
    const r = Math.hypot(X - x, (Y - y) / flat) / now;
    return r > 1.25 ? 0 : 1.5 * (1 - q) ** 0.7 - r ** 2 * 0.9 + 1.5 * (cloud(X / 19, (Y + age * 0.12) / 19, seed) - 0.55) - smooth((q - 0.3) / 0.7) * 1.1 * (1 - r * 0.7);
  });
}
// 바닥에서 솟는 불길. 밑동은 둥글다
function blaze(p, x, base, w, h, t, power, ramp, seed) {
  if (power <= 0 || h < CELL) return;
  dots(p, x - w, base - h * 1.1, x + w, base + w * 0.2, ramp, (X, Y) => {
    const v = (base + w * 0.2 * Math.sqrt(Math.max(0, 1 - ((X - x) / w) ** 2)) - Y) / h, side = Math.abs(X - x + 12 * v * Math.sin(Y / 24 + t / 70 + seed)) / (w * (1.05 - 0.7 * v));
    return side > 1 || v < 0 ? 0 : power * (1.25 - v * 0.95 - side ** 2 * 0.8) + 1.3 * (cloud(X / 17, (Y + t * 0.55) / 26, seed) - 0.55);
  });
}
// 왕관처럼 튀어 오르는 물. 가장자리의 물머리가 밝고 아래로 갈수록 비친다
function splash(p, x, base, w, h, ramp, q, seed) {
  if (h < CELL) return;
  dots(p, x - w * 1.3, base - h * 1.1, x + w * 1.3, base + 10, ramp, (X, Y) => {
    const up = (base - Y) / h, u = (X - x) / (w * (0.72 + 0.5 * Math.max(0, up))), lobe = Math.abs(Math.sin(u * 5.2 + seed)) ** 0.7;
    if (Math.abs(u) > 1 || up < -0.08) return 0;
    const v = up / ((0.42 + 0.3 * u * u + 0.42 * lobe) * (1 - 0.25 * Math.abs(u) ** 6));
    return v > 1 ? 0 : (0.26 + 0.8 * Math.max(0, v) ** 3 + 0.16 * lobe) * (1 - 0.75 * q ** 2) + 0.35 * (noise(X / 12, (Y - q * 80) / 16, seed) - 0.5);
  });
}
// 위아래로 뻗은 빛기둥
function pillar(p, x, y0, y1, w, ramp, power, seed = 1) {
  if (power <= 0 || w < CELL) return;
  dots(p, x - w, y0, x + w, y1, ramp, (X, Y) => { const d = Math.abs(X - x) / w; return d > 1 ? 0 : power * (1.15 - d ** 1.4) - 0.5 * noise(X / 9, Y / 46, seed); });
}
// 번개 한 줄기. pts: [[x, y], …]
function bolt(p, pts, ramp, width, power = 1) {
  const xs = pts.map(v => v[0]), ys = pts.map(v => v[1]), n = pts.length - 1, L = Math.hypot(xs[n] - xs[0], ys[n] - ys[0]) || 1, ux = (xs[n] - xs[0]) / L, uy = (ys[n] - ys[0]) / L;
  const way = pts.map(([x, y]) => [x * ux + y * uy, y * ux - x * uy]); // 번개가 가는 쪽을 기준으로 한 [나아간 거리, 옆으로 벗어난 거리]
  dots(p, Math.min(...xs) - width, Math.min(...ys) - width, Math.max(...xs) + width, Math.max(...ys) + width, ramp, (X, Y) => {
    const go = X * ux + Y * uy, off = Y * ux - X * uy;
    let best = 0;
    for (let i = 1; i <= n; i++) { // 마디마다 비스듬한 띠로 칠해 모서리가 각지게 꺾인다. 끝으로 갈수록 가늘다
      const [a0, a1] = way[i - 1], [b0, b1] = way[i], k = (go - a0) / (b0 - a0 || 1);
      if (k < -0.12 || k > 1.12) continue;
      const d = Math.abs(off - a1 - (b1 - a1) * k), w = width * (1.15 - 0.6 * (i - 1 + k) / n);
      if (d < w) best = Math.max(best, 1.15 - 0.8 * d / w);
    }
    return power * best;
  });
}
function jagged(x0, y0, x1, y1, seed, amp = 26, n = 7) {
  const rand = dice(seed * 31 + 7), L = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
  return Array.from({ length: n + 1 }, (_, i) => { const k = i / n, off = i && i < n ? (i % 2 ? 1 : -1) * (0.35 + 0.65 * rand()) * amp : 0; return [x0 + (x1 - x0) * k + nx * off, y0 + (y1 - y0) * k + ny * off]; });
}
// 얼음 결정 하나: 뿌리(x, y)에서 angle 쪽으로 자란 뾰족한 조각. 한쪽 면은 밝고 한쪽은 어둡다
function shard(p, x, y, angle, len, w, ramp, power = 1) {
  if (len < CELL || power <= 0) return;
  const c = Math.cos(angle), s = Math.sin(angle), R = len + w;
  dots(p, x - R, y - R, x + R, y + R, ramp, (X, Y) => {
    const dx = X - x, dy = Y - y, a = (dx * c + dy * s) / len, b = (dy * c - dx * s) / w;
    if (a < 0 || a > 1) return 0;
    const wide = a < 0.3 ? 0.55 + a * 1.5 : (1 - a) / 0.7;
    return Math.abs(b) > wide ? 0 : power * (Math.abs(b) > wide - 0.22 ? 0.95 : b < 0 ? 0.72 : 0.42);
  });
}
// 육각 무늬로 이어진 비치는 막. 한 점(from)에서 퍼지며 켜졌다가 바깥으로 흩어진다. round 면 둥글게 감싼다
function barrier(p, [x0, y0, x1, y1], [fx, fy], age, ramp, { life = 420, size = 26, power = 1, round = false } = {}) {
  if (age < 0 || age >= life) return;
  const far = Math.max(...[x0, x1].flatMap(x => [y0, y1].map(y => Math.hypot(x - fx, y - fy)))), head = 1.3 * easeOut((age + STEP) / 260, 1.6), tail = age < life * 0.45 ? -1 : 1.25 * smooth((age - life * 0.45) / (life * 0.55)), wide = size * Math.sqrt(3), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (let gy = Math.max(0, Math.ceil(y0 / CELL)); (gy + 1) * CELL <= Math.min(H, y1); gy++) for (let gx = Math.max(0, Math.ceil(x0 / CELL)); (gx + 1) * CELL <= Math.min(W, x1); gx++) {
    const X = (gx + 0.5) * CELL, Y = (gy + 0.5) * CELL, shell = round ? Math.hypot((X - cx) / (x1 - x0), (Y - cy) / (y1 - y0)) * 2 : 0;
    if (shell > 1) continue;
    let dx = 1e9, dy = 1e9, q = 0, r = 0;
    for (let row = Math.round((Y - fy) / (size * 1.5)) - 1, last = row + 2; row <= last; row++) { // 가장 가까운 육각형
      const off = fx + (row & 1 ? wide / 2 : 0), k = Math.round((X - off) / wide), u = X - off - k * wide, v = Y - fy - row * size * 1.5;
      if (u * u + v * v < dx * dx + dy * dy) { dx = u; dy = v; q = k; r = row; }
    }
    const d = Math.hypot(X - dx - fx, Y - dy - fy) / far + 0.1 * hash(q, r, 5); // 칸마다 한꺼번에 켜지고 꺼진다
    if (d > head || d < tail) continue;
    const line = Math.max(Math.abs(dx) / (wide / 2), Math.abs(dx) / wide + Math.abs(dy) / size) > 0.86, hot = clamp01(1 - (head - d) / 0.4) + 0.5 * clamp01(1 - (d - tail) / 0.2), rim = shell ? smooth((shell - 0.7) / 0.3) : 0;
    const a = power * (line ? 0.4 + 0.55 * hot + 0.3 * rim : 0.1 + 0.42 * hot + 0.4 * rim);
    cell(p, gx, gy, ramp[Math.min(ramp.length - 1, Math.floor(line ? 2 + 2.2 * hot + rim : 1.2 + 1.7 * hot + rim))], Math.min(0.95, a));
  }
}
// 작은 십자
function plus(p, x, y, arm, c, a = 1) {
  const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
  for (let k = -arm; k <= arm; k++) { cell(p, gx + k, gy, c, a); if (k) cell(p, gx, gy + k, c, a); }
}

// 비치는 연기. list: [{ x, y, r, w 짙은 정도 }]. 겹칠수록 짙고 옅어지면 뒤가 비친다. from 에서 zoom 배로 퍼지면 결도 같이 퍼진다
const SMOG = [0, 1, 2].map(() => new Float32Array(GW * GH));
function smog(p, list, ramp, { seed = 1, from = [0, 0], zoom = 1 } = {}) {
  const [sum, sx, sy] = SMOG, n = ramp.length;
  let X0 = GW, X1 = -1, Y0 = GH, Y1 = -1;
  for (const v of SMOG) v.fill(0);
  for (const { x, y, r, w } of list) {
    if (r < CELL || w <= 0.02) continue;
    const x0 = Math.max(0, Math.floor((x - r) / CELL)), x1 = Math.min(GW - 1, Math.floor((x + r) / CELL)), y0 = Math.max(0, Math.floor((y - r) / CELL)), y1 = Math.min(GH - 1, Math.floor((y + r) / CELL));
    X0 = Math.min(X0, x0); X1 = Math.max(X1, x1); Y0 = Math.min(Y0, y0); Y1 = Math.max(Y1, y1);
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      const dx = ((gx + 0.5) * CELL - x) / r, dy = ((gy + 0.5) * CELL - y) / r, h = 1 - dx * dx - dy * dy;
      if (h > 0) { const i = gy * GW + gx, v = w * h; sum[i] += v; sx[i] += dx * v; sy[i] += dy * v; }
    }
  }
  for (let gy = Y0; gy <= Y1; gy++) for (let gx = X0; gx <= X1; gx++) {
    const i = gy * GW + gx, d = sum[i];
    if (d <= 0) continue;
    const m = cloud(((gx + 0.5) * CELL - from[0]) / zoom / 26, ((gy + 0.5) * CELL - from[1]) / zoom / 22, seed), b = BAYER[(gy & 3) * 4 + (gx & 3)], thick = Math.min(1, d * (0.25 + 1.5 * m) - 0.16), a = Math.floor(thick * 6 + 0.5 + b * 0.9) / 6 * 0.94;
    if (a <= 0) continue;
    const tone = 0.46 - 0.5 * sy[i] / d - 0.2 * sx[i] / d + 1.1 * (m - 0.5);
    cell(p, gx, gy, ramp[Math.max(0, Math.min(n - 1, Math.floor(tone * n + b * 0.9)))], a);
  }
}
// 뭉게뭉게 피는 덩이. list: [{ x, y, r }]. gone 만큼 옅어지며 걷힌다
const puffs = (p, list, ramp, { alpha = 1, gone = 0, t = 0, seed = 1 } = {}) => smog(p, list.map(q => ({ ...q, r: q.r * (1.12 + 0.2 * gone), w: 1.5 * alpha * (1 - gone) ** 1.3 })), ramp, { seed, from: [0, -t * 0.05] });
// 매끈한 덩어리(점액 방울). 가장자리는 어둡고 왼쪽 위가 반짝인다
const TONE = [0.18, 0.364, 0.545, 0.727, 0.95]; // 색 단계 하나만 또렷하게 찍히는 값
function ball(p, x, y, R, ramp) {
  dots(p, x - R, y - R, x + R, y + R, ramp, (X, Y) => { const dx = (X - x) / R, dy = (Y - y) / R, r = Math.hypot(dx, dy); return r > 1 ? 0 : r > 0.78 ? TONE[1] : Math.hypot(dx + 0.32, dy + 0.36) < 0.26 ? TONE[4] : dx + dy < -0.35 ? TONE[3] : TONE[2]; });
}
// 철썩 들러붙은 얼룩. 아래로 방울이 흘러내린다
function splat(p, x, y, age, ramp, { R = 50, life = 520, seed = 1 } = {}) {
  if (age < 0 || age >= life) return;
  const rand = dice(seed * 19 + 1), k = easeOut((age + STEP) / 110, 2), gone = clamp01((age - life * 0.62) / (life * 0.38)), now = R * k, legs = [0, 1, 2].map(i => ({ X: x + (i - 1) * R * 0.52 + (rand() - 0.5) * 12, w: 5 + rand() * 4, L: (22 + rand() * 40) * easeOut((age - 60) / 420, 1.6) }));
  dots(p, x - R * 1.4, y - R * 1.2, x + R * 1.4, y + R * 0.6 + 74, ramp, (X, Y) => {
    if (gone && hash(Math.floor(X / CELL), Math.floor(Y / CELL), seed) < gone) return 0;
    const dx = X - x, dy = (Y - y) * 1.25, th = Math.atan2(dy, dx), r = Math.hypot(dx, dy) / (now * (0.76 + 0.36 * noise(Math.cos(th) * 1.4 + seed * 3.1 + 40, Math.sin(th) * 1.4 + 40, seed) + 0.06 * Math.sin(th * 7 + seed * 3))), shine = Math.hypot(dx + now * 0.36, (dy + now * 0.4) * 1.3);
    let v = r < 1 ? (r > 0.86 ? TONE[1] : shine < now * 0.15 ? TONE[4] : shine < now * 0.3 ? TONE[3] : TONE[2]) : 0;
    for (const g of legs) { const d = Math.abs(X - g.X) / g.w, e = Y - y - R * 0.3; if (d < 1 && e > 0 && e < g.L && r > 0.86) v = d > 0.6 ? TONE[1] : TONE[2]; if (Math.hypot(X - g.X, e - g.L) < g.w * 1.25 && r > 0.86 && g.L > 8) v = Math.hypot(X - g.X + 3, e - g.L + 3) < 3 ? TONE[4] : TONE[2]; }
    return v;
  });
}
// 퍼져 나가는 들쭉날쭉한 소리 물결
function wave(p, x, y, R, ramp, { teeth = 18, amp = 0.05, flat = 0.6, thick = 0.1, power = 1, turn = 0 } = {}) {
  const B = R * (1 + amp) + CELL;
  if (power <= 0) return;
  dots(p, x - B, y - B * flat, x + B, y + B * flat, ramp, (X, Y) => {
    const dx = X - x, dy = (Y - y) / flat, u = (Math.atan2(dy, dx) / TAU * teeth + turn + teeth) % 1, r = Math.hypot(dx, dy) / (R * (1 + amp * (Math.abs(u - 0.5) * 4 - 1)));
    return r > 1 ? 0 : power * (1 - (1 - r) / thick);
  });
}
// 빙글빙글 도는 소용돌이. 팔마다 두 가지 색 단계를 번갈아 쓴다
function swirl(p, x, y, R, spin, ramps, { arms = 4, flat = 1, tight = 2.6, power = 1, hole = 0.06, half = 0 } = {}) {
  if (R < CELL || power <= 0) return;
  ramps.forEach((ramp, k) => dots(p, x - R, half > 0 ? y : y - R * flat, x + R, half < 0 ? y - CELL : y + R * flat, ramp, (X, Y) => {
    const dx = (X - x) / R, dy = (Y - y) / R / flat, r = Math.hypot(dx, dy);
    if (r > 1 || r < hole) return 0;
    let u = (Math.atan2(dy, dx) / TAU * arms - r * tight + spin) % ramps.length;
    if (u < 0) u += ramps.length;
    const d = Math.abs(u - k - 0.5) * 2; // 자기 팔의 가운데에서 0
    return d > 0.86 ? 0 : power * (1.1 - d * 0.75) * Math.min(1, (1 - r) * 3.2) * (0.55 + 0.45 * r);
  }));
}

// 다른 장면(실제 크기 RGB)이 도트 단위로 번진다. field 가 k 보다 작은 칸부터 바뀌고, 막 바뀌는 칸은 색 단계로 달아오른다
function seep(p, to, field, k, ramp) {
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const v = k - field((gx + 0.5) * CELL, (gy + 0.5) * CELL) + BAYER[(gy & 3) * 4 + (gx & 3)] * 0.09;
    if (v < 0) continue;
    if (v < 0.09) { cell(p, gx, gy, ramp[Math.min(ramp.length - 1, 1 + Math.floor((0.09 - v) / 0.09 * (ramp.length - 1)))]); continue; }
    for (let y = gy * Q; y < gy * Q + Q; y++) { const i = (y * p.w + gx * Q) * 3; to.copy(p.buf, i, i, i + Q * 3); }
  }
}

// 오려 낸 몸이 위에서부터 빛나는 조각이 되어 떠오르며 사라진다. k: 0~1
function dissolve(p, layer, k, ramp) {
  if (layer.x1 < 0) return;
  const X0 = Math.floor(layer.x0 / Q), X1 = Math.floor(layer.x1 / Q), Y0 = Math.floor(layer.y0 / Q), Y1 = Math.floor(layer.y1 / Q);
  for (let gy = Y0; gy <= Y1; gy++) for (let gx = X0; gx <= X1; gx++) {
    const h = hash(gx, gy, 3), u = (k - 0.42 * (gy - Y0) / (Y1 - Y0 + 1) - 0.16 * h) / 0.42;
    if (u >= 1) continue;
    if (u <= 0) { // 아직 그대로인 부분
      for (let y = gy * Q; y < gy * Q + Q; y++) for (let x = gx * Q; x < gx * Q + Q; x++) { const n = y * p.w + x; if (layer.mask[n]) for (let c = 0; c < 3; c++) p.buf[n * 3 + c] = layer.rgb[n * 3 + c]; }
      continue;
    }
    const n = (gy * Q + 1) * p.w + gx * Q + 1;
    if (!layer.mask[n] || hash(gx, gy, 8) < u * 0.75) continue;
    const c = ramp[Math.max(1, ramp.length - 1 - Math.floor(u * ramp.length))], from = [0, 1, 2].map(i => layer.rgb[n * 3 + i]), w = Math.min(1, u * 2.4);
    cell(p, gx + Math.round((hash(gx, gy, 5) - 0.5) * 16 * u + Math.sin(u * 7 + h * 6) * 2 * u), gy - Math.round((14 + 26 * h) * u ** 1.4), from.map((v, i) => v + (c[i] - v) * w));
  }
}

// ── 도트 그림(무기) ── 돌려도 같은 격자에 찍힌다. px: 원본 한 칸의 크기, hide: 빼고 그릴 색 기호
const BOTTLE = {
  rows: ['.....dddd.....', '.....dccd.....', '....dddddd....', '.....dwwd.....', '.....dw.d.....', '....dw..gd....', '...dwggggnd...', '..dwggggggnd..', '..dwgglgggnd..', '..dgglggggnd..', '..dggggggnnd..', '...dgggnnnd...', '....dddddd....'],
  palette: { d: '#15151b', c: '#b07a44', w: '#eafff0', g: '#3fd07a', l: '#d8ffd2', n: '#1f8a4c' },
};
const sprites = new Map();
function spriteOf(role, hide = '') { // role: 직업 이름 · 'bottle' · 도트 그림 자체({ rows, palette })
  const key = typeof role === 'string' ? role + hide : role;
  if (!sprites.has(key)) {
    const sp = typeof role === 'object' ? role : role === 'bottle' ? BOTTLE : kit.roleSprite(role);
    sprites.set(key, sp.rows.map(row => [...row].map(ch => (ch === '.' || hide.includes(ch) || !sp.palette[ch] ? null : rgb(sp.palette[ch])))));
  }
  return sprites.get(key);
}
function weapon(p, role, cx, cy, { turn = 0, px = 6, sx = 1, sy = 1, flash = 0, tint = [255, 255, 255], alpha = 1, melt = 0, hide = '', seed = 3, mono = null } = {}) {
  if (alpha <= 0 || melt >= 1) return;
  const rows = spriteOf(role, hide), h = rows.length, w = rows[0].length, c = Math.cos(turn), s = Math.sin(turn), R = Math.hypot(w * sx, h * sy) * px / 2 + CELL;
  for (let gy = Math.floor((cy - R) / CELL); gy * CELL < cy + R; gy++) for (let gx = Math.floor((cx - R) / CELL); gx * CELL < cx + R; gx++) {
    const dx = (gx + 0.5) * CELL - cx, dy = (gy + 0.5) * CELL - cy, u = Math.floor((dx * c + dy * s) / (px * sx) + w / 2), v = Math.floor((dy * c - dx * s) / (px * sy) + h / 2), color = rows[v]?.[u];
    if (!color || (melt && hash(gx, gy, seed) < melt)) continue;
    const c0 = mono ? mono[Math.min(mono.length - 1, Math.floor((color[0] * 0.3 + color[1] * 0.59 + color[2] * 0.11) / 256 * mono.length))] : color; // mono: 그 색 단계로만 칠한다(빛으로 된 물건)
    cell(p, gx, gy, flash ? c0.map((k, i) => k + (tint[i] - k) * flash) : c0, alpha);
  }
}
// 카드에서 튀어나와 자리를 잡으러 가는 빛
function wisp(p, x0, y0, x1, y1, k, ramp, bend = 0) {
  const at = q => [x0 + (x1 - x0) * q + bend * Math.sin(q * Math.PI), y0 + (y1 - y0) * q], [hx, hy] = at(k);
  for (let i = 5; i > 0; i--) { const a = Math.max(0, k - i * 0.08), b = Math.max(0, k - (i - 1) * 0.08); if (b > a) ray(p, ...at(a), ...at(b + 0.012), ramp, { w0: 9 - i * 1.4, w1: 10.4 - i * 1.4, power: 1.05 - i * 0.15 }); }
  orb(p, hx, hy, 14, ramp, { power: 1.15 });
}
// 바깥의 조각이 한 점으로 빨려 든다
function inhale(p, x, y, q, R, ramp, seed) {
  const rand = dice(seed * 13 + 3);
  for (let i = 0; i < 16; i++) {
    const a = rand() * TAU, wait = rand() * 0.6, u = (q - wait) / 0.4;
    if (u <= 0 || u >= 1) { rand(); continue; }
    const d = R * (0.6 + 0.5 * rand()) * (1 - u ** 1.6), d2 = d + 14 * (1 - u) + 5;
    ray(p, x + Math.cos(a) * d2, y + Math.sin(a) * d2, x + Math.cos(a) * d, y + Math.sin(a) * d, ramp, { w0: 2, w1: 4, power: 0.5 + 0.6 * u });
  }
}
// 맞은 자리: 섬광 → 조각
function impact(p, c, ramp, { R = 74, n = 14, dir = 0, spread = TAU, drop = 70, turn = 0.4, spark = true } = {}) {
  const { x, y, age, seed, miss } = c;
  if (miss || age < 0) return;
  if (spark && age < STEP * 4) flare(p, x, y, R * [0.8, 1.15, 0.95, 0.6][Math.floor(age / STEP)], ramp, turn + (seed % 3) * 0.2, [1.2, 1, 0.7, 0.45][Math.floor(age / STEP)]);
  chips(p, x, y, age, ramp, { n, far: R * 1.7, dir, spread, drop, seed: seed + 3 });
}

module.exports = {
  CELL, TAU, RAMP, cell, dots, hash, noise, cloud, crescent, ray, flare, ring, chips, orb, blast, blaze, splash, pillar, bolt, jagged, shard, plus,
  puffs, smog, ball, splat, wave, swirl, seep, dissolve, barrier, weapon, wisp, inhale, impact,
};
