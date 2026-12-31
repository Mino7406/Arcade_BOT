// 낙하연출.js — 흉성이 별이 되어 떨어지는 장면(습격 · 필살 혜성)을 도트로 그린다(턴연출.js 가 쓴다).
// 하늘에 뜬 별은 파티의 차례 내내 살아 움직이며 다가오고, 떨어져 터진 뒤에는 달아오른 돌덩이가 땅에 박혀 식는다.
// 좌표는 설계 크기(900×640), 시간은 ms. a 는 땅에 닿은 순간부터 잰다.
const { clamp01, smooth, easeOut, dice } = require('../공통/연출');
const { S, PW, PH, STEP, MX, MY, rgb } = require('./연출도구');
const { CELL, TAU, RAMP, cell, dots, noise, cloud, ray, ring, chips, bolt, jagged, blaze } = require('./도트효과');
const { cataclysm } = require('./기술연출');

const STAR = ['#2c2428', '#5a0f18', '#8a1228', '#e8203a', '#ff9a80', '#fff0ea'].map(rgb); // 예고 그림(Monster/흉성/연출.js)의 별과 같은 색
const FEET = MY + 58;                         // 돌덩이가 박히는 땅
const AXIS = (L => [188 / L, -106 / L])(Math.hypot(188, 106)); // 별이 떨어져 오는 쪽. 예고 그림의 별은 여기로 216 만큼 떨어져 떠 있다
const away = s => [MX + 188 * s, MY + 10 - 106 * s];           // 별의 자리: 1 이면 예고 그림의 자리, 0 이면 몬스터 한가운데

// 부드러운 빛(도트가 아니라 둘레를 은은하게 물들인다)
function glow(p, x, y, R, color, power, flat = 1) {
  const x0 = Math.max(0, Math.floor((x - R) * S)), x1 = Math.min(PW - 1, Math.ceil((x + R) * S)), y0 = Math.max(0, Math.floor((y - R * flat) * S)), y1 = Math.min(PH - 1, Math.ceil((y + R * flat) * S));
  if (power <= 0) return;
  for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) { const r = Math.hypot(u / S - x, (v / S - y) / flat) / R; if (r < 1) p.blend((v * PW + u) * 3, color, power * (1 - r) ** 2); }
}

