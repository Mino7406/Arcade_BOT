// 타격연출.js — 레이드에서 파티원이 때리고 막고 회복하는 장면을 도트로 그린다(턴연출.js 가 쓴다).
// 좌표는 모두 설계 크기(900×640), 시간은 ms. age 는 맞은 순간부터, u 는 그 사람의 차례가 시작된 때부터 잰다.
const { clamp01, smooth, easeOut, dice } = require('../공통/연출');
const { CARD, STEP, MX, MY, BOX, cardX, cardMid, cardLight } = require('./연출도구');
const { TAU, RAMP, dots, crescent, ray, ring, chips, orb, blast, blaze, splash, pillar, bolt, jagged, shard, plus, barrier, weapon, wisp, inhale, impact } = require('./도트효과');

// ── 직업마다의 공격 ───────────────────────────────────────────
// c: { x, y 맞는 자리 · x0, y0 카드의 아이콘 · dir 때리는 쪽(왼쪽 -1, 오른쪽 1) · u · lead 맞기까지의 시간 · age · seed · miss 빗나감 }
// front 는 몬스터 앞에, back 은 몬스터 뒤에 그린다
const SWING = 90, FLIGHT = 110;      // 칼을 휘두르기 시작하고 · 화살을 놓고 맞기까지
const EDGE = [[16, 24, 58], [30, 46, 104], [52, 78, 150]]; // 방패의 옆면
const LIT = RAMP.tank.slice(1, 4), LIGHT = RAMP.gold.slice(1), HURT = RAMP.wound.slice(0, 3); // 빛으로 된 방패 · 막아 낸 충격
// 휘어 날아가는 길(0~1 → 자리)
const bezier = (a, b, c) => q => [a[0] * (1 - q) ** 2 + 2 * b[0] * q * (1 - q) + c[0] * q * q, a[1] * (1 - q) ** 2 + 2 * b[1] * q * (1 - q) + c[1] * q * q];
// 지나온 길을 따라 이어지는 빛의 띠. 끝(q1)이 가장 굵고 밝다
function ribbon(p, at, q0, q1, w, ramp, power = 1.1, n = 14) {
  if (q1 - q0 < 0.02) return;
  const pts = Array.from({ length: n + 1 }, (_, i) => at(q0 + (q1 - q0) * i / n)), xs = pts.map(v => v[0]), ys = pts.map(v => v[1]);
  dots(p, Math.min(...xs) - w, Math.min(...ys) - w, Math.max(...xs) + w, Math.max(...ys) + w, ramp, (X, Y) => {
    let best = 0;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = pts[i], dx = pts[i + 1][0] - ax, dy = pts[i + 1][1] - ay, u = clamp01(((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy || 1)), k = (i + u) / n, d = Math.hypot(X - ax - dx * u, Y - ay - dy * u) / (w * k ** 0.7 + 0.01);
      if (d < 1) best = Math.max(best, power * (1.05 - 0.85 * d) * (0.25 + 0.75 * k));
    }
    return best;
  });
}
// 두께가 보이는 방패
const solid = (p, x, y, look, dx = 0, dy = 0) => { for (const d of [2, 1]) weapon(p, 'tank', x + dx * d, y + dy * d, { ...look, mono: EDGE, flash: 0 }); weapon(p, 'tank', x, y, look); };
const ART = {
  // 큰 칼을 뒤로 젖혔다가 반 바퀴 휘두른다
  sword: {
    front(p, c) {
      const ramp = RAMP.sword, px = c.x + c.dir * 84, py = c.y + 50, flip = a => (c.dir < 0 ? a : Math.PI - a), a0 = -2.35, a1 = 0.5;
      const hold = (angle, opt) => weapon(p, 'sword', px + Math.cos(angle) * 62, py + Math.sin(angle) * 62, { turn: angle + Math.PI / 4, px: 7, ...opt });
      if (c.u < 105) return wisp(p, c.x0, c.y0, px, py - 20, smooth((c.u + 20) / 125), ramp, c.dir * 20);
      if (c.age < -SWING) { const k = clamp01((c.u - 105) / (c.lead - SWING - 105)); return hold(flip(a0 - 0.35 * easeOut(k, 2)), { flash: k < 0.4 ? 0.9 : 0 }); }
      const go = smooth(0.12 + 0.88 * clamp01((c.age + SWING) / (SWING + 90))), head = a0 + (a1 - a0) * go, tail = a0 + (a1 - a0) * 0.92 * smooth((c.age - 40) / 240);
      if (c.age < 300) crescent(p, px, py, flip(tail), flip(head), ramp, { rx: 158, ry: 140, thick: 0.42, fade: clamp01((c.age - 90) / 210), seed: c.seed });
      hold(flip(head), { melt: clamp01((c.age - 120) / 160) });
      impact(p, c, ramp, { dir: flip(0.2), spread: 2.4, turn: 0.7 }); // 맞는 순간부터
    },
  },
  // 몬스터 둘레를 한 바퀴 반 돌며 베고, 마지막에 크게 가른다
  'sword+': {
    draw(p, c, half) {
      if (c.u < 110 || c.age >= 200) return;
      const ramp = RAMP.sword, cy = MY + 14, rx = 216, ry = 84, gone = TAU * 1.5 * clamp01((c.u - 110) / (c.lead - 110)) ** 1.25;
      const at = (c.dir < 0 ? 2.5 : 0.64) + c.dir * gone, tail = at - c.dir * Math.min(gone, 4.2), near = Math.sin(at) >= 0 ? 1 : -1; // 앞쪽(아래)부터 돌기 시작한다
      crescent(p, MX, cy, tail, at, ramp, { rx, ry, thick: 0.34, half, fade: c.age < 0 ? 0 : clamp01((c.age + STEP) / 200), seed: c.seed });
      if (near === half && c.age < 0) { const X = Math.cos(at) * rx * 0.8, Y = Math.sin(at) * ry * 0.8, turn = Math.atan2(Y, X); weapon(p, 'sword', MX + X, cy + Y, { turn: turn + Math.PI / 4, px: 6.5, flash: 0.25 }); }
    },
    back(p, c) { this.draw(p, c, -1); },
    front(p, c) {
      const ramp = RAMP.sword;
      if (c.u < 110) return wisp(p, c.x0, c.y0, MX + c.dir * 170, MY + 60, smooth((c.u + 20) / 130), ramp, c.dir * 20);
      this.draw(p, c, 1);
      if (c.age < 0 || c.miss) return;
      for (const [wait, turn] of [[0, -0.5], [90, 0.55]]) { // 크게 가르는 두 줄
        const a = c.age - wait, L = 250 * easeOut((a + 25) / 130, 2);
        if (a >= 0 && a < 330) for (const side of [-1, 1]) ray(p, MX - side * Math.cos(turn) * L * 0.12, MY - side * Math.sin(turn) * L * 0.12, MX + side * Math.cos(turn) * L, MY + side * Math.sin(turn) * L, ramp, { w0: 17, w1: 3, power: 1.5, fade: clamp01((a - 110) / 220), seed: c.seed });
      }
      impact(p, c, ramp, { R: 124, n: 28, drop: 90, turn: 0 });
    },
  },
  // 활을 당겼다 놓는다
  archer: {
    aim(c, y = 316) { const bx = c.x0 + (MX - c.x0) * 0.12, a = Math.atan2(c.y - y, c.x - bx); return { bx, by: y, a, ux: Math.cos(a), uy: Math.sin(a) }; },
    front(p, c) {
      const ramp = RAMP.archer, { bx, by, a, ux, uy } = ART.archer.aim(c), loose = c.lead - FLIGHT;
      if (c.u < loose) {
        const k = easeOut(c.u / loose, 2);
        weapon(p, 'archer', bx - ux * 14 * k, by - uy * 14 * k, { turn: a, px: 6, sx: 1 + 0.12 * k, sy: 1 - 0.1 * k, flash: c.u < STEP ? 0.9 : 0 });
        orb(p, bx + ux * (44 - 14 * k), by + uy * (44 - 14 * k), 4 + 10 * k, ramp, { power: 0.9 });
        return;
      }
      const since = c.age + FLIGHT, tip = clamp01((since + 20) / FLIGHT), L = Math.hypot(c.x - bx, c.y - by);
      weapon(p, 'archer', bx + ux * 8 * (1 - since / 200), by + uy * 8 * (1 - since / 200), { turn: a, px: 6, sx: 0.92, sy: 1.06, hide: 'agf', melt: clamp01((since - 120) / 160) });
      if (c.age < 200) ray(p, bx + ux * 30, by + uy * 30, bx + ux * L * tip, by + uy * L * tip, ramp, { w0: 3, w1: 12, power: 1.35, fade: clamp01((c.age + 20) / 200), seed: c.seed });
      if (c.age < 0) return;
      impact(p, c, ramp, { R: 62, n: 16, dir: a, spread: 1.1, drop: 50, turn: a });
    },
  },
  // 빛을 모아 굵은 화살로 꿰뚫는다
  'archer+': {
    front(p, c) {
      const ramp = RAMP.archer, { bx, by, a, ux, uy } = ART.archer.aim(c, 320), loose = c.lead - FLIGHT;
      if (c.u < loose) {
        const k = c.u / loose, tx = bx + ux * 46, ty = by + uy * 46, tremble = k > 0.5 ? (Math.floor(c.u / STEP) % 2 ? 2 : -2) : 0;
        inhale(p, tx, ty, k * 1.15, 150, ramp, c.seed);
        weapon(p, 'archer', bx - ux * 20 * easeOut(k, 2) + tremble, by - uy * 20 * easeOut(k, 2), { turn: a, px: 7.5, sx: 1 + 0.16 * k, sy: 1 - 0.12 * k, flash: c.u < STEP ? 0.9 : 0.35 * k * (0.5 + 0.5 * Math.sin(c.u / 22)) });
        orb(p, tx - ux * 16 * k, ty - uy * 16 * k, 6 + 26 * k ** 1.5, ramp, { power: 1.15, rough: 0.25, t: c.u * 2, seed: c.seed });
        ring(p, tx, ty, 62 * (1 - (k * 2.5) % 1) + 14, ramp, { thick: 0.22, power: 0.65 });
        return;
      }
      const since = c.age + FLIGHT, L = Math.hypot(c.x - bx, c.y - by), reach = c.age < 0 ? clamp01((since + 20) / FLIGHT) : 1 + 0.55 * easeOut((c.age + STEP) / 140, 2), ex = bx + ux * L * reach, ey = Math.max(BOX.y0 - 60, by + uy * L * reach);
      weapon(p, 'archer', bx - ux * 10, by - uy * 10, { turn: a, px: 7.5, sx: 0.9, sy: 1.08, hide: 'agf', melt: clamp01((since - 160) / 200) });
      if (c.age < 360) ray(p, bx + ux * 26, by + uy * 26, ex, ey, ramp, { w0: 9, w1: 30, power: 1.5, fade: clamp01((c.age - 60) / 300), seed: c.seed });
      if (c.age < 0) return;
      for (const side of [-1, 1]) chips(p, bx + ux * L * 0.5, by + uy * L * 0.5, c.age, ramp, { n: 8, far: 70, dir: a + side * Math.PI / 2, spread: 0.9, drop: 20, life: 260, seed: c.seed + side }); // 화살이 지나간 자리에서 갈라지는 바람
      impact(p, c, ramp, { R: 128, n: 32, dir: a, spread: 1.7, drop: 60, turn: a });
    },
  },
  // 방패를 던진다. 돌면서 몬스터를 뚫고 지나갔다가 크게 돌아 카드로 돌아온다
  tank: {
    front(p, c) {
      const ramp = RAMP.tank, x0 = c.x0, y0 = CARD.y + 22, HOLD = 96, HOME = 270; // HOLD: 던지기까지 · HOME: 맞고 나서 돌아오기까지
      const out = bezier([x0, y0 - 14], [c.x + c.dir * 300, c.y + 40], [c.x, c.y]), back = bezier([c.x, c.y], [c.x - c.dir * 330, c.y - 30], [x0, y0]);
      const spun = ([x, y], px) => { const turn = -c.dir * c.u / 34; weapon(p, 'tank', x, y, { turn: turn + c.dir * 0.42, px, alpha: 0.5, mono: LIT }); weapon(p, 'tank', x, y, { turn, px, flash: 0.12 }); }; // 조금 전 모습을 비치게 겹쳐 도는 것이 보이게
      if (c.u < HOLD) { const k = c.u / HOLD, rise = easeOut(k * 2, 2), pull = Math.sin(k * Math.PI / 2); return solid(p, x0 - c.dir * 26 * pull, y0 - 26 * rise + 16 * pull, { px: 5 + 2 * rise, turn: -c.dir * 0.5 * pull, flash: c.u < STEP ? 0.9 : 0 }, -c.dir * 4, 2); }
      if (c.age < 0) { const q = ((c.u - HOLD) / (c.lead - HOLD)) ** 1.15; ribbon(p, out, Math.max(0, q - 0.75), q, 26, ramp, 1.15); return spun(out(q), 7.4); }
      if (c.age < 200) ribbon(p, out, 0.3 + 0.7 * smooth(c.age / 200), 1, 26 * (1 - c.age / 260), ramp, 1.2 * (1 - c.age / 220));
      impact(p, c, ramp, { R: 88, n: 20, dir: c.dir > 0 ? Math.PI : 0, spread: 2, turn: 0.4 });
      if (c.age < HOME) { const q = (c.age / HOME) ** 0.92; ribbon(p, back, Math.max(0, q - 0.6), q, 24, ramp, 1.1); return spun(back(q), 7.4 - 1.6 * q); }
      const k = (c.age - HOME) / 170; // 카드에서 받아 낸다
      if (k >= 1) return;
      ring(p, x0, y0, 34 + 46 * easeOut(k, 2), ramp, { thick: 0.3 * (1 - k) + 0.06, power: 1.2 * (1 - k) });
      solid(p, x0, y0 + 12 * Math.sin(Math.min(1, k * 2) * Math.PI), { px: 5.8, flash: k < 0.25 ? 0.7 : 0, melt: clamp01((k - 0.3) / 0.7) }, 0, 3);
    },
  },
  // 하늘에서 빛기둥이 내린다
  healer: {
    front(p, c) {
      const ramp = RAMP.healer, top = BOX.y0 + 6;
      if (c.age < 0) {
        const k = clamp01((c.u + STEP) / c.lead);
        wisp(p, c.x0, c.y0, c.x, top + 8, smooth(k), ramp, c.dir * 46);
        if (k > 0.35) ring(p, c.x, top + 12, 64 * (k - 0.35) / 0.65, ramp, { flat: 0.24, thick: 0.4, power: 1.1 }); // 빛이 내려올 고리가 하늘에 열린다
        if (c.age > -80) pillar(p, c.x, BOX.y0 + 2, top + (c.y + 56 - top) * clamp01((c.age + 100) / 100) ** 1.4, 18, ramp, 1.2, c.seed); // 고리에서 빛이 내려온다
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
const GROUND = { 'sword+': 230, 'archer+': 210, healer: 130, fire: 130, 'fire+': 240, water: 150, thunder: 120, 'thunder+': 220, ice: 110 };
ART['healer+'] = ART.healer; ART['water+'] = ART.water; ART['ice+'] = ART.ice; // 큰 한 방(스킬은 지키거나 회복하는 것이라 따로 그린다)

const LAST = 460;                            // 맞은 뒤 효과가 남는 시간
function strike(p, beat, t, [x, y], layer = 'front') {
  const { role, col, at, land, big, step, kind } = beat, age = t - land, name = role + (big ? '+' : ''), art = ART[name] ?? ART.sword, wave = GROUND[name], q = age / 300;
  if (t < at || age >= LAST) return;
  if (wave && kind === 'hit' && q >= 0 && q < 1) ring(p, x, MY + 66, wave * (0.3 + 0.7 * easeOut(q, 2.4)), RAMP[role], { flat: 0.24, thick: 0.42 * (1 - q) + 0.1, power: 1.15 * (1 - q) ** 0.8, half: layer === 'back' ? -1 : 1 });
  art[layer]?.(p, { x, y, x0: cardMid(col), y0: CARD.y + 60, dir: cardMid(col) < MX ? -1 : 1, u: t - at, lead: land - at, age, seed: step + 1, miss: kind === 'miss' });
}
// 방패에 맞은 몬스터가 밀려났다가 돌아온다(맞은 순간부터 ms → 옮겨 갈 거리)
const shove = ({ role, col }, age) => (role !== 'tank' || age < 0 || age >= 420 ? 0 : (cardMid(col) < MX ? 1 : -1) * 22 * (age < 70 ? easeOut((age + 20) / 90, 2) : 1 - smooth((age - 70) / 350)));
// 도발한 수호자의 반사: 카드 위에 뜬 빛의 방패가 맞은 충격(붉은 빛)을 빨아들여 달아오른 뒤, 금빛 광선으로 몬스터에게 되돌려 보낸다. age 는 광선이 닿은 때부터
const REBOUND = 420, BEAM = 90;              // 방패가 떠올라 닿기까지 · 광선을 쏘아 닿기까지
function rebound(p, col, age, [x, y], seed) {
  if (age < -REBOUND || age >= LAST) return;
  const ramp = RAMP.gold, x0 = cardMid(col), u = age + REBOUND, up = easeOut(u / 150, 2), y0 = CARD.y + 58 - 62 * up, charge = clamp01((u - 60) / (REBOUND - BEAM - 60)), shot = age + BEAM, a = Math.atan2(y - y0, x - x0), ux = Math.cos(a), uy = Math.sin(a), L = Math.hypot(x - x0, y - y0);
  const kick = shot < 0 ? 0 : 20 * Math.max(0, 1 - shot / 200), sx = x0 - ux * kick, sy = y0 - uy * kick, out = clamp01((age - 180) / 200), beat = shot < 0 ? 0.5 + 0.5 * Math.sin(u / 24) : 0;
  if (shot < 0) { // 모으는 중
    orb(p, sx, sy, 40 + 44 * charge, ramp, { power: 0.35 + 0.5 * charge, rough: 0.4, t: u * 2, seed });
    for (const [i, [dx, dy]] of [[-96, 150], [92, 120], [-120, 40], [116, 20], [-60, 196], [64, 188]].entries()) { const k = (u - 30 - i * 26) / 150; if (k > 0 && k < 1) wisp(p, x0 + dx, y0 + dy, sx, sy, k ** 1.4, HURT, dx > 0 ? 26 : -26); } // 맞은 충격이 카드에서 방패로 빨려 든다
    ring(p, sx, sy, 104 - 50 * charge, ramp, { thick: 0.14, power: 0.9 * charge });
  } else if (age < 300) { // 쏜다: 굵은 광선과, 쏜 자리에서 한 번 퍼지는 고리
    const reach = clamp01((shot + 25) / BEAM), fade = clamp01((age - 40) / 240);
    ray(p, sx + ux * 26, sy + uy * 26, x0 + ux * (L * reach + 14), y0 + uy * (L * reach + 14), ramp, { w0: 24 * (1 - 0.6 * fade), w1: 44 * (1 - 0.5 * fade), power: 1.7, fade, seed });
    if (shot < 240) { const q = (shot + STEP) / 280; ring(p, sx + ux * 58, sy + uy * 58, 34 + 76 * easeOut(q, 2), ramp, { flat: 0.34, turn: a + Math.PI / 2, thick: 0.3 * (1 - q) + 0.08, power: 1.3 * (1 - q) ** 0.8 }); }
  }
  const px = 7.4 + 1.2 * charge * (shot < 0 ? 0.7 + 0.3 * beat : Math.max(0, 1 - shot / 160)) + (shot >= 0 && shot < STEP * 2 ? 1.2 : 0);
  weapon(p, 'tank', sx, sy, { px: px * (0.5 + 0.5 * up), mono: LIGHT, flash: shot >= 0 && shot < STEP * 2 ? 0.8 : (u < STEP ? 0.8 : 0.35 * charge * beat), tint: [255, 246, 214], melt: out });
  if (age < 0) return;
  const q = age / 320;
  if (q < 1) ring(p, x, y, 140 * (0.4 + 0.6 * easeOut(q, 2)), ramp, { thick: 0.42 * (1 - q) + 0.05, power: 1.25 * (1 - q) }); // 몬스터를 삼키듯 퍼지는 빛
  impact(p, { x, y, age, seed, miss: false }, ramp, { R: 118, n: 30, dir: a, spread: 2.6, drop: 60, turn: a });
}
// 큰 기술이 본 타격 전에 툭툭 치는 때(맞는 순간부터 거꾸로 ms)
const TAPS = { sword: [278, 64], fire: [160, 80], thunder: [160, 80] };
const tapsOf = beat => (beat.big && beat.kind === 'hit' ? (TAPS[beat.role] ?? []).map(ms => beat.land - ms) : []);

// ── 회복 ──────────────────────────────────────────────────────
// 모두를 회복하기 전: 쓰는 사람의 카드에 모인 빛이 저마다의 카드로 건너간다. k: 0~1
function kindle(p, from, cols, k, role, t) {
  const ramp = role === 'water' ? RAMP.water : RAMP.heal, x0 = cardMid(from), y0 = CARD.y + 60, y1 = CARD.y + CARD.h - 30, go = smooth((k - 0.35) / 0.65);
  orb(p, x0, y0 - 14 * easeOut(k * 2, 2), 30 * easeOut(k * 2.4, 2) * (1 - 0.7 * go), ramp, { power: 1.1, rough: 0.35, t: t * 2 });
  if (k < 0.5) inhale(p, x0, y0 - 10, k * 1.9, 120, ramp, from + 3);
  if (role !== 'water' && go > 0) for (const c of cols) for (let i = 9; i >= 0; i--) {
    const q = go - i * 0.03, lift = 46 + 16 * Math.abs(c - from);
    if (q > 0) orb(p, x0 + (cardMid(c) - x0) * q, y0 - 14 + (y1 - y0 + 14) * q - Math.sin(q * Math.PI) * lift, 14 - i * 1.15, ramp, { power: 1.15 - i * 0.08 });
  }
}
// 카드 위로 솟는 빛과 십자. potion 이면 병이 먼저 나타나 기울어진다. 모두를 회복하는 빛은 더 천천히 피어올랐다 걷힌다
function heal(p, col, age, seed, role) {
  if (role !== 'potion') age *= 0.66;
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
  if (look === 'guard') barrier(p, [L, T, R, B], [x, CARD.y + 86], age + 80, ramp, { life: 520 }); // 카드 한가운데에서 육각 무늬의 막이 퍼져 덮는다(수호자의 방패와 헷갈리지 않게 방패 그림을 쓰지 않는다)
  if (age < 0) return;
  if (look === 'tank' && age >= STEP && age < 280) { // 방패를 비스듬히 스치는 반짝임
    const head = -150 + 300 * (age - STEP) / 240;
    dots(p, x - 80, y - 110, x + 80, y + 50, lit, (X, Y) => { const d = Math.abs(X - x + (Y - y + 30) * 0.6 - head) / 16, r = Math.hypot(X - x, Y - y + 30) / 74; return d > 1 || r > 1 ? 0 : 1.2 - d * 0.7; }, 0.75);
  }
  if (look !== 'guard') chips(p, x, y - 30, age, ramp, { n: 12, far: 120, drop: look === 'ice' ? 60 : -20, seed: seed + col, flat: 1 });
}

// 방어한 카드가 맞는 순간: 막이 다시 켜지며 부딪친 자리에서 물결친다
const block = (p, col, age) => barrier(p, [cardX(col) + 3, CARD.y + 3, cardX(col) + CARD.w - 3, CARD.y + CARD.h - 3], [cardMid(col), CARD.y + 40], age, RAMP.guard, { life: 460, power: 1.15 });

module.exports = { strike, shove, rebound, REBOUND, tapsOf, kindle, heal, shield, block };
