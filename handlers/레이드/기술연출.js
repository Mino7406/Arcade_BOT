// 기술연출.js — 레이드 몬스터의 기술마다 움직이는 효과를 도트로 그린다(턴연출.js 가 쓴다).
// 기술 하나: { reach 터진 뒤 카드에 닿기까지 · windup 힘을 모으는 동안 · back 몬스터 뒤 · front 몬스터 앞 · hit 맞은 카드 위 }
//   c: { a 터진 순간부터의 시간 · w 닿기까지의 시간 · u 힘을 모은 정도(0~1) · t 장면 전체의 시간
//        x, y 몬스터의 가운데 · ramp 몬스터의 색 단계 · id 몬스터 · name 기술 이름 · heavy 큰 기술 · seed
//        targets 맞는 카드 [{ col, X, Y 아이콘의 자리, i, w 그 카드에 닿는 시간 }] · party 살아 있는 카드 [{ col, X, Y }] · minions 부하가 서는 자리 [[x, y]] }
//   hit 의 x: { col, X, Y, age 맞은 순간부터의 시간, seed }
// 알바트리온의 브레스와 블랙월의 해킹은 화면 전체를 바꾸는 장면이라 바탕을 턴연출.js 가 그리고, 여기서는 그 위의 효과만 그린다.
const { kit } = require('./그림');
const { clamp01, smooth, easeOut, dice } = require('../공통/연출');
const { W, H, CARD, STEP, MX, MY, BOX, cardX } = require('./연출도구');
const {
  CELL, TAU, RAMP, cell, dots, hash, noise, cloud, crescent, ray, flare, ring, chips, orb, blast, blaze, pillar, bolt, jagged, shard, plus,
  puffs, ball, splat, wave, swirl, weapon, inhale,
} = require('./도트효과');

const ELEMENT = { alflame: 'fire', alwater: 'water', albolt: 'thunder', alice: 'ice', aldragon: 'aldragon' }; // 알바트리온의 기술 → 색 단계
const FEET = MY + 62;                         // 몬스터의 발밑
const flick = (t, ms = 80) => Math.floor(t / ms); // 번개처럼 툭툭 바뀌는 모양의 번호
// 몬스터에게서 카드로 포물선을 그리며 날아가는 자리
const throwTo = (c, x, q, up = 70, dx = 0) => [c.x + dx + (x.X - c.x - dx) * q, c.y + (x.Y - c.y) * q - Math.sin(q * Math.PI) * up];
// 덩이 여러 개가 (x, y)에서 부채꼴로 부풀어 나간다
function billow(x, y, q, { n = 12, far = 200, r = 40, flat = 0.4, from = 0, to = TAU, seed = 1, rise = 0 }) {
  const rand = dice(seed * 37 + 11), k = easeOut(q, 2.2);
  return Array.from({ length: n }, (_, i) => { const a = from + (to - from) * ((i + rand() * 0.7) / n), d = far * (0.35 + 0.65 * rand()) * k; return { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * flat - rise * q * (0.5 + rand()), r: r * (0.55 + 0.6 * rand()) * (0.35 + 0.65 * easeOut(q * 1.6, 2)) }; });
}
// 카드 테두리에서 결정이 돋는다
function rime(p, col, age, seed, ramp = RAMP.ice, size = 1) {
  if (age < 0 || age >= 520) return;
  const k = easeOut((age + STEP) / 140, 2) * (1 - clamp01((age - 340) / 180)), rand = dice(seed * 17 + col), L = cardX(col) + 3, R = L + CARD.w - 6, B = CARD.y + CARD.h - 2;
  for (let i = 0; i < 8; i++) { const u = (i + 0.5) / 8, len = (20 + rand() * 34) * (0.6 + 1.6 * Math.abs(u - 0.5)) * size; shard(p, L + (R - L) * u, B, -Math.PI / 2 + (u - 0.5) * 0.7 + (rand() - 0.5) * 0.3, len * k, 8 + rand() * 5, ramp, 1.05); }
  for (const side of [-1, 1]) for (let i = 0; i < 2; i++) shard(p, side < 0 ? L : R, CARD.y + 12 + i * 24, side < 0 ? 0.6 + i * 0.3 : Math.PI - 0.6 - i * 0.3, (34 - i * 10) * k * size, 8, ramp, 1);
}
// 몸에서 튀는 번개
function crackle(p, x, y, t, R, ramp, n = 4, width = 7, seed = 1) {
  for (let i = 0; i < n; i++) { const f = flick(t + i * 27) * 7 + i * 13 + seed, a = (i + 0.9 * hash(f, i, seed)) / n * TAU + seed, r0 = R * 0.35; bolt(p, jagged(x + Math.cos(a) * r0, y + Math.sin(a) * r0, x + Math.cos(a) * R, y + Math.sin(a) * R * 0.8, f, R * 0.16, 5), ramp, width, 1.05); }
}
// 세 줄로 긁는 발톱
function rake(p, x, y, age, ramp, { L = 92, gap = 30, seed = 1 } = {}) {
  for (let i = 0; i < 3; i++) {
    const a = age - i * 30, k = easeOut((a + STEP) / 90, 2), x0 = x + 44 + (i - 1) * gap, y0 = y - L * 0.62 + (i - 1) * 6;
    if (a >= 0 && a < 340) ray(p, x0, y0, x0 - 96 * k, y0 + L * 1.3 * k, ramp, { w0: 3, w1: 11, power: 1.35, fade: clamp01((a - 100) / 240), seed: seed + i });
  }
  chips(p, x, y, age - 40, ramp, { n: 14, far: 90, dir: 2.2, spread: 1.8, drop: 60, seed });
}
// 땅이 울리는 충격파와 흙먼지
function quake(p, x, a, R, half, ramp = RAMP.dust) {
  if (a < 0) return;
  for (const [wait, size] of [[0, 1], [110, 0.72]]) { const q = (a - wait) / 380; if (q >= 0 && q < 1) ring(p, x, FEET + 4, R * size * (0.25 + 0.75 * easeOut(q, 2.2)), RAMP.gold, { flat: 0.2, thick: 0.34 * (1 - q) + 0.08, power: 1.2 * (1 - q) ** 0.8, half }); }
  if (half < 0) return;
  for (const side of [-1, 1]) { const q = a / 620; if (q < 1) puffs(p, billow(x + side * 70, FEET + 2, q, { n: 9, far: R * 0.8, r: 38, flat: 0.16, from: side < 0 ? Math.PI * 0.8 : -Math.PI * 0.2, to: side < 0 ? Math.PI * 1.2 : Math.PI * 0.2, seed: 5 + side, rise: 34 }), ramp, { gone: clamp01((q - 0.4) / 0.6), t: a, seed: 3 }); }
}
// 큰 폭발: 불덩이가 부풀었다가 연기로 식는다. life 는 연기까지 다 걷히는 시간
function cataclysm(p, x, y, a, R, ramp, { life = 900, seed = 1, flat = 0.82, smoke = RAMP.smoke } = {}) {
  if (a < 0 || a >= life) return;
  const q = a / life, now = R * (0.32 + 0.68 * easeOut(q * 3, 2.6)), B = now * 1.3, lift = 40 * q;
  const texture = (X, Y) => { const s = 5.4 / (1 + 0.5 * q); return cloud((X - x) / now * s + 20, (Y - y + lift) / now * s + 20 + a / 520, seed); };
  if (q > 0.12) puffs(p, [...billow(x, y + 6, clamp01(q * 1.25 - 0.1), { n: 34, far: R * 1.16, r: R * 0.22, flat: 0.7, seed: seed + 2, rise: 50 }), ...billow(x, y - R * 0.1, q, { n: 15, far: R * 0.7, r: R * 0.25, flat: 0.8, seed: seed + 5, rise: 120 })], smoke, { gone: smooth((q - 0.4) / 0.5), t: a * 3, seed, soft: true }); // 식으며 피어오르는 연기
  if (q < 0.78) dots(p, x - B, y - B, x + B, y + B, ramp, (X, Y) => {
    const r = Math.hypot(X - x, (Y - y + lift * 0.5) / flat) / now;
    return r > 1.25 ? 0 : 1.62 * (1 - q) ** 0.9 - r * r * 0.95 + 1.8 * (texture(X, Y) - 0.55) - smooth((q - 0.16) / 0.55) * 1.35 * (1 - r * 0.35);
  });
  for (const [wait, size, thick] of [[0, 2.5, 0.16], [120, 1.7, 0.1]]) { const k = (a - wait) / 620; if (k > 0 && k < 1) ring(p, x, y + R * 0.3, R * size * easeOut(k, 2), ramp.slice(1), { flat: 0.3, thick: thick + 0.2 * (1 - k), power: 1.25 * (1 - k) }); }
  if (a < 260) { const rand = dice(seed * 7); for (let i = 0; i < 18; i++) { const th = rand() * TAU, d = now * (0.7 + 0.3 * rand()), L = R * (0.5 + 1.1 * rand()) * easeOut((a + STEP) / 200, 2); ray(p, x + Math.cos(th) * d, y + Math.sin(th) * d * flat, x + Math.cos(th) * (d + L), y + Math.sin(th) * (d + L) * flat, ramp, { w0: 9, w1: 2, power: 1.2, fade: clamp01((a - 80) / 180), seed: i }); } }
  chips(p, x, y, a - 40, ramp, { n: 44, far: R * 2.2, drop: 190, life: Math.min(life, 900), seed, size: 3 });
}
const boneGhost = () => kit.miniGhost;

