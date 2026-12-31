// 타격연출.js — 레이드에서 파티원이 때리고 막고 회복하는 효과를 도트로 그린다(턴연출.js 가 쓴다).
// 몬스터와 어울리게 모든 효과를 같은 격자(CELL)에 찍고, 색은 정해 둔 몇 단계만 쓴다. 단계 사이는 점을 섞어(디더링) 잇는다.
// 효과 하나는 "그 자리가 얼마나 뜨거운가"(0~1)를 돌려주는 함수이고, dots 가 그 값을 색 단계로 바꿔 찍는다.
// 좌표는 모두 설계 크기(900×640), 시간은 ms. age 는 맞은 순간부터, u 는 그 사람의 차례가 시작된 때부터 잰다.
const { kit } = require('./그림');
const { clamp01, smooth, easeOut, dice } = require('../공통/연출');
const { W, H, S, CARD, STEP, MX, MY, BOX, cardX, cardMid, rgb, cardLight } = require('./연출도구');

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
  smoke: ['#1c1614', '#3a2e2a', '#5c4a42', '#7c665a'],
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
// 퍼지는 고리. flat 은 눌린 정도, turn 은 눌린 방향, half: 1 앞쪽 반만, -1 뒤쪽 반만
function ring(p, x, y, R, ramp, { flat = 1, turn = 0, thick = 0.2, power = 1, half = 0 } = {}) {
  const c = Math.cos(turn), s = Math.sin(turn), B = R * Math.max(1, flat) + CELL, V = turn ? B : R * flat + CELL;
  dots(p, x - B, half > 0 ? y : y - V, x + B, half < 0 ? y - CELL : y + V, ramp, (X, Y) => {
    const dx = X - x, dy = Y - y, r = Math.hypot((dx * c + dy * s) / R, (dy * c - dx * s) / (R * flat));
    return r > 1 ? 0 : power * (1 - (1 - r) / thick);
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
// 바닥에서 솟는 불길
function blaze(p, x, base, w, h, t, power, ramp, seed) {
  if (power <= 0 || h < CELL) return;
  dots(p, x - w, base - h * 1.1, x + w, base, ramp, (X, Y) => {
    const v = (base - Y) / h, side = Math.abs(X - x + 12 * v * Math.sin(Y / 24 + t / 70 + seed)) / (w * (1.05 - 0.7 * v));
    return side > 1 ? 0 : power * (1.25 - v * 0.95 - side ** 2 * 0.8) + 1.3 * (cloud(X / 17, (Y + t * 0.55) / 26, seed) - 0.55);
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
  const xs = pts.map(v => v[0]), ys = pts.map(v => v[1]), n = pts.length - 1, side = Math.abs(xs[n] - xs[0]) > Math.abs(ys[n] - ys[0]) ? 1 : 0; // side: 옆으로 가는 번개
  dots(p, Math.min(...xs) - width, Math.min(...ys) - width, Math.max(...xs) + width, Math.max(...ys) + width, ramp, (X, Y) => {
    let best = 0;
    for (let i = 1; i <= n; i++) { // 마디마다 비스듬한 띠로 칠해 모서리가 각지게 꺾인다. 끝으로 갈수록 가늘다
      const a = pts[i - 1], b = pts[i], go = [Y, X][side], k = (go - a[1 - side]) / (b[1 - side] - a[1 - side] || 1);
      if (k < -0.12 || k > 1.12) continue;
      const d = Math.abs([X, Y][side] - a[side] - (b[side] - a[side]) * k), w = width * (1.15 - 0.6 * (i - 1 + k) / n);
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
// 작은 십자
function plus(p, x, y, arm, c, a = 1) {
  const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
  for (let k = -arm; k <= arm; k++) { cell(p, gx + k, gy, c, a); if (k) cell(p, gx, gy + k, c, a); }
}

// ── 도트 그림(무기) ── 돌려도 같은 격자에 찍힌다. px: 원본 한 칸의 크기, hide: 빼고 그릴 색 기호
const BOTTLE = {
  rows: ['.....dddd.....', '.....dccd.....', '....dddddd....', '.....dwwd.....', '.....dw.d.....', '....dw..gd....', '...dwggggnd...', '..dwggggggnd..', '..dwgglgggnd..', '..dgglggggnd..', '..dggggggnnd..', '...dgggnnnd...', '....dddddd....'],
  palette: { d: '#15151b', c: '#b07a44', w: '#eafff0', g: '#3fd07a', l: '#d8ffd2', n: '#1f8a4c' },
};
const sprites = new Map();
function spriteOf(role, hide = '') {
  const key = role + hide;
  if (!sprites.has(key)) {
    const sp = role === 'bottle' ? BOTTLE : kit.roleSprite(role);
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

// ── 직업마다의 공격 ───────────────────────────────────────────
// c: { x, y 맞는 자리 · x0, y0 카드의 아이콘 · dir 때리는 쪽(왼쪽 -1, 오른쪽 1) · u · lead 맞기까지의 시간 · age · seed · miss 빗나감 }
// front 는 몬스터 앞에, back 은 몬스터 뒤에 그린다
const ART = {
  // 큰 칼을 뒤로 젖혔다가 반 바퀴 휘두른다
  sword: {
    front(p, c) {
      const ramp = RAMP.sword, px = c.x + c.dir * 84, py = c.y + 50, flip = a => (c.dir < 0 ? a : Math.PI - a), a0 = -2.35, a1 = 0.5;
      const hold = (angle, opt) => weapon(p, 'sword', px + Math.cos(angle) * 62, py + Math.sin(angle) * 62, { turn: angle + Math.PI / 4, px: 7, ...opt });
      if (c.u < 80) return wisp(p, c.x0, c.y0, px, py - 20, clamp01((c.u + STEP) / 100), ramp, c.dir * 20);
      if (c.age < 0) { const k = clamp01((c.u - 80) / (c.lead - 80)); return hold(flip(a0 - 0.35 * easeOut(k, 2)), { flash: k < 0.3 ? 0.9 : 0 }); }
      const go = easeOut((c.age + STEP) / 120, 2), head = a0 + (a1 - a0) * go, tail = a0 + (a1 - a0) * 0.92 * smooth((c.age - 40) / 240);
      if (c.age < 300) crescent(p, px, py, flip(tail), flip(head), ramp, { rx: 158, ry: 140, thick: 0.42, fade: clamp01((c.age - 90) / 210), seed: c.seed });
      hold(flip(head), { melt: clamp01((c.age - 120) / 160) });
      impact(p, c, ramp, { dir: flip(0.2), spread: 2.4, turn: 0.7 });
    },
  },
  // 몬스터 둘레를 두 바퀴 돌며 베고, 마지막에 크게 가른다
  'sword+': {
    draw(p, c, half) {
      if (c.u < 60 || c.age >= 200) return;
      const ramp = RAMP.sword, cy = MY + 14, rx = 216, ry = 84, gone = TAU * 2 * clamp01((c.u - 60) / (c.lead - 60)) ** 1.25;
      const at = (c.dir < 0 ? 2.5 : 0.64) + c.dir * gone, tail = at - c.dir * Math.min(gone, 4.2), near = Math.sin(at) >= 0 ? 1 : -1; // 앞쪽(아래)부터 돌기 시작한다
      crescent(p, MX, cy, tail, at, ramp, { rx, ry, thick: 0.34, half, fade: c.age < 0 ? 0 : clamp01((c.age + STEP) / 200), seed: c.seed });
      if (near === half && c.age < 0) { const X = Math.cos(at) * rx * 0.8, Y = Math.sin(at) * ry * 0.8, turn = Math.atan2(Y, X); weapon(p, 'sword', MX + X, cy + Y, { turn: turn + Math.PI / 4, px: 6.5, flash: 0.25 }); }
    },
    back(p, c) { this.draw(p, c, -1); },
    front(p, c) {
      const ramp = RAMP.sword;
      if (c.u < 60) return wisp(p, c.x0, c.y0, MX + c.dir * 170, MY + 60, clamp01((c.u + STEP) / 90), ramp, c.dir * 20);
      this.draw(p, c, 1);
      if (c.age < 0 || c.miss) return;
      for (const [wait, turn] of [[0, -0.5], [60, 0.55]]) { // 크게 가르는 두 줄
        const a = c.age - wait, L = 250 * easeOut((a + STEP) / 90, 2);
        if (a >= 0 && a < 260) for (const side of [-1, 1]) ray(p, MX - side * Math.cos(turn) * L * 0.12, MY - side * Math.sin(turn) * L * 0.12, MX + side * Math.cos(turn) * L, MY + side * Math.sin(turn) * L, ramp, { w0: 17, w1: 3, power: 1.5, fade: clamp01((a - 60) / 170), seed: c.seed });
      }
      impact(p, c, ramp, { R: 124, n: 28, drop: 90, turn: 0 });
    },
  },
  // 활을 당겼다 놓는다
  archer: {
    aim(c, y = 316) { const bx = c.x0 + (MX - c.x0) * 0.12, a = Math.atan2(c.y - y, c.x - bx); return { bx, by: y, a, ux: Math.cos(a), uy: Math.sin(a) }; },
    front(p, c) {
      const ramp = RAMP.archer, { bx, by, a, ux, uy } = ART.archer.aim(c), loose = c.lead - STEP;
      if (c.u < loose) {
        const k = easeOut(c.u / loose, 2);
        weapon(p, 'archer', bx - ux * 14 * k, by - uy * 14 * k, { turn: a, px: 6, sx: 1 + 0.12 * k, sy: 1 - 0.1 * k, flash: c.u < STEP ? 0.9 : 0 });
        orb(p, bx + ux * (44 - 14 * k), by + uy * (44 - 14 * k), 4 + 10 * k, ramp, { power: 0.9 });
        return;
      }
      const since = c.age + STEP, tip = since < STEP ? 0.62 : 1.0, L = Math.hypot(c.x - bx, c.y - by);
      weapon(p, 'archer', bx + ux * 8 * (1 - since / 200), by + uy * 8 * (1 - since / 200), { turn: a, px: 6, sx: 0.92, sy: 1.06, hide: 'agf', melt: clamp01((since - 120) / 160) });
      if (since < 240) ray(p, bx + ux * 30, by + uy * 30, bx + ux * L * tip, by + uy * L * tip, ramp, { w0: 3, w1: 12, power: 1.35, fade: clamp01((since - 60) / 180), seed: c.seed });
      if (c.age < 0) return;
      impact(p, c, ramp, { R: 62, n: 16, dir: a, spread: 1.1, drop: 50, turn: a });
    },
  },
  // 빛을 모아 굵은 화살로 꿰뚫는다
  'archer+': {
    front(p, c) {
      const ramp = RAMP.archer, { bx, by, a, ux, uy } = ART.archer.aim(c, 320), loose = c.lead - STEP;
      if (c.u < loose) {
        const k = c.u / loose, tx = bx + ux * 46, ty = by + uy * 46, tremble = k > 0.5 ? (Math.floor(c.u / STEP) % 2 ? 2 : -2) : 0;
        inhale(p, tx, ty, k * 1.15, 150, ramp, c.seed);
        weapon(p, 'archer', bx - ux * 20 * easeOut(k, 2) + tremble, by - uy * 20 * easeOut(k, 2), { turn: a, px: 7.5, sx: 1 + 0.16 * k, sy: 1 - 0.12 * k, flash: c.u < STEP ? 0.9 : 0.35 * k * (0.5 + 0.5 * Math.sin(c.u / 22)) });
        orb(p, tx - ux * 16 * k, ty - uy * 16 * k, 6 + 26 * k ** 1.5, ramp, { power: 1.15, rough: 0.25, t: c.u * 2, seed: c.seed });
        ring(p, tx, ty, 62 * (1 - (k * 2.5) % 1) + 14, ramp, { thick: 0.22, power: 0.65 });
        return;
      }
      const since = c.age + STEP, L = Math.hypot(c.x - bx, c.y - by), reach = since < STEP ? 0.7 : 1 + 0.55 * clamp01(since / 120), ex = bx + ux * L * reach, ey = Math.max(BOX.y0 - 60, by + uy * L * reach);
      weapon(p, 'archer', bx - ux * 10, by - uy * 10, { turn: a, px: 7.5, sx: 0.9, sy: 1.08, hide: 'agf', melt: clamp01((since - 160) / 200) });
      if (since < 400) ray(p, bx + ux * 26, by + uy * 26, ex, ey, ramp, { w0: 9, w1: 30, power: 1.5, fade: clamp01((since - 100) / 280), seed: c.seed });
      if (c.age < 0) return;
      for (const side of [-1, 1]) chips(p, bx + ux * L * 0.5, by + uy * L * 0.5, c.age, ramp, { n: 8, far: 70, dir: a + side * Math.PI / 2, spread: 0.9, drop: 20, life: 260, seed: c.seed + side }); // 화살이 지나간 자리에서 갈라지는 바람
      impact(p, c, ramp, { R: 128, n: 32, dir: a, spread: 1.7, drop: 60, turn: a });
    },
  },
  // 방패로 들이받는다
  tank: {
    front(p, c) {
      const ramp = RAMP.tank, y1 = c.y + 26, k = clamp01((c.u + STEP) / c.lead) ** 2, at = q => [c.x0 + (c.x - c.x0) * q, CARD.y + 40 + (y1 - CARD.y - 40) * q];
      if (c.age < 0) {
        const [x, y] = at(k), a = Math.atan2(y1 - CARD.y - 40, c.x - c.x0);
        for (const off of [-34, 0, 34]) ray(p, x - Math.cos(a) * (60 + 90 * k) - Math.sin(a) * off, y - Math.sin(a) * (60 + 90 * k) + Math.cos(a) * off, x - Math.sin(a) * off * 0.9, y + Math.cos(a) * off * 0.9, ramp, { w0: 2, w1: 6, power: 0.7 * k + 0.2 });
        weapon(p, 'tank', x, y, { px: 4 + 4.4 * k, sx: 0.92, sy: 1.1, flash: c.u < STEP ? 0.9 : 0 });
        return;
      }
      const back = easeOut((c.age - 80) / 200, 2);
      weapon(p, 'tank', c.x, y1 + 46 * back, { px: 8.4, sx: c.age < STEP * 2 ? 1.16 : 1, sy: c.age < STEP * 2 ? 0.82 : 1, flash: c.age < STEP ? 0.85 : c.age < STEP * 2 ? 0.3 : 0, melt: clamp01((c.age - 100) / 180) });
      impact(p, { ...c, y: c.y - 6 }, ramp, { R: 88, n: 18, drop: 80, turn: 0 });
    },
  },
  // 하늘에서 빛기둥이 내린다
  healer: {
    front(p, c) {
      const ramp = RAMP.healer, top = BOX.y0 + 6;
      if (c.age < 0) {
        const k = clamp01((c.u + STEP) / c.lead);
        wisp(p, c.x0, c.y0, c.x, top + 8, smooth(k), ramp, c.dir * 46);
        if (k > 0.4) ring(p, c.x, top + 12, 64 * (k - 0.4) / 0.6, ramp, { flat: 0.24, thick: 0.4, power: 1.1 }); // 빛이 내려올 고리가 하늘에 열린다
        return;
      }
      const q = c.age / 320;
      if (q < 0.7) ring(p, c.x, top + 12, 64 + 30 * q, ramp, { flat: 0.24, thick: 0.3, power: 1 - q });
      if (q < 1) { pillar(p, c.x, BOX.y0 + 2, c.y + 56, 46 * (1 - q) ** 0.8 + 3, ramp, 1.3 * (1 - q * 0.7), c.seed + Math.floor(c.age / 80)); }
      const rand = dice(c.seed * 7);
      for (let i = 0; i < 6; i++) { const a = c.age - rand() * 120, k = a / 340, x = c.x + (rand() - 0.5) * 130, y = c.y + 40 - rand() * 50; if (k > 0 && k < 1) plus(p, x, y - 90 * easeOut(k, 1.6), k < 0.5 ? 2 : 1, ramp[k < 0.4 ? 4 : k < 0.75 ? 3 : 2]); }
      impact(p, c, ramp, { R: 82, n: 10, drop: -30, turn: 0 });
    },
  },
  // 꼬리를 끄는 불덩이 → 폭발
  fire: {
    front(p, c) {
      const ramp = RAMP.fire, at = q => [c.x0 + (c.x - c.x0) * q, c.y0 + (c.y - c.y0) * q - Math.sin(q * Math.PI) * 34];
      if (c.age < 0) {
        const k = clamp01((c.u + STEP) / c.lead) ** 1.4;
        for (let i = 5; i > 0; i--) { const q = k - i * 0.075; if (q > 0) orb(p, ...at(q), 25 - i * 3.2, ramp, { power: 0.72 - i * 0.08, rough: 0.5, t: c.u + i * 60, seed: c.seed + i }); }
        orb(p, ...at(k), 26, ramp, { power: 1.1, rough: 0.35, t: c.u * 2, seed: c.seed });
        return;
      }
      if (c.miss) return;
      blast(p, c.x, c.y - 26, c.age - 120, 54, RAMP.smoke, { life: 320, seed: c.seed + 4, rise: 46 });
      blast(p, c.x, c.y, c.age, 92, ramp, { seed: c.seed, rise: 16 });
      impact(p, c, ramp, { R: 70, n: 20, drop: -70, spark: false });
    },
  },
  // 발밑에서 불기둥 세 개가 차례로 솟는다
  'fire+': {
    front(p, c) {
      const ramp = RAMP.fire, base = BOX.y1 - 14, t = c.u;
      if (t < 120) wisp(p, c.x0, c.y0, MX, base - 10, clamp01((t + STEP) / 120), ramp, c.dir * 30);
      const glow = clamp01((t - 80) / 160) * (1 - smooth((c.age - 200) / 200));
      if (glow > 0) ring(p, MX, base - 8, 60 + 120 * clamp01((t - 80) / 200), ramp, { flat: 0.17, thick: 0.6, power: 0.8 * glow });
      if (c.miss && c.age >= 0) return;
      for (const [wait, dx, w, h] of [[-160, -112, 44, 150], [-80, 112, 44, 150], [0, 0, 78, 232]]) {
        const a = c.age - wait;
        if (a >= 0 && a < 440) blaze(p, MX + dx, base, w, h * easeOut((a + STEP) / 120, 2), c.age + 600, 1.15 - smooth((a - 160) / 280) * 1.4, ramp, c.seed + dx);
      }
      if (c.age >= 0) { blast(p, MX, MY + 10, c.age, 120, ramp, { life: 380, seed: c.seed, rise: 30 }); impact(p, c, ramp, { R: 110, n: 30, drop: -110, spark: false }); }
    },
  },
  // 물줄기가 날아가 왕관처럼 튄다
  water: {
    front(p, c) {
      const ramp = RAMP.water, at = q => [c.x0 + (c.x - c.x0) * q, c.y0 + (c.y - c.y0) * q - Math.sin(q * Math.PI) * 40];
      if (c.age < 0) {
        const k = clamp01((c.u + STEP) / c.lead) ** 1.3;
        for (let i = 9; i >= 0; i--) { const q = k - i * 0.05; if (q <= 0) continue; const [x, y] = at(q), w = Math.sin(q * 17 + c.seed) * 9 * Math.min(1, i / 3); orb(p, x + w, y + w * 0.4, 20 - i * 1.5, ramp, { power: 1.05 - i * 0.07 }); }
        return;
      }
      if (c.miss) return;
      const q = c.age / 380;
      if (q < 1) splash(p, c.x, c.y + 52, 66 + 44 * easeOut(q, 2), 128 * Math.sin(Math.PI * clamp01(0.12 + q * 0.95)), ramp, q, c.seed);
      impact(p, c, ramp, { R: 74, n: 24, dir: -Math.PI / 2, spread: 2.8, drop: 170, turn: 0.6 });
    },
  },
  // 벼락
  thunder: {
    strike(p, x, y, a, seed, wide, top = BOX.y0 - 6) {
      if (a < 0 || a >= 240) return;
      const ramp = RAMP.thunder, f = Math.floor(a / 80), power = [1.3, 1, 0.6][f], pts = jagged(x + (dice(seed)() - 0.5) * 90, top, x, y, seed + f * 3, 26);
      bolt(p, pts, ramp, wide * [1, 0.8, 0.55][f], power);
      for (const [i, side] of [[2, -1], [4, 1]]) bolt(p, jagged(pts[i][0], pts[i][1], pts[i][0] + side * 66, pts[i][1] + 52, seed + i + f, 12, 4), ramp, wide * 0.45, power * 0.85);
    },
    front(p, c) {
      const ramp = RAMP.thunder;
      if (c.age < 0) { // 손끝에서 튀는 전기
        const k = clamp01((c.u + STEP) / c.lead), f = Math.floor(c.u / STEP);
        orb(p, c.x0, c.y0 - 40 * k, 10 + 12 * k, ramp, { power: 1, rough: 0.4, t: c.u * 3, seed: c.seed });
        for (let i = 0; i < 3; i++) { const a = f * 1.9 + i * 2.1, r = 40 + 14 * k; bolt(p, jagged(c.x0, c.y0 - 40 * k, c.x0 + Math.cos(a) * r, c.y0 - 40 * k + Math.sin(a) * r, f * 5 + i, 9, 4), ramp, 5, 0.9); }
        return;
      }
      if (c.miss) return;
      this.strike(p, c.x, c.y + 44, c.age, c.seed, 15);
      impact(p, c, ramp, { R: 78, n: 18, drop: 80, turn: 0.3 });
    },
  },
  // 벼락이 좌우를 거쳐 가운데로 이어진다
  'thunder+': {
    front(p, c) {
      const ramp = RAMP.thunder, spots = [[-160, -128, 40], [-80, 128, 30], [0, 0, 46]];
      if (c.u < c.lead - 160) return ART.thunder.front(p, { ...c, age: -1, lead: c.lead - 160 });
      if (c.miss && c.age >= 0) return;
      spots.forEach(([wait, dx, dy], i) => {
        const a = c.age - wait;
        ART.thunder.strike(p, MX + dx, MY + dy, a, c.seed + i * 5, i === 2 ? 24 : 13);
        if (i && a >= 0 && a < 200) bolt(p, jagged(MX + spots[i - 1][1], MY + spots[i - 1][2] - 30, MX + dx, MY + dy - 30, c.seed + i * 7 + Math.floor(a / 80), 22, 7), ramp, 10 * (1 - a / 260), 1.1);
        if (i < 2) chips(p, MX + dx, MY + dy, a, ramp, { n: 10, far: 90, seed: c.seed + i });
      });
      impact(p, c, ramp, { R: 128, n: 30, drop: 90, turn: 0.2 });
    },
  },
  // 얼음 창 세 개가 꽂히고 결정이 돋았다가 깨진다
  ice: {
    front(p, c) {
      const ramp = RAMP.ice, a = Math.atan2(c.y - c.y0, c.x - c.x0);
      for (let i = 0; i < 3; i++) {
        const k = (c.u + STEP - i * 30) / (c.lead - 60), off = (i - 1) * 34;
        if (k <= 0 || c.age >= STEP * 0.5) continue;
        const q = Math.min(1, k) ** 1.5, x = c.x0 + (c.x - c.x0) * q - Math.sin(a) * off * (1 - q * 0.5), y = c.y0 - 20 + (c.y - c.y0 + 20) * q + Math.cos(a) * off * (1 - q * 0.5);
        ray(p, x - Math.cos(a) * 96 * q, y - Math.sin(a) * 96 * q, x, y, ramp, { w0: 2, w1: 6, power: 0.6 });
        shard(p, x - Math.cos(a) * 46, y - Math.sin(a) * 46, a, 62, 11, ramp, 1.05);
      }
      if (c.age < 0 || c.miss) return;
      ART.ice.grow(p, c.x, c.y + 6, c.age, c.seed, 1);
      impact(p, c, ramp, { R: 70, n: 14, drop: 90, turn: 0.4 });
    },
    // 결정이 사방으로 돋아 있다가 부서진다
    grow(p, x, y, age, seed, size) {
      const rand = dice(seed * 11), k = easeOut((age + STEP) / 100, 2);
      if (age < 220) for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + rand() * 0.5, L = (44 + rand() * 36) * size; shard(p, x + Math.cos(a) * 8, y + Math.sin(a) * 6, a, L * k, 10 * size, RAMP.ice, age < STEP ? 1.4 : 1); }
      chips(p, x, y, age - 220, RAMP.ice, { n: 22, far: 90 * size, drop: 110, life: 300, seed: seed + 2, size: 3 });
    },
  },
};
// 발밑으로 퍼지는 충격파의 크기. 뒤쪽 반은 몬스터 뒤로 지나간다
const GROUND = { 'sword+': 230, 'archer+': 210, tank: 170, 'tank+': 230, healer: 130, fire: 130, 'fire+': 240, water: 150, thunder: 120, 'thunder+': 220, ice: 110 };
ART['tank+'] = ART.tank; ART['healer+'] = ART.healer; ART['water+'] = ART.water; ART['ice+'] = ART.ice; // 반격처럼 큰 한 방(스킬은 지키거나 회복하는 것이라 따로 그린다)

const LEAD = { hit: 200, big: 400 }, LAST = 460; // 차례가 시작되고 맞기까지, 맞은 뒤 효과가 남는 시간
function strike(p, beat, t, [x, y], layer = 'front') {
  const { role, col, at, land, big, step, kind } = beat, age = t - land, name = role + (big ? '+' : ''), art = ART[name] ?? ART.sword, wave = GROUND[name], q = age / 300;
  if (t < at || age >= LAST) return;
  if (wave && kind === 'hit' && q >= 0 && q < 1) ring(p, x, MY + 66, wave * (0.3 + 0.7 * easeOut(q, 2.4)), RAMP[role], { flat: 0.24, thick: 0.42 * (1 - q) + 0.1, power: 1.15 * (1 - q) ** 0.8, half: layer === 'back' ? -1 : 1 });
  art[layer]?.(p, { x, y, x0: cardMid(col), y0: CARD.y + 60, dir: cardMid(col) < MX ? -1 : 1, u: t - at, lead: land - at, age, seed: step + 1, miss: kind === 'miss' });
}
// 큰 기술이 본 타격 전에 툭툭 치는 때(맞는 순간부터 거꾸로 ms)
const TAPS = { sword: [240, 120], fire: [160, 80], thunder: [160, 80] };
const tapsOf = beat => (beat.big && beat.kind === 'hit' ? (TAPS[beat.role] ?? []).map(ms => beat.land - ms) : []);

// ── 회복 ──────────────────────────────────────────────────────
// 카드 위로 솟는 빛과 십자. potion 이면 병이 먼저 나타나 기울어진다
function heal(p, col, age, seed, role) {
  const x = cardMid(col), base = CARD.y + CARD.h - 6;
  if (role === 'potion' && age >= -160 && age < 200) { const k = clamp01((age + 160) / 120); weapon(p, 'bottle', x - 48 + 6 * k, CARD.y + 40 - 18 * easeOut(k, 2), { px: 4.6, turn: 1.9 * smooth((age + 40) / 120), flash: age < -120 ? 0.9 : 0, melt: clamp01((age - 80) / 120) }); }
  if (age < 0 || age >= 560) return;
  const ramp = role === 'water' ? RAMP.water : RAMP.heal, q = age / 560, power = Math.sin(Math.PI * clamp01(age / 520)) ** 0.7, rand = dice(seed * 41 + col);
  if (role === 'water') { // 물결이 왼쪽 카드부터 차례로 덮고 지나간다
    dots(p, cardX(col) + 3, CARD.y + 3, cardX(col) + CARD.w - 3, base, ramp, (X, Y) => {
      const head = -160 + 1420 * q, d = (head - X) / 330, top = CARD.y + 40 + 60 * (1 - Math.sin(Math.PI * clamp01(d))) + 12 * Math.sin(X / 24 - age / 60), v = Y - top;
      return d < 0 || d > 1 || v < 0 ? 0 : v < 9 ? 0.98 : (0.55 - v / 420) * Math.sin(Math.PI * d) ** 0.6 + 0.14 * Math.sin(X / 17 + Y / 11 - age / 70);
    }, 0.72);
  } else {
    const glow = ramp.slice(1), lift = easeOut(age / 260, 2);
    const wide = 88 * (0.35 + 0.65 * lift), floor = base - 16;
    dots(p, x - wide, floor - 210 * lift, x + wide, floor, glow, (X, Y) => { const d = Math.abs(X - x) / wide, v = (floor - Y) / (210 * lift); return d > 1 || v > 1 ? 0 : power * (0.66 * d ** 5 + 0.34 * (1 - v) ** 6) * (1 - v) ** 0.7; }, 0.7); // 고리에서 솟는 빛의 통(가장자리가 밝다)
    ring(p, x, floor, wide, glow, { flat: 0.17, thick: 0.45, power: 1.1 * power }); // 발밑의 빛 고리
    for (const wait of [40, 160]) { const k = (age - wait) / 360; if (k > 0 && k < 1) ring(p, x, floor - 200 * easeOut(k, 1.7), wide * (1 - 0.12 * k), glow, { flat: 0.17, thick: 0.16, power: 1.15 * (1 - k) }); } // 떠오르는 고리
  }
  cardLight(p, col, ramp[2], { line: 3, reach: 14, power: 0.55, alpha: power });
  for (let i = 0; i < 8; i++) {
    const X = cardX(col) + 22 + rand() * (CARD.w - 44), Y = CARD.y + 216 - rand() * 70, k = (age - rand() * 200) / 340, arm = rand() < 0.4 ? 2 : 1;
    if (k > 0 && k < 1) plus(p, X, Y - 116 * easeOut(k, 1.5), k > 0.7 ? 1 : arm, ramp[k < 0.35 ? 4 : k < 0.7 ? 3 : 2]);
  }
}

// ── 지키기 ────────────────────────────────────────────────────
// 방어(guard) · 수호의 태세(tank) · 프로스트 월(ice)을 펼치는 순간. 그 뒤에 카드를 감싼 빛은 턴연출.js 가 이어 그린다
function shield(p, col, age, look, seed) {
  const x = cardMid(col), y = CARD.y + CARD.h / 2, ramp = { guard: RAMP.guard, tank: RAMP.gold, ice: RAMP.ice }[look], lit = ramp.slice(1), L = cardX(col) + 3, R = cardX(col) + CARD.w - 3, T = CARD.y + 3, B = CARD.y + CARD.h - 3;
  if (look === 'ice') { // 카드 아래와 위 모서리에서 결정이 돋는다
    if (age < -120 || age >= 700) return;
    const k = easeOut((age + 120) / 200, 2), melt = clamp01((age - 480) / 220), rand = dice(seed * 17 + col);
    for (let i = 0; i < 9; i++) { const u = (i + 0.5) / 9, size = (26 + rand() * 40) * (0.6 + 0.8 * Math.abs(u - 0.5) * 2); shard(p, L + (R - L) * u, B + 2, -Math.PI / 2 + (u - 0.5) * 0.7 + (rand() - 0.5) * 0.3, size * k * (1 - melt), 9 + rand() * 5, ramp, 1.05); }
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) shard(p, side < 0 ? L : R, T + 8 + i * 22, side < 0 ? 0.5 + i * 0.3 : Math.PI - 0.5 - i * 0.3, (38 - i * 10) * k * (1 - melt), 8, ramp, 1);
  }
  if (look === 'tank' && age < 420) { // 카드 위로 큰 방패가 떠오른다
    const k = easeOut((age + 160) / 200, 2), out = clamp01((age - 200) / 200);
    dots(p, L, T, R, B, lit, (X, Y) => { const a = Math.atan2(Y - y + 40, X - x), d = Math.hypot(X - x, Y - y + 40) / 140, beam = Math.sin(a * 10 + age / 130) * 0.5 + 0.5; return d > 1 ? 0 : (1 - out) * k * (1 - d) * (beam * 1.7 - 0.1); }, 0.85); // 방패 뒤로 퍼지는 빛살
    weapon(p, 'tank', x, y - 6 - 44 * k, { px: 5 + 3.6 * k, flash: age < 0 ? 0.55 * (1 - k) + 0.1 : age < STEP * 2 ? 0.7 : 0, tint: [255, 236, 160], melt: out });
  }
  if (look === 'guard' && age >= -80 && age < 380) { // 푸른 빛으로 된 방패가 펼쳐졌다가 흩어진다
    const k = easeOut((age + 80 + STEP) / 160, 2.4), out = clamp01((age - 180) / 200);
    if (age < 240) ring(p, x, y - 30, 40 + 74 * easeOut((age + 80) / 300, 2), lit, { thick: 0.12, power: 1.1 * (1 - (age + 80) / 320) });
    weapon(p, 'tank', x, y - 30, { px: 12 - 3.4 * k, mono: ramp, flash: age < 0 ? 0.6 : age < STEP ? 0.9 : 0, tint: [220, 240, 255], alpha: 0.92, melt: out });
  }
  if (age < 0) return;
  if (look !== 'ice' && age >= STEP && age < 280) { // 방패를 비스듬히 스치는 반짝임
    const head = -150 + 300 * (age - STEP) / 240;
    dots(p, x - 80, y - 110, x + 80, y + 50, lit, (X, Y) => { const d = Math.abs(X - x + (Y - y + 30) * 0.6 - head) / 16, r = Math.hypot(X - x, Y - y + 30) / 74; return d > 1 || r > 1 ? 0 : 1.2 - d * 0.7; }, 0.75);
  }
  chips(p, x, y - 30, age, ramp, { n: 12, far: 120, drop: look === 'ice' ? 60 : -20, seed: seed + col, flat: 1 });
}

// ── 떨어지는 별(흉성의 혜성) ──────────────────────────────────
// 갈라진 바위 틈으로 불이 비치고, 둘레로 불길이 뻗친다. 이쪽으로 날아오므로 둘레의 빛줄기가 바깥으로 흐른다
function meteor(p, x, y, R, t, u) {
  const ramp = RAMP.meteor, rand = dice(23);
  for (let i = 0; i < 30; i++) {
    const a = rand() * TAU, wait = rand(), speed = 0.0016 + rand() * 0.0014, q = (t * speed + wait) % 1, d0 = R * 1.2 + (90 + 420 * u) * q ** 1.5, L = 20 + 110 * q * (0.4 + u);
    ray(p, x + Math.cos(a) * d0, y + Math.sin(a) * d0 * 0.8, x + Math.cos(a) * (d0 + L), y + Math.sin(a) * (d0 + L) * 0.8, ramp, { w0: 2, w1: 2 + 5 * q, power: (0.35 + 0.6 * u) * (1 - q * 0.45) });
  }
  const B = R * 1.95;
  dots(p, x - B, y - B, x + B, y + B, ramp, (X, Y) => {
    const dx = (X - x) / R, dy = (Y - y) / R, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    if (r > 1) { const lick = 0.22 + 0.72 * cloud(Math.cos(th) * 2.6 + 5 + t / 420, Math.sin(th) * 2.6 + 5 - t / 260, 5), q = (r - 1) / lick; return q > 1 ? 0 : 0.82 * (1 - q) ** 0.8 + 0.1; }
    const bulge = 1 + 0.55 * r * r, n = cloud(dx * bulge * 2.4 + 8, dy * bulge * 2.4 + 8 + t / 1500, 11), crack = 1 - Math.abs(n - 0.5) * 9, lit = 0.16 + 0.2 * (1 - (dx * 0.5 + dy * 0.6 + 1) / 2);
    return Math.max(lit + 0.18 * (n - 0.5), 0.45 + 0.55 * crack) * (crack > 0 ? 1 : 0.95) + 0.75 * smooth((r - 0.72) / 0.28) + 0.35 * u ** 3;
  });
}

module.exports = { RAMP, LEAD, dots, ray, flare, ring, chips, orb, blast, inhale, weapon, strike, tapsOf, heal, shield, meteor };