// ── 떨어지기 전 ───────────────────────────────────────────────
// 갈라진 바위 틈으로 불이 비치고, 둘레로 불길이 뻗친다. (wx, wy) 는 불길이 쓸려 가는 쪽
function rock(p, x, y, R, t, u, [wx, wy] = [0, 0]) {
  const B = R * 2.1, turn = t / 900, c = Math.cos(turn), s = Math.sin(turn);
  dots(p, x - B, y - B, x + B, y + B, RAMP.meteor, (X, Y) => {
    const dx = (X - x) / R, dy = (Y - y) / R, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    if (r > 1) { const lean = (dx * wx + dy * wy) / r, lick = (0.16 + 0.62 * cloud(Math.cos(th) * 2.6 + 5 + t / 210, Math.sin(th) * 2.6 + 5 - t / 130, 5)) * (1 + 0.6 * lean), q = (r - 1) / lick; return q > 1 ? 0 : 0.86 * (1 - q) ** 0.8 + 0.1; }
    const bulge = 1 + 0.55 * r * r, n = cloud((dx * c - dy * s) * bulge * 2.4 + 8, (dx * s + dy * c) * bulge * 2.4 + 8, 11), crack = 1 - Math.abs(n - 0.5) * 9, lit = 0.16 + 0.2 * (1 - (dx * 0.5 + dy * 0.6 + 1) / 2); // 바위가 돌면서 갈라진 틈도 같이 돈다
    return Math.max(lit + 0.18 * (n - 0.5), 0.45 + (0.55 + 0.12 * Math.sin(t / 90)) * crack) + 0.75 * smooth((r - 0.72) / 0.28) + 0.35 * u ** 3;
  });
}
// 비스듬히 떨어지는 별: 온 길로 불꼬리가 흘러 나가고 불똥이 떨어진다. u 는 떨어지는 빠르기(0 떠 있음 ~ 1 땅에 닿기 직전)
function star(p, x, y, R, t, u) {
  const [ux, uy] = AXIS, len = 420 + 160 * u, w0 = R * 0.5, slope = 0.15 + 0.03 * u;
  glow(p, x, y, R * 3.4, [255, 70, 40], 0.42 + 0.06 * Math.sin(t / 110) + 0.2 * u);
  dots(p, x - R, y + uy * len - R * 2, x + ux * len + R * 2, y + R, STAR, (X, Y) => {
    const dx = X - x, dy = Y - y, s = dx * ux + dy * uy, side = dy * ux - dx * uy;
    if (s < 0 || s > len) return 0;
    const wave = Math.sin(s / 46 - t / 85) * 5 * (s / len), w = w0 + slope * s, d = Math.abs(side + wave) / w; // 꼬리가 바람에 물결친다
    if (d > 1.25) return 0;
    const streak = cloud(side / (9 + s / 40) + 30, s / 74 - t / 62, 9), puff = noise(side / 26 + 7, s / 40 - t / 90, 4); // 머리에서 멀어지는 쪽으로 빠르게 흘러가는 줄무늬
    return 1.1 - 0.92 * d ** 0.85 - 0.34 * s / len + 0.85 * (streak - 0.52) + (d > 0.8 ? 0.5 * (puff - 0.45) : 0) + 0.18 * u;
  });
  const rand = dice(31);
  for (let i = 0; i < 22; i++) { // 꼬리를 따라 뒤로 날리는 불똥
    const span = 420 + rand() * 420, q = (t / span + rand()) % 1, off = (rand() - 0.5) * R * 2.4, big = rand() < 0.4, s = R * 0.6 + (190 + 160 * u) * easeOut(q, 1.5), out = off * (0.5 + q), X = x + ux * s - uy * out, Y = y + uy * s + ux * out + 46 * q * q;
    const c = RAMP.meteor[q < 0.3 ? 5 : q < 0.55 ? 4 : q < 0.8 ? 3 : 2], gx = Math.floor(X / CELL), gy = Math.floor(Y / CELL);
    cell(p, gx, gy, c); if (big && q < 0.6) { cell(p, gx + 1, gy, c); cell(p, gx, gy + 1, c); cell(p, gx + 1, gy + 1, c); }
  }
  rock(p, x, y, R, t, u, AXIS);
}
// 이쪽으로 날아오는 혜성(필살): 둘레의 빛줄기가 바깥으로 흐른다
function meteor(p, x, y, R, t, u) {
  const rand = dice(23);
  glow(p, x, y, R * 2.2 + 60, [255, 60, 36], 0.4 + 0.08 * Math.sin(t / 110));
  for (let i = 0; i < 30; i++) {
    const a = rand() * TAU, wait = rand(), speed = 0.0016 + rand() * 0.0014, q = (t * speed + wait) % 1, d0 = R * 1.2 + (90 + 420 * u) * q ** 1.5, L = 20 + 110 * q * (0.4 + u);
    ray(p, x + Math.cos(a) * d0, y + Math.sin(a) * d0 * 0.8, x + Math.cos(a) * (d0 + L), y + Math.sin(a) * (d0 + L) * 0.8, RAMP.meteor, { w0: 2, w1: 2 + 5 * q, power: (0.35 + 0.6 * u) * (1 - q * 0.45) });
  }
  rock(p, x, y, R, t, u);
}
// 별이 다가올수록 땅이 달아오르고 흙먼지가 바깥으로 밀려난다
function press(p, t, u) {
  glow(p, MX, FEET + 8, 150 + 210 * u, [255, 96, 40], 0.75 * u ** 1.5, 0.3);
  if (u < 0.3) return;
  const k = (u - 0.3) / 0.7, rand = dice(47);
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1, q = (t / (260 + 200 * rand()) + rand()) % 1, d = 60 + 380 * q, y = FEET + (rand() - 0.5) * 56 - 26 * q * rand(), L = (18 + 60 * rand()) * k;
    ray(p, MX + side * d, y, MX + side * (d + L), y - 3 * q, RAMP.dust, { w0: 2, w1: 4 + 4 * rand(), power: k * (1 - q) * 1.05 });
  }
}