const ART = {
  // ── 어느 몬스터나 ──
  // 몸으로 들이받거나 할퀸다(몬스터가 카드까지 날아간다). 부딪친 자리의 충격은 턴연출.js 의 slam
  attack: {
    hit(p, c, x) {
      if (/할퀴|발톱/.test(c.name)) return rake(p, x.X, x.Y, x.age, RAMP.wound, { seed: x.seed });
      chips(p, x.X, x.Y - 20, x.age, c.ramp, { n: 20, far: 110, drop: 90, seed: x.seed, size: 3 });
      if (x.age < 360) puffs(p, billow(x.X, CARD.y + 60, x.age / 360, { n: 9, far: 96, r: 24, flat: 0.5, seed: x.seed, rise: 20 }), RAMP.dust, { gone: clamp01((x.age - 100) / 260), t: x.age, seed: x.seed });
    },
  },
  // 뛰어올랐다가 내려찍는다
  smash: {
    back(p, c) { quake(p, c.x, c.a - STEP, 420, -1); },
    front(p, c) {
      const a = c.a - STEP;
      quake(p, c.x, a, 420, 1);
      if (a < 0) return;
      if (a < 420) for (let i = 0; i < 7; i++) { const s = i - 3, X = c.x + s * 62, L = (46 + 26 * Math.cos(s * 2)) * easeOut((a + STEP) / 100, 2); if (s) ray(p, X, FEET + 8, X + s * 13, FEET + 8 - L * (1 - 0.1 * Math.abs(s)), RAMP.gold, { w0: 10, w1: 2, power: 1.25, fade: clamp01((a - 60) / 260), seed: i }); }
      chips(p, c.x, FEET, a, RAMP.dust, { n: 34, far: 260, dir: -Math.PI / 2, spread: 2.6, drop: 230, life: 620, seed: c.seed, size: 4 });
    },
    hit(p, c, x) {
      if (x.age < STEP * 4) flare(p, x.X, x.Y, [56, 82, 64, 40][flick(x.age, STEP)], RAMP.gold, 0.4, [1.2, 1, 0.7, 0.45][flick(x.age, STEP)]);
      if (x.age < 320) ring(p, x.X, x.Y, 34 + 66 * easeOut(x.age / 320, 2), RAMP.gold, { flat: 0.8, thick: 0.16, power: 1 - x.age / 320 });
      chips(p, x.X, x.Y, x.age, RAMP.gold, { n: 16, far: 100, drop: 90, seed: x.seed });
    },
  },
  // 몸이 단단해진다: 강철은 방패가 겹치고, 얼음은 결정이 돋는다
  charge: {
    reach: 120,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 190, c.id === 'icecube' ? RAMP.ice : RAMP.steel, c.seed); },
    back(p, c) {
      if (c.id !== 'icecube' || c.a >= 700) return;
      const k = easeOut((c.a + STEP) / 160, 2) * (1 - clamp01((c.a - 520) / 180));
      for (let i = 0; i < 9; i++) { const u = (i + 0.5) / 9 - 0.5; shard(p, c.x + u * 210, FEET + 4, -Math.PI / 2 + u * 1.5, (72 + 46 * Math.cos(i * 2.3)) * k, 15, RAMP.ice, 0.9); }
    },
    front(p, c) {
      const ice = c.id === 'icecube', ramp = ice ? RAMP.ice : RAMP.steel, a = c.a;
      if (a < 320) ring(p, c.x, c.y, 70 + 110 * easeOut(a / 320, 2), ramp, { flat: 0.72, thick: 0.13, power: 1.2 * (1 - a / 320) });
      if (ice) {
        const k = easeOut((a - 40) / 160, 2) * (1 - clamp01((a - 500) / 180));
        for (let i = 0; i < 6; i++) { const u = (i + 0.5) / 6 - 0.5; if (k > 0) shard(p, c.x + u * 220, FEET + 14, -Math.PI / 2 + u * 1.1, (34 + 22 * Math.cos(i * 1.7)) * k, 11, RAMP.ice, 1.1); }
      } else if (a < 620) weapon(p, 'tank', c.x, c.y + 4, { px: 15 - 4 * easeOut((a + STEP) / 160, 2.4), mono: RAMP.steel, flash: a < STEP ? 0.95 : a < STEP * 2 ? 0.5 : 0, tint: [236, 246, 255], alpha: 0.92, melt: clamp01((a - 300) / 300) });
      if (a >= 120 && a < 380) { const head = -170 + 340 * (a - 120) / 260; dots(p, c.x - 96, c.y - 84, c.x + 96, c.y + 80, ramp.slice(2), (X, Y) => { const d = Math.abs(X - c.x + (Y - c.y) * 0.6 - head) / 20, r = Math.hypot(X - c.x, (Y - c.y) * 1.2) / 90; return d > 1 || r > 1 ? 0 : 1.2 - d * 0.8; }, 0.8); } // 몸을 스치는 반짝임
      chips(p, c.x, c.y, a, ramp, { n: 18, far: 170, drop: 40, seed: c.seed });
    },
  },
  // 다시 기운을 차린다
  heal: {
    reach: 120,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 190, RAMP.heal, c.seed); },
    back(p, c) { regrow(p, c, c.a, RAMP.heal, -1); },
    front(p, c) { regrow(p, c, c.a, RAMP.heal, 1); },
  },
  // 정신을 못 차린다(불이 꺼진 폭탄 등): 머리 위에서 별이 돈다
  dizzy: {
    front(p, c) { for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + c.a / 190; flare(p, c.x + Math.cos(a) * 74, c.y - 74 + Math.sin(a) * 16, 15 + 4 * Math.sin(a), RAMP.gold, c.a / 300, clamp01(c.a / 100) * clamp01((620 - c.a) / 160)); } },
  },

  // ── 슬라임 ──
  // 끈적한 덩어리를 카드마다 던진다
  sweep: {
    reach: 280,
    front(p, c) {
      if (c.a < 220) chips(p, c.x, c.y, c.a, c.ramp, { n: 26, far: 230, drop: 170, life: 460, seed: c.seed, size: 3 });
      for (const x of c.targets) for (const [wait, size, dx, up] of [[0, 21, 0, 96], [30, 13, -34, 60], [50, 10, 34, 74]]) {
        const go = q => throwTo({ ...c, x: c.x + dx * 0.5 }, { X: x.X + dx, Y: x.Y }, q, up), q = (c.a + STEP / 2 - wait) / (x.w - wait);
        if (q <= 0 || q >= 1) continue;
        for (let i = 3; i >= 0; i--) { const r = q - i * 0.06; if (r > 0) ball(p, ...go(r), size * (1 - i * 0.22), c.ramp); }
      }
    },
    hit(p, c, x) { splat(p, x.X, x.Y - 6, x.age, c.ramp, { R: 56, seed: x.seed }); chips(p, x.X, x.Y, x.age, c.ramp, { n: 18, far: 120, drop: 130, seed: x.seed, size: 3 }); },
  },

  // ── 고스트 ──
  // 사라졌다가 맞는 사람 앞에 나타나 낫으로 벤다. 베인 자리에서 영혼이 빠져나온다
  curse: {
    reach: 120,
    hit(p, c, x) {
      const go = easeOut((x.age + STEP) / 130, 2), at = a => -2.7 + 3.5 * a;
      if (x.age < 360) { crescent(p, x.X - 58, x.Y + 44, at(0.9 * smooth((x.age - 60) / 260)), at(go), RAMP.ghost, { rx: 158, ry: 150, thick: 0.34, fade: clamp01((x.age - 120) / 240), seed: x.seed }); if (x.age >= 60) crescent(p, x.X - 62, x.Y + 40, at(0.9 * smooth((x.age - 110) / 230)), at(easeOut((x.age - 20) / 130, 2)), RAMP.ghost, { rx: 116, ry: 108, thick: 0.24, fade: clamp01((x.age - 160) / 200), seed: x.seed + 3 }); }
      chips(p, x.X, x.Y, x.age, RAMP.ghost, { n: 18, far: 120, dir: 0.6, spread: 2, drop: 50, seed: x.seed });
      const q = (x.age - 90) / 440;
      if (q > 0 && q < 1) { const X = x.X + Math.sin(q * 9) * 16, Y = x.Y - 10 - 130 * smooth(q); for (let i = 3; i > 0; i--) orb(p, x.X + Math.sin((q - i * 0.05) * 9) * 16, Y + i * 17, 13 - i * 2.4, RAMP.ghost, { power: 0.7 * (1 - q) }); weapon(p, boneGhost(), X, Y, { px: 9, alpha: 0.95, melt: clamp01((q - 0.55) / 0.45), seed: x.seed }); }
    },
  },
  // 소리 물결이 겹겹이 퍼진다(원숭이 대장의 호령도 같은 모양, 금빛)
  wail: {
    reach: 170,
    windup(p, c) { for (let i = 0; i < 2; i++) { const q = (c.u * 1.6 + i * 0.5) % 1; wave(p, c.x, c.y + 12, 170 * (1 - q) + 40, c.id === 'monkey' ? RAMP.gold : RAMP.ghost, { power: 0.7 * q * c.u, thick: 0.1 }); } },
    back(p, c) {
      const ramp = c.id === 'monkey' ? RAMP.gold : RAMP.ghost, far = c.targets.length ? 640 : 300;
      for (let i = 0; i < 4; i++) { const a = c.a - i * 90, q = a / 430; if (a >= 0 && q < 1) wave(p, c.x, c.y + 14, 60 + far * easeOut(q, 1.5), ramp, { teeth: 22, amp: 0.045, flat: 0.62, thick: 0.15 - 0.07 * q, power: 1.2 * (1 - q) ** 0.9, turn: i * 0.5 }); }
    },
    front(p, c) { const ramp = c.id === 'monkey' ? RAMP.gold : RAMP.ghost; if (c.a < 400) for (const side of [-1, 1]) for (let i = 0; i < 3; i++) { const d = 84 + 60 * ((c.a / 160 + i / 3) % 1), y = c.y - 34 + i * 34; ray(p, c.x + side * d, y, c.x + side * (d + 34), y + (i - 1) * 10, ramp, { w0: 6, w1: 2, power: 1 - c.a / 420 }); } },
    hit(p, c, x) {
      for (let i = 0; i < 2; i++) { const a = x.age - i * 90, q = a / 280; if (a >= 0 && q < 1) wave(p, x.X, x.Y, 24 + 70 * easeOut(q, 1.7), RAMP.ghost, { teeth: 12, amp: 0.09, flat: 0.9, thick: 0.18, power: 1.1 * (1 - q), turn: i * 0.5 }); }
    },
  },
  // 몸이 안개로 흩어지며 흐려진다
  phase: {
    reach: 120,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 190, RAMP.ghost, c.seed); },
    back(p, c) { const q = c.a / 640; if (q < 1) puffs(p, billow(c.x, c.y + 40, q, { n: 12, far: 190, r: 40, flat: 0.3, seed: 4, rise: 60 }), RAMP.ghost.slice(0, 4), { alpha: 0.75, gone: clamp01((q - 0.25) / 0.75), t: c.a, seed: 2 }); },
    front(p, c) {
      const rand = dice(41);
      for (let i = 0; i < 46; i++) { // 몸에서 떨어져 나와 떠오르는 조각
        const wait = rand() * 260, q = (c.a - wait) / 400, X = c.x + (rand() - 0.5) * 130, Y = c.y - 40 + rand() * 90, s = rand() < 0.4 ? 2 : 1, c0 = RAMP.ghost[q < 0.4 ? 4 : q < 0.7 ? 3 : 2];
        if (q <= 0 || q >= 1) continue;
        const gx = Math.floor((X + Math.sin(q * 5 + i) * 18) / CELL), gy = Math.floor((Y - 100 * easeOut(q, 1.4)) / CELL);
        for (let v = 0; v < s; v++) for (let w = 0; w < s; w++) cell(p, gx + w, gy + v, c0);
      }
      if (c.a < 420) ring(p, c.x, FEET, 60 + 130 * easeOut(c.a / 420, 2), RAMP.ghost, { flat: 0.2, thick: 0.3, power: 1 - c.a / 420 });
    },
  },
  // 원혼이 회오리를 타고 돌다가 카드로 덮친다
  storm: {
    reach: 340,
    windup(p, c) { vortex(p, c, -160 + 160 * c.u, 0.75 * c.u, 0); },
    back(p, c) { vortex(p, c, c.a, 1, -1); },
    front(p, c) {
      vortex(p, c, c.a, 1, 1);
      for (const x of c.targets) for (let i = 0; i < 2; i++) { // 회오리에서 빠져나와 달려드는 원혼
        const q = (c.a + STEP / 2 - 90 - i * 40) / (x.w - 90 - i * 40), side = i ? 1 : -1;
        if (q <= 0 || q >= 1) continue;
        const at = r => { const [X, Y] = throwTo({ ...c, x: c.x + side * 120 }, { X: x.X + side * 14, Y: x.Y }, r ** 1.4, 40); return [X, Y]; }, [X, Y] = at(q);
        for (let k = 4; k > 0; k--) { const r = q - k * 0.05; if (r > 0) orb(p, ...at(r), 17 - k * 3, RAMP.ghost, { power: 0.75 - k * 0.12 }); }
        weapon(p, boneGhost(), X, Y, { px: 9 });
      }
    },
    hit(p, c, x) {
      if (x.age < STEP * 4) flare(p, x.X, x.Y, [60, 86, 64, 40][flick(x.age, STEP)], RAMP.ghost, 0.3, [1.2, 1, 0.7, 0.4][flick(x.age, STEP)]);
      if (x.age < 480) puffs(p, billow(x.X, x.Y + 10, x.age / 480, { n: 9, far: 84, r: 25, flat: 0.8, seed: x.seed, rise: 40 }), RAMP.ghost, { gone: clamp01((x.age - 120) / 340), t: x.age, seed: x.seed });
      chips(p, x.X, x.Y, x.age, RAMP.ghost, { n: 18, far: 110, drop: -40, seed: x.seed });
    },
  },

  // ── 꼬마 폭탄 ──
  // 화약 가루가 날리며 불티가 튄다
  dust: {
    reach: 220,
    back(p, c) { cover(p, c, RAMP.dust, 3); },
    front(p, c) {
      const rand = dice(c.seed + 9);
      for (let i = 0; i < 26; i++) { // 가루 사이에서 반짝 타는 불티
        const wait = rand() * 420, a = c.a - wait, X = c.x + (rand() - 0.5) * 780, Y = c.y + 20 + rand() * 210;
        if (a >= 0 && a < 160) orb(p, X, Y - a * 0.12, [9, 13, 9, 6][flick(a, STEP)], RAMP.fire, { power: [1.2, 1.05, 0.8, 0.6][flick(a, STEP)], rough: 0.4, seed: i });
      }
    },
    hit(p, c, x) {
      if (x.age < 460) puffs(p, billow(x.X, x.Y + 24, x.age / 460, { n: 10, far: 92, r: 27, flat: 0.6, seed: x.seed, rise: 30 }), RAMP.dust, { gone: clamp01((x.age - 130) / 330), t: x.age, seed: x.seed });
      for (let i = 0; i < 3; i++) blast(p, x.X + [-34, 30, 4][i], x.Y + [-10, 8, 40][i], x.age - 60 - i * 90, 26, RAMP.fire, { life: 200, seed: x.seed + i });
    },
  },
  // 연기가 피어올라 몸을 감춘다
  smoke: {
    reach: 120,
    windup(p, c) { puffs(p, billow(c.x, FEET, c.u * 0.4, { n: 7, far: 110, r: 26, flat: 0.2, seed: 6, rise: 20 }), RAMP.fog, { t: c.t, seed: 6 }); },
    back(p, c) { const q = c.a / 760; if (q < 1) puffs(p, billow(c.x, c.y + 26, q, { n: 14, far: 270, r: 58, flat: 0.34, from: Math.PI, to: TAU, seed: 7, rise: 56 }), RAMP.fog.slice(0, 4), { gone: clamp01((q - 0.45) / 0.55), t: c.a, seed: 7 }); },
    front(p, c) {
      const q = c.a / 760;
      if (q < 1) puffs(p, billow(c.x, FEET, q, { n: 15, far: 290, r: 50, flat: 0.14, seed: 8, rise: 46 }), RAMP.fog, { gone: clamp01((q - 0.4) / 0.6), t: c.a, seed: 8 });
      if (c.a < 160) flare(p, c.x, FEET - 10, 90 * (1 - c.a / 220), RAMP.gold, 0.4, 1 - c.a / 200);
    },
  },
  // 도화선에 불이 붙어 불꽃이 치솟는다
  ignite: {
    reach: 120,
    front(p, c) {
      const x = c.x + 22, y = c.y - 58, live = clamp01((640 - c.a) / 160);
      if (c.a >= 640) return;
      orb(p, x, y, 30 * live * (0.8 + 0.2 * Math.sin(c.a / 26)), RAMP.fire, { power: 1.15, rough: 0.5, t: c.a * 3, seed: 2 });
      for (let k = 0; k < 6; k++) chips(p, x, y, c.a - k * 80, RAMP.fire, { n: 12, far: 110, dir: -Math.PI / 2, spread: 2.3, drop: 150, life: 340, seed: c.seed + k * 5, flat: 1 });
      if (c.a < STEP * 4) flare(p, x, y, [70, 104, 80, 50][flick(c.a, STEP)], RAMP.fire, 0.3, [1.3, 1.1, 0.8, 0.5][flick(c.a, STEP)]);
      for (const wait of [0, 160]) { const q = (c.a - wait) / 360; if (q > 0 && q < 1) ring(p, c.x, FEET, 60 + 150 * easeOut(q, 2), RAMP.fire, { flat: 0.2, thick: 0.24, power: 1.1 * (1 - q) }); }
      const q = c.a / 640; puffs(p, [0, 1, 2, 3].map(i => { const k = (q * 1.6 + i / 4) % 1; return { x: x + Math.sin(k * 5 + i) * 14, y: y - 20 - 74 * k, r: (8 + 14 * k) * live }; }), RAMP.fog, { gone: 0.25, t: c.a, seed: 4 });
    },
  },
  // 폭탄이 터진다
  boom: {
    reach: 160,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 300, RAMP.fire, c.seed); orb(p, c.x, c.y, 60 + 60 * c.u, RAMP.fire, { power: 0.5 * c.u, rough: 0.6, t: c.t * 2 }); },
    front(p, c) { cataclysm(p, c.x, c.y + 6, c.a, 250, RAMP.fire, { life: 760, seed: c.seed }); },
    hit(p, c, x) { blast(p, x.X, x.Y - 14, x.age - 100, 46, RAMP.smoke, { life: 360, seed: x.seed + 2, rise: 40 }); blast(p, x.X, x.Y, x.age, 78, RAMP.fire, { life: 380, seed: x.seed, rise: 20 }); chips(p, x.X, x.Y, x.age, RAMP.fire, { n: 18, far: 120, drop: -50, seed: x.seed }); },
  },

  // ── 독버섯 ──
  // 갓 밑에서 포자가 뿜어져 나와 흔들리며 내려앉는다
  spore: {
    reach: 280,
    front(p, c) { spores(p, c, 40, c.targets); if (c.a < 420) puffs(p, billow(c.x, c.y - 4, c.a / 420, { n: 12, far: 190, r: 30, flat: 0.45, seed: 3 }), RAMP.poison, { alpha: 0.9, gone: clamp01((c.a - 100) / 320), t: c.a, seed: 3 }); },
    hit(p, c, x) { sick(p, x, RAMP.poison); },
  },
  // 갓이 통째로 터진다
  burst: {
    reach: 200,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 260, RAMP.poison, c.seed); },
    back(p, c) { if (c.a < 420) ring(p, c.x, FEET, 90 + 380 * easeOut(c.a / 420, 2), RAMP.poison, { flat: 0.22, thick: 0.3, power: 1.2 * (1 - c.a / 420), half: -1 }); },
    front(p, c) {
      if (c.a < 420) ring(p, c.x, FEET, 90 + 380 * easeOut(c.a / 420, 2), RAMP.poison, { flat: 0.22, thick: 0.3, power: 1.2 * (1 - c.a / 420), half: 1 });
      puffs(p, billow(c.x, c.y + 6, c.a / 620, { n: 18, far: 330, r: 48, flat: 0.42, seed: 9, rise: 26 }), RAMP.poison, { gone: clamp01((c.a - 180) / 440), t: c.a, seed: 9 });
      blast(p, c.x, c.y, c.a, 170, RAMP.lime, { life: 340, seed: c.seed });
      spores(p, c, 56, c.targets);
      chips(p, c.x, c.y, c.a, RAMP.lime, { n: 30, far: 330, drop: 120, life: 560, seed: c.seed, size: 3 });
    },
    hit(p, c, x) { blast(p, x.X, x.Y, x.age, 66, RAMP.lime, { life: 260, seed: x.seed }); sick(p, x, RAMP.poison); chips(p, x.X, x.Y, x.age, RAMP.lime, { n: 16, far: 110, drop: 60, seed: x.seed }); },
  },
  // 도는 소용돌이가 맞는 사람에게 옮겨 붙는다
  hypno: {
    reach: 300,
    windup(p, c) { swirl(p, c.x, c.y, 60 + 110 * c.u, c.t / 260, [RAMP.poison, RAMP.mint], { flat: 0.72, power: 0.8 * c.u }); },
    back(p, c) { const out = clamp01((560 - c.a) / 200); swirl(p, c.x, c.y, 170 + 60 * easeOut(c.a / 300, 2), c.t / 180, [RAMP.poison, RAMP.mint], { flat: 0.6, power: 1.05 * out }); },
    front(p, c) {
      for (const x of c.targets) for (let i = 0; i < 5; i++) { const q = (c.a + STEP / 2 - i * 42) / (x.w - 60); if (q > 0 && q < 1) { const [X, Y] = throwTo(c, x, q, 30); ring(p, X, Y, 20 + 30 * q, i % 2 ? RAMP.mint : RAMP.poison, { flat: 0.6, thick: 0.34, power: 1.1 }); } }
    },
    hit(p, c, x) { const k = easeOut((x.age + STEP) / 160, 2), out = clamp01((540 - x.age) / 220); swirl(p, x.X, x.Y - 4, 84 * k, c.t / 150, [RAMP.poison, RAMP.mint], { arms: 4, power: 1.1 * out }); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + x.age / 300; if (out > 0) plus(p, x.X + Math.cos(a) * 96, x.Y + Math.sin(a) * 74, out > 0.5 ? 2 : 1, RAMP.mint[3]); } },
  },
  // 파티에게서 독기를 빨아들인다
  absorb: {
    reach: 260,
    front(p, c) {
      const rand = dice(c.seed * 3 + 1);
      c.party.forEach((x, n) => { for (let i = 0; i < 7; i++) { // 카드에서 몬스터로 감겨 드는 줄기
        const wait = i * 46 + n * 14, bend = (rand() - 0.5) * 190, ramp = (i + n) % 2 ? RAMP.lime : RAMP.poison, q = (c.a + 40 - wait) / 260;
        if (q <= 0 || q >= 1) continue;
        const at = r => { const k = smooth(r); return [x.X + (c.x - x.X) * k + Math.sin(r * Math.PI) * bend, x.Y + (c.y - x.Y) * k]; };
        for (let k = 5; k >= 0; k--) { const r = q - k * 0.045; if (r > 0) orb(p, ...at(r), 14 - k * 1.9, ramp, { power: 1.05 - k * 0.13 }); }
      } });
      if (c.a > c.w) regrow(p, c, c.a - c.w, RAMP.lime, 1);
    },
    back(p, c) { if (c.a > c.w) regrow(p, c, c.a - c.w, RAMP.lime, -1); },
  },

  // ── 아이스 큐브 ──
  // 입에서 찬 바람이 쏟아져 카드를 덮는다
  frost: {
    reach: 220,
    windup(p, c) { inhale(p, c.x, c.y + 24, c.u * 1.1, 200, RAMP.ice, c.seed); orb(p, c.x, c.y + 26, 8 + 20 * c.u, RAMP.ice, { power: 1.1, rough: 0.3, t: c.t * 2 }); },
    front(p, c) { breath(p, c, RAMP.ice); const rand = dice(c.seed + 4); for (let i = 0; i < 18; i++) { const wait = rand() * 380, q = (c.a - wait) / 380, s = (rand() - 0.5) * 2, far = 0.5 + rand() * 0.5; if (q > 0 && q < 1) plus(p, c.x + s * 460 * q * far + Math.sin(q * 8 + i) * 14, c.y + 30 + 330 * q * far, i % 3 ? 1 : 2, RAMP.ice[i % 3 ? 3 : 4]); } },
    hit(p, c, x) { rime(p, x.col, x.age, x.seed); chips(p, x.X, x.Y, x.age, RAMP.ice, { n: 14, far: 100, drop: 40, seed: x.seed }); },
  },
  // 하늘에서 얼음덩이가 비스듬히 내리꽂힌다
  icefall: {
    reach: 300,
    windup(p, c) { const rand = dice(6); for (let i = 0; i < 9; i++) { const X = 90 + i * 90, k = clamp01(c.u * 1.6 - rand() * 0.6); shard(p, X, BOX.y0 - 6, Math.PI / 2 + 0.12, 46 * k, 14, RAMP.ice, 0.9); } },
    front(p, c) {
      const rand = dice(c.seed + 2);
      for (let i = 0; i < 8; i++) { // 몬스터 둘레에 떨어지는 덩이
        const X = 70 + i * 108 + (rand() - 0.5) * 40, wait = rand() * 200, Y = BOX.y1 - 14 - rand() * 26, a = c.a - wait, len = 74 + rand() * 44;
        if (Math.abs(X - c.x) > 70) spike(p, X, Y, a, 200, len, c.seed + i);
      }
      for (const x of c.targets) spike(p, x.X, x.Y + 34, c.a, c.w + 24 * Math.abs(x.i - 1.5), 150, c.seed + 20 + x.i);
    },
    hit(p, c, x) {
      if (x.age < STEP * 4) flare(p, x.X, x.Y + 10, [66, 92, 66, 40][flick(x.age, STEP)], RAMP.ice, 0.2, [1.2, 1, 0.7, 0.4][flick(x.age, STEP)]);
      rime(p, x.col, x.age, x.seed, RAMP.ice, 1.3);
      if (x.age < 300) ring(p, x.X, x.Y + 60, 40 + 60 * easeOut(x.age / 300, 2), RAMP.ice, { flat: 0.3, thick: 0.3, power: 1 - x.age / 300 });
    },
  },

  // ── 원숭이 대장 ──
  // 바나나 껍질을 휘리릭 던진다
  peel: {
    reach: 320,
    front(p, c) {
      const rand = dice(c.seed + 1);
      for (const x of c.targets) for (let i = 0; i < 2; i++) {
        const q = (c.a + STEP / 2 - i * 60) / (x.w - i * 60), up = 90 + rand() * 60, spin = rand() < 0.5 ? -1 : 1;
        if (q > 0 && q < 1) { const at = r => throwTo(c, { X: x.X + (i ? 30 : -16), Y: x.Y + (i ? 30 : 0) }, r, up), [X, Y] = at(q); for (let k = 3; k > 0; k--) if (q - k * 0.05 > 0) orb(p, ...at(q - k * 0.05), 10 - k * 2, RAMP.gold, { power: 0.6 - k * 0.12 }); weapon(p, kit.peel, X, Y, { px: 8, turn: spin * q * 13 }); }
      }
      if (c.a < 160) for (let i = 0; i < 10; i++) { const a = i / 10 * TAU, d = 80 + 60 * easeOut(c.a / 160, 2); ray(p, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d * 0.7, c.x + Math.cos(a) * (d + 30), c.y + Math.sin(a) * (d + 30) * 0.7, RAMP.gold, { w0: 6, w1: 2, power: 1.1 - c.a / 180 }); }
    },
    hit(p, c, x) { // 철퍼덕 붙었다가 미끄러진다
      const q = x.age / 520, slide = smooth((x.age - 160) / 300);
      if (q < 1) for (const [dx, dy, s] of [[-16, 0, -1], [30, 30, 1]]) weapon(p, kit.peel, x.X + dx + s * 26 * slide, x.Y + dy + 34 * slide, { px: 9, sx: x.age < 80 ? 1.35 : 1, sy: x.age < 80 ? 0.6 : 1, turn: s * 0.5 * slide, melt: clamp01((x.age - 360) / 160), seed: x.seed });
      if (x.age < 160) flare(p, x.X, x.Y, 52 * (1 - x.age / 260), RAMP.gold, 0.4, 1 - x.age / 200);
      chips(p, x.X, x.Y, x.age, RAMP.gold, { n: 14, far: 90, drop: 100, seed: x.seed });
    },
  },
  // 돌아선 엉덩이에서 뿜은 가스가 뭉게뭉게 파티를 덮는다
  fart: {
    reach: 260,
    front(p, c) {
      cover(p, c, RAMP.gas, 5);
      if (c.a < 280) for (const [a, L] of [[2.7, 74], [0.44, 74], [2.2, 60], [0.94, 60], [Math.PI / 2, 52]]) { const d = 52 + 50 * easeOut(c.a / 200, 2); ray(p, c.x + Math.cos(a) * d, c.y + 20 + Math.sin(a) * d, c.x + Math.cos(a) * (d + L), c.y + 20 + Math.sin(a) * (d + L), RAMP.gas, { w0: 11, w1: 3, power: 1.25, fade: clamp01((c.a - 100) / 180) }); }
    },
    hit(p, c, x) {
      const q = x.age / 560;
      if (q < 1) puffs(p, billow(x.X, CARD.y + 150, q, { n: 11, far: 92, r: 32, flat: 0.6, seed: x.seed, rise: 60 }), RAMP.gas, { alpha: 0.92, gone: clamp01((q - 0.35) / 0.65), t: x.age, seed: x.seed });
      for (let i = 0; i < 3; i++) { const k = (x.age - i * 70) / 420; if (k > 0 && k < 1) for (let j = 0; j < 9; j++) { const s = k - j * 0.035; if (s > 0) cell(p, Math.floor((x.X + (i - 1) * 46 + Math.sin(s * 14 + i) * 9) / CELL), Math.floor((x.Y + 40 - 120 * s) / CELL), RAMP.gas[k > 0.7 ? 2 : 4]); } } // 피어오르는 냄새
    },
  },
  // 부하가 펑 하고 나타난다
  summon: {
    reach: 120,
    windup(p, c) { ART.wail.windup(p, c); },
    front(p, c) {
      for (let i = 0; i < 3; i++) { const q = (c.a - i * 90) / 420; if (q > 0 && q < 1) wave(p, c.x, c.y + 12, 60 + 320 * easeOut(q, 1.6), RAMP.gold, { teeth: 22, amp: 0.045, flat: 0.55, thick: 0.12, power: 1.1 * (1 - q) }); }
      for (const [X, Y] of c.minions) { const a = c.a - 60, q = a / 460; if (a >= 0 && q < 1) { puffs(p, billow(X, Y + 10, q, { n: 10, far: 74, r: 30, flat: 0.7, seed: X, rise: 24 }), RAMP.dust, { gone: clamp01((q - 0.3) / 0.7), t: a, seed: 5 }); if (a < 160) flare(p, X, Y, 80 * (1 - a / 240), RAMP.gold, 0.4, 1.1 - a / 180); chips(p, X, Y, a, RAMP.gold, { n: 14, far: 100, drop: 60, seed: X }); } }
    },
  },

  // ── 흉성 ──
  // 용뢰를 두른 몸으로 부딪친다
  thump: {
    hit(p, c, x) {
      if (x.age < 420) { crackle(p, x.X, x.Y, x.age, 118 * easeOut((x.age + 60) / 200, 2), RAMP.dragon, x.age < 200 ? 6 : 3, 10 - x.age / 60, x.seed); ring(p, x.X, x.Y, 30 + 84 * easeOut(x.age / 420, 2), RAMP.dragon, { flat: 0.8, thick: 0.2, power: 1.1 * (1 - x.age / 420) }); }
      chips(p, x.X, x.Y, x.age, RAMP.dragon, { n: 22, far: 130, drop: 60, seed: x.seed, size: 3 });
    },
  },
  // 용뢰가 카드에서 카드로 이어진다
  chain: {
    reach: 140,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 260, RAMP.dragon, c.seed); crackle(p, c.x, c.y, c.t, 60 + 60 * c.u, RAMP.dragon, 3, 7, 2); },
    front(p, c) {
      const list = c.targets, live = 1 - clamp01((c.a - 300) / 260), f = flick(c.a);
      if (!list.length || live <= 0) return;
      const near = list.reduce((a, b) => (Math.abs(b.X - c.x) < Math.abs(a.X - c.x) ? b : a)), go = clamp01((c.a + STEP) / 100), [ex, ey] = throwTo(c, near, go, 0);
      bolt(p, jagged(c.x, c.y + 20, ex, ey, c.seed + f * 3, 30, 6), RAMP.dragon, 14 * live, 1.3 * live);
      bolt(p, jagged(c.x, c.y + 20, ex, ey, c.seed + f * 3 + 50, 44, 6), RAMP.dragon, 7 * live, 1.1 * live);
      const line = [...list].sort((a, b) => a.X - b.X);
      for (let i = 1; i < line.length; i++) { const from = line[i - 1], to = line[i], late = 60 + 30 * Math.min(Math.abs(from.i - near.i), Math.abs(to.i - near.i)); if (c.a >= late) for (const [amp, w] of [[24, 15], [38, 7]]) bolt(p, jagged(from.X, from.Y, to.X, to.Y, c.seed + i * 11 + f * 5 + w, amp, 7), RAMP.dragon, w * live, 1.2 * live); }
    },
    hit(p, c, x) { if (x.age < 460) crackle(p, x.X, x.Y, x.age, 92, RAMP.dragon, x.age < 240 ? 3 : 2, 8, x.seed); if (x.age < STEP * 4) flare(p, x.X, x.Y, [54, 76, 56, 34][flick(x.age, STEP)], RAMP.dragon, 0.4, [1.2, 1, 0.7, 0.4][flick(x.age, STEP)]); chips(p, x.X, x.Y, x.age, RAMP.dragon, { n: 14, far: 100, drop: 50, seed: x.seed }); },
  },
  // 검붉은 기운이 바닥을 타고 밀려와 카드를 잠식한다
  erode: {
    reach: 300,
    windup(p, c) { puffs(p, billow(c.x, FEET, c.u * 0.45, { n: 9, far: 150, r: 30, flat: 0.2, seed: 6 }), RAMP.miasma, { t: c.t, seed: 6 }); },
    front(p, c) {
      cover(p, c, RAMP.miasma, 5);
      const q = c.a / (c.w + 200), R = 420 * easeOut(q, 2.2);
      if (q < 1) for (let i = 0; i < 6; i++) { const f = flick(c.a + i * 31) * 5 + i, X = c.x + (i - 2.5) / 2.5 * R * 0.9 + (hash(f, i, 1) - 0.5) * 50, Y = FEET + 6 + hash(f, i, 2) * 50, L = 46 + 50 * hash(f, i, 3), s = hash(f, i, 4) < 0.5 ? -1 : 1; bolt(p, jagged(X - s * L, Y - 10, X + s * L, Y + 14, f, 13, 6), RAMP.dragon, 7, 1.05); } // 구름 속에서 번쩍이는 용뢰
    },
    hit(p, c, x) { const rand = dice(x.seed); for (let i = 0; i < 9; i++) { const X = x.X + (rand() - 0.5) * 170, k = (x.age - rand() * 240) / 360, h = 60 + rand() * 60; if (k > 0 && k < 1) blaze(p, X, CARD.y + CARD.h - 4, 15, h * Math.sin(k * Math.PI) + 8, x.age * 2 + i * 90, 0.95, RAMP.dragon, i); } },
  },
  // 붉은 벼락이 카드에 내리꽂힌다
  lightning: {
    reach: 200,
    windup(p, c) { for (const x of c.targets) { dots(p, x.X - 40, 0, x.X + 40, CARD.y + 180, RAMP.dragon, (X, Y) => { const d = Math.abs(X - x.X) / (30 * (1 - 0.8 * c.u) + 3); return d > 1 ? 0 : (0.55 * c.u) * (1 - d * 0.6); }, 0.75); ring(p, x.X, CARD.y + 178, 100 - 60 * c.u, RAMP.dragon, { flat: 0.24, thick: 0.24, power: 0.9 * c.u }); } }, // 떨어질 자리를 겨눈다
    front(p, c) {
      for (const x of c.targets) {
        const a = c.a - c.w + 60;
        if (a < 0) { ray(p, x.X, -20, x.X, CARD.y + 176, RAMP.dragon, { w0: 5, w1: 5, power: 0.9 }); continue; }
        if (a >= 480) continue;
        const f = flick(a), power = [1.4, 1.1, 1.3, 0.9, 0.7, 0.45][f] ?? 0.4, top = x.X + (dice(c.seed)() - 0.5) * 120, pts = jagged(top, -30, x.X, CARD.y + 176, c.seed + f * 9, 38, 11);
        if (a < 200) pillar(p, x.X, 0, CARD.y + 182, 64 * (1 - a / 240), RAMP.dragon.slice(0, 4), 0.75, f);
        bolt(p, pts, RAMP.dragon, 34 * power, 1.3);
        for (const [i, side] of [[2, -1], [4, 1], [6, -1], [8, 1]]) bolt(p, jagged(pts[i][0], pts[i][1], pts[i][0] + side * (70 + 20 * (i % 3)), pts[i][1] + 66, c.seed + i + f * 3, 16, 5), RAMP.dragon, 11 * power, 1.05);
      }
    },
    hit(p, c, x) {
      for (const wait of [0, 100]) { const q = (x.age - wait) / 360; if (q > 0 && q < 1) ring(p, x.X, CARD.y + 178, 40 + 150 * easeOut(q, 2), RAMP.dragon, { flat: 0.26, thick: 0.3, power: 1.2 * (1 - q) }); }
      if (x.age < STEP * 5) flare(p, x.X, CARD.y + 150, [90, 130, 110, 80, 50][flick(x.age, STEP)], RAMP.dragon, 0, [1.3, 1.1, 0.9, 0.6, 0.4][flick(x.age, STEP)]);
      chips(p, x.X, CARD.y + 170, x.age, RAMP.dragon, { n: 30, far: 190, dir: -Math.PI / 2, spread: 2.8, drop: 190, life: 560, seed: x.seed, size: 3 });
      if (x.age > 160 && x.age < 480) crackle(p, x.X, x.Y, x.age, 90, RAMP.dragon, 3, 7, x.seed);
    },
  },
  // 억눌렀던 용기를 터뜨려 온몸이 타오른다
  release: {
    reach: 120,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 260, RAMP.dragon, c.seed); },
    back(p, c) {
      const live = 1 - smooth((c.a - 380) / 320), up = easeOut((c.a + STEP) / 160, 2);
      if (live <= 0) return;
      for (const [dx, w, h] of [[-92, 40, 120], [92, 40, 120], [0, 104, 214]]) blaze(p, c.x + dx, FEET + 12, w, h * up, c.a * 1.6 + dx, 1.15 * live, RAMP.dragon, dx + 7);
    },
    front(p, c) {
      if (c.a < STEP * 5) flare(p, c.x, c.y, [110, 170, 140, 100, 60][flick(c.a, STEP)], RAMP.dragon, 0, [1.4, 1.1, 0.8, 0.5, 0.35][flick(c.a, STEP)]);
      for (const wait of [0, 120, 240]) { const q = (c.a - wait) / 400; if (q > 0 && q < 1) ring(p, c.x, FEET + 4, 70 + 330 * easeOut(q, 2), RAMP.dragon, { flat: 0.22, thick: 0.22, power: 1.2 * (1 - q) }); }
      if (c.a < 560) crackle(p, c.x, c.y, c.a, 150, RAMP.dragon, c.a < 320 ? 6 : 3, 10, c.seed);
      chips(p, c.x, c.y, c.a, RAMP.dragon, { n: 34, far: 300, drop: -90, life: 640, seed: c.seed, size: 3 });
    },
  },
  // 사방의 용뢰가 몸으로 모여든다
  recharge: {
    reach: 160,
    windup(p, c) { inhale(p, c.x, c.y, c.u * 1.1, 260, RAMP.dragon, c.seed); },
    back(p, c) { const live = 1 - smooth((c.a - 360) / 260); orb(p, c.x, c.y, 118, RAMP.dragon, { power: 0.85 * live * (0.85 + 0.15 * Math.sin(c.a / 40)), rough: 0.5, t: c.a * 2 }); },
    front(p, c) {
      const live = 1 - clamp01((c.a - 360) / 240);
      if (live > 0) for (let i = 0; i < 6; i++) { const f = flick(c.a + i * 23), a = i / 6 * TAU + dice(f + i)() * 0.8, R = 330; bolt(p, jagged(c.x + Math.cos(a) * R, c.y + Math.sin(a) * R * 0.42, c.x + Math.cos(a) * 46, c.y + Math.sin(a) * 38, f * 9 + i, 26, 7), RAMP.dragon, 9 * live, 1.1 * live); }
      inhale(p, c.x, c.y, (c.a % 300) / 300 * 1.1, 260, RAMP.dragon, c.seed + flick(c.a, 300));
      if (c.a > 300) { const q = (c.a - 300) / 320; if (q < 1) ring(p, c.x, c.y, 60 + 130 * easeOut(q, 2), RAMP.dragon, { flat: 0.7, thick: 0.18, power: 1.1 * (1 - q) }); }
    },
  },
};

// ── 알바트리온 ── 입에 기운을 모은다(뿜은 뒤의 장면은 턴연출.js 의 engulf)
for (const [art, el] of Object.entries(ELEMENT)) ART[art] = {
  windup(p, c) {
    for (const lag of [0, 0.5]) inhale(p, c.x, c.y + 8, (c.u * 1.3 + lag) % 1.1, 300, RAMP[el], c.seed + lag * 8);
    orb(p, c.x, c.y + 8, 10 + 34 * c.u, RAMP[el], { power: 1.2 * smooth(c.u * 2), rough: 0.45, t: c.t * 2 });
  },
};

// ── 블랙월 ── 모든 것이 네모난 조각과 곧은 선으로 움직인다
// 네모난 파동. 몇 줄은 빠져서 화면이 깨진 것처럼 보인다
function boxring(p, x, y, R, ramp, f, { flat = 0.7, thick = 0.14, power = 1 } = {}) {
  if (power <= 0 || R < CELL) return;
  dots(p, x - R, y - R * flat, x + R, y + R * flat, ramp, (X, Y) => {
    const r = Math.max(Math.abs(X - x), Math.abs(Y - y) / flat) / R;
    return r > 1 || hash(Math.floor(Y / 8), f, 7) < 0.2 ? 0 : power * (1 - (1 - r) / thick);
  });
}
// 조준 괄호: 네 모서리만 남은 네모
function bracket(p, x, y, R, ramp, power = 1) {
  dots(p, x - R, y - R, x + R, y + R, ramp, (X, Y) => { const a = Math.abs(X - x) / R, b = Math.abs(Y - y) / R; return Math.max(a, b) > 1 || Math.max(a, b) < 1 - 9 / R || Math.min(a, b) < 0.55 ? 0 : power; });
}
// 쏟아지는 코드. 줄마다 머리가 밝고 꼬리로 갈수록 드문드문해진다
function code(p, x0, y0, x1, y1, t, n, power, seed = 1) {
  if (power <= 0) return;
  for (let i = 0; i < n; i++) {
    const gx = Math.floor((x0 + (x1 - x0) * hash(i, seed, 1)) / CELL), ramp = hash(i, seed, 2) < 0.22 ? RAMP.cyan : RAMP.void, L = 8 + Math.floor(hash(i, seed, 3) * 12), H1 = (y1 - y0) / CELL + L * 2, head = Math.floor((t / (26 + 26 * hash(i, seed, 4)) + hash(i, seed, 5) * H1) % H1);
    for (let k = 0; k < L; k++) for (let w = 0; w < 2; w++) {
      const gy = Math.floor(y0 / CELL) + (head - k) * 2, lit = hash(gx + w, gy, seed + Math.floor(t / 160));
      if (gy * CELL >= y0 && gy * CELL < y1 && lit > 0.4 + 0.4 * k / L && hash(i, k, 9) < power * 1.3) cell(p, gx + w, gy, ramp[k === 0 ? 4 : k < 3 ? 3 : k < L * 0.6 ? 2 : 1]);
    }
  }
}
// 옆으로 튀는 네모 조각
const debris = (p, x, y, age, seed, n = 18, far = 150) => { chips(p, x, y, age, RAMP.void, { n, far, flat: 0.4, drop: 16, seed, size: 4 }); chips(p, x, y, age, RAMP.cyan, { n: n >> 1, far: far * 0.8, flat: 0.4, drop: 10, seed: seed + 1, size: 3 }); };
// 눈에서 카드까지 이어지는 곧은 광선
const beam = (p, c, x, w, fade, power = 1.3) => ray(p, c.x, c.y, x.X, x.Y, RAMP.void, { w0: w * 0.6, w1: w, power, fade });
const eye = (p, c, size = 1) => { if (c.a < STEP * 5) flare(p, c.x, c.y, [90, 140, 116, 80, 46][flick(c.a, STEP)] * size, RAMP.void, 0, [1.4, 1.1, 0.85, 0.6, 0.4][flick(c.a, STEP)]); };
const closing = (p, c) => { for (let i = 0; i < 3; i++) { const q = (c.u * 1.5 + i / 3) % 1; boxring(p, c.x, c.y, 60 + 210 * (1 - q), RAMP.void, flick(c.t), { power: 0.8 * q * c.u, thick: 0.1 }); } };
Object.assign(ART, {
  // 데이터 덩어리가 카드로 쏟아져 박힌다
  crash: {
    reach: 240,
    windup: closing,
    front(p, c) {
      eye(p, c);
      for (const x of c.targets) for (let i = 0; i < 7; i++) {
        const wait = i * 16, q = (c.a + STEP - wait) / (x.w - wait), dx = (hash(i, x.i, 3) - 0.5) * 130, dy = (hash(i, x.i, 4) - 0.5) * 110, ramp = i % 3 ? RAMP.void : RAMP.cyan, w = 2 + Math.floor(hash(i, x.i, 5) * 4);
        if (q <= 0 || q >= 1) continue;
        for (let k = 0; k < 4; k++) { const r = q - k * 0.07; if (r > 0) { const X = c.x + (x.X + dx - c.x) * r, Y = c.y + (x.Y + dy - c.y) * r ** 1.3; for (let v = 0; v < 2; v++) for (let u = 0; u < w; u++) cell(p, Math.floor(X / 12) * 3 + u, Math.floor(Y / 8) * 2 + v, ramp[3 - k + (k ? 0 : 1)]); } }
      }
    },
    hit(p, c, x) { if (x.age < 300) boxring(p, x.X, x.Y, 40 + 74 * easeOut(x.age / 300, 2), RAMP.void, flick(x.age, STEP), { flat: 0.9, power: 1.2 * (1 - x.age / 300) }); debris(p, x.X, x.Y, x.age, x.seed); },
  },
  // 눈이 달아오르며 네모난 파동과 코드가 치솟는다
  overclock: {
    reach: 120,
    windup(p, c) { closing(p, c); inhale(p, c.x, c.y, c.u * 1.1, 260, RAMP.void, c.seed); },
    front(p, c) {
      const live = 1 - smooth((c.a - 420) / 240);
      code(p, c.x - 300, BOX.y0, c.x + 300, BOX.y1, -c.a + 4000, 34, live, c.seed);
      for (let i = 0; i < 4; i++) { const q = (c.a - i * 110) / 380; if (q > 0 && q < 1) boxring(p, c.x, c.y, 50 + 300 * easeOut(q, 1.8), i % 2 ? RAMP.cyan : RAMP.void, flick(c.a, STEP) + i, { flat: 0.42, power: 1.25 * (1 - q) }); }
      if (c.a < 600) crackle(p, c.x, c.y, c.a, 150, RAMP.void, c.a < 340 ? 5 : 3, 9, c.seed);
      eye(p, c, 1.2);
      debris(p, c.x, c.y, c.a, c.seed, 26, 330);
    },
  },
  // 조준선이 좁혀지다가 굵은 광선이 꿰뚫는다
  deadeye: {
    reach: 280,
    windup(p, c) { closing(p, c); for (const x of c.targets) { bracket(p, x.X, x.Y, 170 - 70 * smooth(c.u), RAMP.void, 0.5 + 0.4 * c.u); if (flick(c.t, STEP) % 3) beam(p, c, x, 3, 0, 0.55); } },
    front(p, c) {
      for (const x of c.targets) {
        const k = clamp01(c.a / (x.w - 80)), a = c.a - x.w + 60;
        if (a < 0) { beam(p, c, x, 4 + 3 * k, 0, 0.7 + 0.2 * (flick(c.a, STEP) % 2)); bracket(p, x.X, x.Y, 100 - 46 * smooth(k), RAMP.void, 1); orb(p, c.x, c.y, 16 + 26 * k, RAMP.void, { power: 1.2, rough: 0.3, t: c.a * 3 }); } else if (a < 340) { beam(p, c, x, 34 * (1 - a / 420), clamp01((a - 120) / 220), 1.5); if (a < STEP * 4) flare(p, c.x, c.y, 120 - a * 0.4, RAMP.void, 0, 1.2 - a / 200); }
      }
    },
    hit(p, c, x) {
      if (x.age < STEP * 5) flare(p, x.X, x.Y, [90, 132, 110, 80, 46][flick(x.age, STEP)], RAMP.void, 0, [1.4, 1.1, 0.85, 0.6, 0.4][flick(x.age, STEP)]);
      for (const wait of [0, 90]) { const q = (x.age - wait) / 320; if (q > 0 && q < 1) boxring(p, x.X, x.Y, 36 + 110 * easeOut(q, 2), wait ? RAMP.cyan : RAMP.void, flick(x.age, STEP), { flat: 0.9, power: 1.2 * (1 - q) }); }
      debris(p, x.X, x.Y, x.age, x.seed, 26, 190);
    },
  },
  // 붉은 선이 카드를 훑고, 약점마다 조준 괄호가 채워진다
  vuln: {
    reach: 160,
    windup: closing,
    front(p, c) {
      const q = c.a / 440, live = 1 - smooth((c.a - 440) / 200);
      code(p, c.x - 250, BOX.y0, c.x + 250, BOX.y1, c.a + 900, 30, live, c.seed);
      if (c.a < STEP * 5) eye(p, c, 0.9);
      if (q < 1) { const y = BOX.y0 + (H - 20 - BOX.y0) * smooth(q); dots(p, 0, y - 90, W, y + 5, RAMP.void, (X, Y) => (Y > y - 5 ? 1.1 : 0.5 * (1 - (y - Y) / 90) ** 2 + 0.25 * (hash(Math.floor(X / 12), Math.floor(Y / 8), 3) - 0.6))); }
      for (const x of c.party) { const a = c.a - 200 - x.col * 40, k = clamp01(a / 160); if (a > 0 && a < 340) { bracket(p, x.X, x.Y, 100 - 48 * easeOut(k, 2), RAMP.void, a > 240 && flick(a, STEP) % 2 ? 0 : 1); if (a >= 160 && a < 280) boxring(p, x.X, x.Y, 52 + 50 * (a - 160) / 120, RAMP.cyan, 1, { flat: 1, power: 1 - (a - 160) / 130 }); } }
    },
  },
  // 붉은 칼금이 엇갈려 그어지고 카드가 조각조각 흘러내린다
  killnine: {
    reach: 200,
    windup(p, c) { closing(p, c); for (const x of c.targets) bracket(p, x.X, x.Y, 130 - 60 * smooth(c.u), RAMP.void, 0.5 + 0.5 * c.u); },
    front(p, c) { eye(p, c); for (const x of c.targets) if (c.a < x.w) { bracket(p, x.X, x.Y, 70, RAMP.void, flick(c.a, STEP) % 2 ? 1 : 0.4); beam(p, c, x, 5, 0, 0.8); } },
    hit(p, c, x) {
      for (const [s, wait] of [[1, 0], [-1, 70]]) { const a = x.age - wait, k = easeOut((a + STEP) / 90, 2); if (a >= 0 && a < 420) ray(p, x.X - s * 104, x.Y - 100, x.X - s * 104 + s * 208 * k, x.Y - 100 + 230 * k, RAMP.void, { w0: 5, w1: 13, power: 1.4, fade: clamp01((a - 160) / 260), seed: x.seed }); }
      if (x.age > 90) code(p, x.X - 92, x.Y - 60, x.X + 92, CARD.y + CARD.h - 6, x.age * 1.5, 22, 1 - smooth((x.age - 260) / 240), x.seed);
      debris(p, x.X, x.Y, x.age - 70, x.seed, 26, 170);
    },
  },
  // 장벽이 열려 온 화면에 파동과 코드가 쏟아진다
  gateway: {
    reach: 200,
    windup(p, c) { closing(p, c); for (const lag of [0, 0.5]) inhale(p, c.x, c.y, (c.u * 1.4 + lag) % 1.1, 420, RAMP.void, c.seed + lag * 8); orb(p, c.x, c.y, 20 + 50 * c.u, RAMP.void, { power: c.u, rough: 0.5, t: c.t * 2 }); },
    front(p, c) {
      code(p, 0, 0, W, H, c.a + 2000, 60, 1 - smooth((c.a - 480) / 240), c.seed);
      for (let i = 0; i < 5; i++) { const q = (c.a - i * 90) / 460; if (q > 0 && q < 1) boxring(p, c.x, c.y, 60 + 560 * easeOut(q, 1.7), i % 2 ? RAMP.cyan : RAMP.void, flick(c.a, STEP) + i, { flat: 0.62, thick: 0.1, power: 1.3 * (1 - q) }); }
      eye(p, c, 1.6);
      debris(p, c.x, c.y, c.a, c.seed, 40, 520);
    },
    hit(p, c, x) { if (x.age < 300) boxring(p, x.X, x.Y, 40 + 74 * easeOut(x.age / 300, 2), RAMP.void, flick(x.age, STEP), { flat: 0.9, power: 1.2 * (1 - x.age / 300) }); debris(p, x.X, x.Y, x.age, x.seed, 22, 170); },
  },
});