// ── 땅에 닿은 뒤 ──────────────────────────────────────────────
// 바닥에 난 금: 땅에 닿을 때 달아올랐다가 바깥쪽부터 식는다
function cracks(p, a, power, seed) {
  if (power <= 0) return;
  const rand = dice(seed * 11 + 2), grow = easeOut((a + STEP) / 220, 2);
  for (let i = 0; i < 9; i++) {
    const th = (i + 0.2 + 0.6 * rand()) / 9 * TAU, L = (110 + 120 * rand()) * grow * (0.35 + 0.65 * power), x1 = MX + Math.cos(th) * L * 1.5, y1 = FEET + 6 + Math.sin(th) * L * 0.3;
    bolt(p, jagged(MX + Math.cos(th) * 40, FEET + 6 + Math.sin(th) * 9, x1, y1, seed + i * 3, 8, 6), RAMP.fire, 7 + 3 * power, 0.25 + 0.85 * power);
  }
}
// 둘레에 붙은 불. 저마다 다른 때에 잦아든다. half: -1 돌덩이 뒤, 1 앞
function fires(p, a, seed, half) {
  const rand = dice(seed * 29 + 3);
  for (let i = 0; i < 12; i++) {
    const back = i % 3 === 0, X = MX + (i - 5.5) * 54 + (rand() - 0.5) * 34, near = 1 - Math.abs(X - MX) / 380, base = FEET + (back ? -4 : 14 + 16 * rand()), last = 1000 + 1150 * rand() * (0.4 + 0.6 * near), size = 0.6 + 0.6 * rand();
    const k = easeOut(a / 160, 2) * (1 - smooth((a - last * 0.35) / (last * 0.65)));
    if ((back ? -1 : 1) === half && k > 0.04) blaze(p, X, base, (15 + 15 * near) * size * (0.55 + 0.45 * k), (34 + 62 * near) * size * k * (0.85 + 0.15 * Math.sin(a / 60 + i * 2)), a + i * 170, 0.5 + 0.65 * k, RAMP.fire, i + seed);
  }
}
// 달아오른 돌덩이: 겉부터 식고 갈라진 틈이 마지막까지 붉다. layer 는 오려 낸 몸, heat 는 1(하얗게 달아오름) → 0
function ember(p, layer, heat, t, dx = 0, dy = 0) {
  if (heat <= 0 || layer.x1 < 0) return;
  const q = Math.round(CELL * S), ramp = RAMP.fire, ox = Math.round(dx * S), oy = Math.round(dy * S);
  for (let y = layer.y0 - layer.y0 % q; y <= layer.y1; y += q) for (let x = layer.x0 - layer.x0 % q; x <= layer.x1; x += q) {
    const n = cloud(x / 17, y / 17, 7), v = heat * 1.5 - 0.5 + 0.9 * (0.62 - Math.abs(n - 0.5) * 4) * heat ** 0.35 + 0.06 * Math.sin(t / 120 + n * 20);
    if (v <= 0) continue;
    const c = ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))], alpha = Math.min(0.94, 0.08 + v * 1.7);
    for (let j = y; j < y + q; j++) for (let i = x; i < x + q; i++) if (layer.mask[j * PW + i]) { const X = i + ox, Y = j + oy; if (X >= 0 && X < PW && Y >= 0 && Y < PH) p.blend((Y * PW + X) * 3, c, alpha); }
  }
}
// 돌덩이에서 피어오르는 불씨. power 가 줄수록 드물어진다
function sparks(p, a, power) {
  const rand = dice(61);
  for (let i = 0; i < 34; i++) {
    const X = MX + (rand() - 0.5) * 470, span = 620 + 620 * rand(), q = (a / span + rand()) % 1, sway = rand() * 6, up = 90 + 130 * rand(), when = rand();
    if (when > power) continue;
    const c = RAMP.fire[q < 0.3 ? 4 : q < 0.6 ? 3 : q < 0.85 ? 2 : 1], gx = Math.floor((X + Math.sin(q * 7 + sway) * 14) / CELL), gy = Math.floor((FEET + 10 - up * q) / CELL);
    cell(p, gx, gy, c); if (i % 4 === 0 && q < 0.5) cell(p, gx, gy + 1, RAMP.fire[2]);
  }
}
// 돌덩이 둘레로 툭툭 튀는 붉은 용뢰
function crackling(p, a, seed) {
  for (const [at, n] of [[640, 3], [980, 2], [1080, 3], [1460, 2]]) {
    const age = a - at, f = Math.floor(age / 60);
    if (age < 0 || age >= 170) continue;
    for (let i = 0; i < n; i++) { const r = dice(seed * 7 + at + i * 13 + f), th = -Math.PI * (0.1 + 0.8 * (i + r()) / n), R0 = 46, R1 = 100 + 46 * r(); bolt(p, jagged(MX + Math.cos(th) * R0, FEET - 34 + Math.sin(th) * R0 * 0.7, MX + Math.cos(th) * R1, FEET - 34 + Math.sin(th) * R1 * 0.75, seed + at + i + f, 16, 5), RAMP.dragon.slice(1), 9 * (1 - age / 230), 0.95); }
  }
}
// 땅에 닿은 자리 전체. 몬스터 뒤(back) → 돌덩이 → 앞(front) 순서로 부른다
const heatOf = a => (1 - clamp01((a - 360) / 2000)) * (0.95 + 0.05 * Math.sin(a / 90)); // 돌덩이가 달아오른 정도
const settle = a => (a < 520 ? Math.sin(a / 26) * 3 * (1 - a / 520) : 0);              // 박히며 떨린다
function crash(p, a, seed, layer, debris) {
  if (layer === 'back') {
    glow(p, MX, FEET, 330, [255, 90, 30], 0.85 * (1 - smooth((a - 200) / 2000)), 0.5);
    cracks(p, a, 1 - smooth((a - 200) / 1900), seed);
    fires(p, a, seed, -1);
    return;
  }
  fires(p, a, seed, 1);
  crackling(p, a, seed);
  cataclysm(p, MX, MY + 40, a, 330, RAMP.fire, { life: 1000, linger: 2000, seed });
  if (debris) chips(p, MX, MY + 10, a - STEP, debris, { n: 26, far: 420, dir: -Math.PI / 2, spread: 3.6, drop: 330, life: 1000, seed: seed + 6, size: 3 }); // 부서진 위장 몬스터의 조각
  chips(p, MX, FEET - 20, a - 60, RAMP.smoke.slice(0, 3), { n: 24, far: 460, dir: -Math.PI / 2, spread: 2.8, drop: 430, life: 1150, seed: seed + 9, size: 4 }); // 튀어 올랐다 떨어지는 돌
  sparks(p, a, clamp01((a - 160) / 300) * (1 - smooth((a - 1100) / 1150)));
}

module.exports = { away, star, meteor, press, crash, ember, heatOf, settle };