// 몸 둘레로 빛 고리가 떠오르며 기운이 돌아온다. half: -1 몸 뒤, 1 몸 앞
function regrow(p, c, a, ramp, half) {
  if (a >= 620) return;
  const power = Math.sin(Math.PI * clamp01((a + 40) / 640)) ** 0.7, wide = 120 * (0.4 + 0.6 * easeOut(a / 240, 2));
  if (half < 0) dots(p, c.x - wide, FEET - 160, c.x + wide, FEET, ramp, (X, Y) => { const d = Math.abs(X - c.x) / wide, v = (FEET - Y) / 160; return d > 1 ? 0 : power * (0.62 * d ** 5 + 0.12) * (1 - v); });
  ring(p, c.x, FEET, wide, ramp, { flat: 0.2, thick: 0.4, power: 1.15 * power, half });
  for (const wait of [0, 130, 260]) { const k = (a - wait) / 360; if (k > 0 && k < 1) ring(p, c.x, FEET - 140 * easeOut(k, 1.6), wide * (1 - 0.15 * k), ramp, { flat: 0.2, thick: 0.18, power: 1.2 * (1 - k), half }); }
  if (half < 0) return;
  const rand = dice(c.seed * 5);
  for (let i = 0; i < 12; i++) { const k = (a - rand() * 280) / 340, X = c.x + (rand() - 0.5) * 230, Y = FEET - rand() * 60; if (k > 0 && k < 1) plus(p, X, Y - 120 * easeOut(k, 1.5), k > 0.7 ? 1 : 2, ramp[k < 0.4 ? 4 : k < 0.75 ? 3 : 2]); }
}
// 원혼의 회오리. half: -1 몸 뒤, 1 몸 앞, 0 둘 다
function vortex(p, c, a, power, half) {
  const live = power * (1 - smooth((a - 420) / 240)), y = c.y + 26;
  if (live <= 0) return;
  for (const [dy, R, w] of [[52, 150, 0.9], [14, 205, 1], [-26, 250, 0.8]]) ringTrail(p, c.x, y + dy, R * (0.6 + 0.4 * easeOut((a + 160) / 260, 2)), a / 150 + dy, live * w, half);
  for (let k = 0; k < 7; k++) { // 회오리를 타고 도는 원혼
    const th = k / 7 * TAU + a / 170, side = Math.sin(th), R = 168 + 34 * (k % 3), X = c.x + Math.cos(th) * R, Y = y + (k % 3 - 1) * 34 + side * R * 0.26;
    if (half && (side >= 0 ? 1 : -1) !== half) continue;
    weapon(p, boneGhost(), X, Y, { px: side >= 0 ? 8 : 6, mono: side >= 0 ? null : RAMP.ghost.slice(0, 3), alpha: live, seed: k });
  }
}
function ringTrail(p, x, y, R, spin, power, half) { // 바람 한 겹: 꼬리가 긴 초승달 셋이 돈다
  for (let i = 0; i < 3; i++) { const head = i / 3 * TAU + spin; crescent(p, x, y, head - 1.5, head, RAMP.ghost, { rx: R, ry: R * 0.3, thick: 0.24, half, fade: 1 - power }); }
}
// 덩이가 바닥을 타고 카드 위까지 번진다
function cover(p, c, ramp, seed) {
  const q = c.a / (c.w + 420);
  if (q >= 1) return;
  puffs(p, billow(c.x, c.y + 44, q, { n: 22, far: 420, r: 60, flat: 0.34, from: -0.25, to: Math.PI + 0.25, seed, rise: 18 }), ramp, { gone: clamp01((q - 0.42) / 0.58), t: c.a, seed });
}
// 한 점에서 부채꼴로 쏟아지는 숨결
function breath(p, c, ramp) {
  const ox = c.x, oy = c.y + 26, deep = CARD.y + 190 - oy, head = 1.15 * easeOut((c.a + STEP) / (c.w + 40), 1.3), tail = 1.2 * smooth((c.a - c.w - 60) / 380);
  if (tail >= 1.15) return;
  dots(p, 0, oy, W, H, ramp, (X, Y) => {
    const v = (Y - oy) / deep, side = (X - ox) / (20 + 1.22 * (Y - oy)), d = v * (1 + 0.12 * side * side);
    if (Math.abs(side) > 1 || d > head || d < tail) return 0;
    const n = cloud(side * 5 + 9, d * 7 - c.a / 85, 3);
    return (1.02 - 0.5 * d) * (1 - side ** 4) + 1.5 * (n - 0.56) - 0.5 * smooth((d - head + 0.2) / 0.2) - 0.7 * smooth((tail + 0.25 - d) / 0.25) * (tail > 0 ? 1 : 0);
  }, 0.86);
}
// 갓에서 뿜어 나온 포자가 흔들리며 내려앉는다
function spores(p, c, n, targets) {
  const rand = dice(c.seed * 13 + 7);
  for (let i = 0; i < n; i++) {
    const x = targets[i % Math.max(1, targets.length)], wait = rand() * 150, q = (c.a + STEP - wait) / (c.w + 160 - wait), a = rand() * TAU, tone = rand(), dx = (rand() - 0.5) * 150, dy = (rand() - 0.5) * 120, bob = rand() * 6;
    if (q <= 0 || q >= 1 || !x) { continue; }
    const k = easeOut(q, 1.7), out = Math.sin(q * Math.PI), X = c.x + Math.cos(a) * 60 + (x.X + dx - c.x) * k + Math.sin(q * 9 + bob) * 12, Y = c.y - 20 + Math.sin(a) * 24 + (x.Y + dy - c.y) * k ** 1.5 - 60 * out, ramp = tone < 0.3 ? RAMP.lime : RAMP.poison, gx = Math.floor(X / CELL), gy = Math.floor(Y / CELL), big = tone > 0.55;
    if (big) { orb(p, X, Y, 9, ramp, { power: 1 }); } else { cell(p, gx, gy, ramp[3]); cell(p, gx, gy + 1, ramp[2]); }
  }
}
// 독이 오른 카드: 보랏빛 덩이가 부풀고 거품이 떠오른다
function sick(p, x, ramp) {
  if (x.age >= 560) return;
  const q = x.age / 560, rand = dice(x.seed * 3);
  puffs(p, billow(x.X, x.Y + 16, q, { n: 10, far: 84, r: 25, flat: 0.75, seed: x.seed, rise: 34 }), ramp, { gone: clamp01((q - 0.3) / 0.7), t: x.age, seed: x.seed });
  for (let i = 0; i < 8; i++) { const k = (x.age - rand() * 260) / 320, X = x.X + (rand() - 0.5) * 130, Y = x.Y + 60 - rand() * 40, R = 7 + rand() * 7; if (k > 0 && k < 1) ring(p, X, Y - 96 * k, k > 0.86 ? R * 1.4 : R, i % 2 ? RAMP.lime : ramp, { thick: 0.5, power: k > 0.86 ? 0.6 : 1.1 }); }
}
// 떨어지는 얼음덩이 하나: fall 뒤에 (x, y)에 꽂히고, 잠깐 있다가 부서진다
function spike(p, x, y, a, fall, len, seed) {
  if (a < 0 || a >= fall + 620) return;
  const lean = 0.2, down = Math.PI / 2 + lean, q = clamp01((a + STEP) / fall) ** 1.5, X = x + (1 - q) * 110, Y = y - (1 - q) * 520, stuck = a - fall + STEP;
  if (stuck < 200) {
    if (q < 1) ray(p, X + 60, Y - 240, X + 20, Y - len * 0.8, RAMP.ice, { w0: 3, w1: 12, power: 0.75 });
    shard(p, X - Math.cos(down) * len, Y - Math.sin(down) * len, down, len, len * 0.17, RAMP.ice, stuck > 0 && stuck < STEP * 2 ? 1.5 : 1.1);
  }
  chips(p, x, y, stuck, RAMP.ice, { n: 9, far: 80, dir: -Math.PI / 2, spread: 2.4, drop: 90, seed, life: 300 });
  chips(p, x + 8, y - len * 0.45, stuck - 200, RAMP.ice, { n: 18, far: 90, drop: 130, life: 340, seed: seed + 1, size: 3 });
}

const reachOf = art => ART[art]?.reach;
const windup = (p, c) => { const art = ART[c.art]; if (art?.windup) art.windup(p, c); else if (c.heavy) inhale(p, c.x, c.y, c.u * 1.1, 250, c.ramp, c.seed); };
const cast = (p, c, layer) => { if (c.a >= 0) ART[c.art]?.[layer]?.(p, c); };
const hit = (p, c, x) => { if (x.age >= 0) ART[c.art]?.hit?.(p, c, x); };

// ── 떨어지는 별(흉성) ─────────────────────────────────────────
// 갈라진 바위 틈으로 불이 비치고, 둘레로 불길이 뻗친다
function rock(p, x, y, R, t, u) {
  const B = R * 1.95;
  dots(p, x - B, y - B, x + B, y + B, RAMP.meteor, (X, Y) => {
    const dx = (X - x) / R, dy = (Y - y) / R, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    if (r > 1) { const lick = 0.22 + 0.72 * cloud(Math.cos(th) * 2.6 + 5 + t / 420, Math.sin(th) * 2.6 + 5 - t / 260, 5), q = (r - 1) / lick; return q > 1 ? 0 : 0.82 * (1 - q) ** 0.8 + 0.1; }
    const bulge = 1 + 0.55 * r * r, n = cloud(dx * bulge * 2.4 + 8, dy * bulge * 2.4 + 8 + t / 1500, 11), crack = 1 - Math.abs(n - 0.5) * 9, lit = 0.16 + 0.2 * (1 - (dx * 0.5 + dy * 0.6 + 1) / 2);
    return Math.max(lit + 0.18 * (n - 0.5), 0.45 + 0.55 * crack) * (crack > 0 ? 1 : 0.95) + 0.75 * smooth((r - 0.72) / 0.28) + 0.35 * u ** 3;
  });
}
// 온 화면을 삼킨 불바다: 가운데에서 바깥으로 불길이 흘러 나간다. power 가 줄면 가장자리부터 비친다
function inferno(p, x, y, t, power, ramp = RAMP.fire) {
  dots(p, 0, 0, W, H, ramp, (X, Y) => {
    const dx = X - x, dy = (Y - y) * 1.3, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx), n = cloud(Math.cos(th) * 5 + 9, Math.sin(th) * 5 + 9 + r / 300 - t / 340, 4), m = cloud(r / 54 - t / 100, th * 3.2 + 20, 7);
    return power * (1.12 - r / 620) + 1.25 * (n - 0.5) + 0.95 * (m - 0.5);
  });
}
// 한 점에서 새어 나와 도는 빛살
function shine(p, x, y, R, t, power, ramp = RAMP.fire) {
  dots(p, x - R, y - R, x + R, y + R, ramp, (X, Y) => {
    const dx = X - x, dy = Y - y, r = Math.hypot(dx, dy) / R, th = Math.atan2(dy, dx) / TAU + 1;
    if (r > 1) return 0;
    const a = noise(((th * 13 + t / 1100) % 13), 1, 2) * 0.6 + noise(((th * 29 - t / 700 + 29) % 29), 5, 3) * 0.4;
    return power * (1 - r) ** 0.8 * smooth((a - 0.42) / 0.3) * 1.25;
  });
}
// 이쪽으로 날아오는 혜성: 둘레의 빛줄기가 바깥으로 흐른다
function meteor(p, x, y, R, t, u) {
  const rand = dice(23);
  for (let i = 0; i < 30; i++) {
    const a = rand() * TAU, wait = rand(), speed = 0.0016 + rand() * 0.0014, q = (t * speed + wait) % 1, d0 = R * 1.2 + (90 + 420 * u) * q ** 1.5, L = 20 + 110 * q * (0.4 + u);
    ray(p, x + Math.cos(a) * d0, y + Math.sin(a) * d0 * 0.8, x + Math.cos(a) * (d0 + L), y + Math.sin(a) * (d0 + L) * 0.8, RAMP.meteor, { w0: 2, w1: 2 + 5 * q, power: (0.35 + 0.6 * u) * (1 - q * 0.45) });
  }
  rock(p, x, y, R, t, u);
}
// 비스듬히 떨어지는 혜성: 온 길로 불꼬리가 길게 이어진다. (dx, dy) 는 온 쪽
function comet(p, x, y, R, dx, dy, t, u) {
  const L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, wide = R * 1.5;
  dots(p, Math.min(x, x + dx) - wide, Math.min(y, y + dy) - wide, Math.max(x, x + dx) + wide, Math.max(y, y + dy) + wide, RAMP.meteor, (X, Y) => {
    const s = ((X - x) * ux + (Y - y) * uy) / L, d = Math.abs((Y - y) * ux - (X - x) * uy) / (wide * (1 - 0.72 * s));
    if (s < 0 || s > 1 || d > 1) return 0;
    return (1.05 - s * 0.85) * (1 - d ** 1.6) + 1.1 * (cloud(((X - x) * uy - (Y - y) * ux) / 24 + 30, s * L / 60 - t / 70, 9) - 0.52);
  });
  chips(p, x + ux * R, y + uy * R, (t % 260), RAMP.meteor, { n: 14, far: 150, dir: Math.atan2(uy, ux), spread: 1.4, drop: 30, life: 260, seed: Math.floor(t / 260) + 1 });
  rock(p, x, y, R, t, u);
}

module.exports = { ART, ELEMENT, reachOf, windup, cast, hit, cataclysm, inferno, shine, meteor, comet };
