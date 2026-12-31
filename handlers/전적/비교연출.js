// 비교연출.js — 전적 대결을 움직이는 그림(GIF) 한 장으로 보여 준다.
// 두 카드가 날아와 부딪치며 VS 가 박히고, 항목이 하나씩 뜨며 숫자가 올라가고, 이긴 숫자에서 나온 빛이 점수로 날아가 1점을 올리고, 마지막에 이긴 사람의 카드가 금테를 두르고 왕관을 쓴다.
// 마지막 장면은 비교그림.js 의 그림과 같아서, 재생이 끝난 뒤 선명한 그림(PNG)으로 바꿔도 튀지 않는다.
const { record } = require('../공통/움짤');
const { clamp01, smooth, easeOut, dice, shake, wash, twinkle, streak, WHITE: FLASH } = require('../공통/연출');
const { decorTools, GOLD, WHITE, mix } = require('../공통/장식');
const { Painter } = require('../레이드/그림판');
const { compareRows } = require('./비교집계');
const { draw, castOf, drawStage, drawCard, drawScore, drawRow, drawFooter, leader, cardX, rowY, CARD_W, CARD_H, CARD_Y, MID, REACH, ROWS, PITCH, SCORE_X, SCORE_Y, BIG, SMALL, NUM_W, LOSE } = require('./비교그림').parts;

const STEP = 40;                       // 장면 사이 간격(ms)
const CLASH = 280, INTRO = 1160;       // 두 카드가 날아와 부딪치며 VS 가 박힌다(CLASH) → 0 : 0
const ROW = 760, JUDGE = 430, FLY = 490, HIT = 690; // 항목 하나: 숫자가 다 오름(JUDGE) → 빛이 떠남(FLY) → 점수가 오름(HIT)
const PAUSE = 440;                     // 마지막 점수를 읽을 틈
const RUN = 640, FINALE = 2240;        // 빛이 테두리를 도는 시간 · 우승이 정해지는 장면 전체
const CUTS = [308, 588];               // 왼쪽 카드 | 가운데 | 오른쪽 카드(실제 픽셀). 구역마다 색을 따로 써서 카드 그림이 뭉개지지 않는다

const lengthOf = (rows, winner) => INTRO + rows.length * ROW + PAUSE + (winner === null ? 0 : FINALE);
function playMs(view) {
  const { rows, score } = compareRows(...view.sides);
  return lengthOf(rows, leader(score));
}

// 0에서 올라가는 숫자. 쉼표·소수 자리·단위는 그대로 둔다('Perfect' 나 '-' 처럼 숫자가 없으면 그대로)
function roll(text, k) {
  const m = k < 1 && /^(\D*)(\d[\d,]*(?:\.\d+)?)(.*)$/.exec(text);
  if (!m) return text;
  const digits = m[2].split('.')[1]?.length ?? 0, now = Number(m[2].replaceAll(',', '')) * Math.max(0, k);
  return m[1] + now.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: m[2].includes(',') }) + m[3];
}
// from 에서 시작해 1을 살짝 넘었다가 1로 돌아온다
const spring = (k, from = 0) => 1 - (1 - from) * Math.exp(-5.5 * clamp01(k)) * Math.cos(clamp01(k) * 9);
const paler = (colors, k) => colors.map(c => mix(c, '#ffffff', clamp01(k)));

// 카드 테두리 위의 자리. s 는 아랫변 가운데(0)에서 윗변 가운데(1)까지, side 는 도는 쪽(-1 왼쪽, 1 오른쪽)
const EDGE = (() => {
  const pts = Painter.roundRectPts(0, 0, CARD_W, CARD_H, 20), list = [[CARD_W / 2, CARD_H]];
  for (let i = pts.length - 2; i >= 0; i -= 2) if (pts[i] > CARD_W / 2) list.push([pts[i], pts[i + 1]]);
  list.sort((a, b) => b[1] - a[1] || (a[1] > CARD_H / 2 ? a[0] - b[0] : b[0] - a[0]));
  list.push([CARD_W / 2, 0]);
  const at = [0];
  for (let i = 1; i < list.length; i++) at.push(at[i - 1] + Math.hypot(list[i][0] - list[i - 1][0], list[i][1] - list[i - 1][1]));
  return { list, at };
})();
function along(s, side) {
  const { list, at } = EDGE, want = clamp01(s) * at.at(-1);
  let i = 1;
  while (i < at.length - 1 && at[i] < want) i++;
  const k = (want - at[i - 1]) / (at[i] - at[i - 1] || 1), x = list[i - 1][0] + (list[i][0] - list[i - 1][0]) * k, y = list[i - 1][1] + (list[i][1] - list[i - 1][1]) * k;
  return [side > 0 ? x : CARD_W - x, y];
}
// 카드 안의 한 점에서 가장 가까운 테두리 자리(0~1): 테두리를 도는 빛이 언제 그 점을 지나는지
function lapOf(x, y) {
  const dx = Math.abs(x - CARD_W / 2), half = CARD_W / 2, far = [CARD_H - y, half - dx, y].map(Math.abs), near = Math.min(...far);
  return clamp01((near === far[0] ? dx : near === far[1] ? half + CARD_H - y : half + CARD_H + half - dx) / (CARD_W + CARD_H));
}

/** 한 판의 움직이는 그림(GIF Buffer). view 는 비교.js 의 buildCompare 가 만든 것. */
function spin(view, part) {
  const d = decorTools(), { p } = d, { rows, score } = compareRows(...view.sides), winner = leader(score), cast = castOf(view), rand = dice(view.sides[0].name.length * 97 + view.sides[1].name.length + 11);
  const keep = () => Buffer.from(p.buf), show = buf => buf.copy(p.buf), end = lengthOf(rows, winner), finaleAt = INTRO + rows.length * ROW + PAUSE;
  const stage = first => { drawStage(d, view, cast); cast.forEach((s, i) => drawCard(d, s, i, first === i)); drawFooter(d, view); };

  // 카드가 없는 바탕(시작할 때 카드만 따로 움직인다)
  drawStage(d, view, cast); drawFooter(d, view);
  const bare = keep();
  // 바탕: 항목이 끝날 때마다 그 줄을 더해 둔다(bases[n]: 앞의 n 줄까지 그려진 바탕)
  stage(null);
  const bases = [keep()];
  rows.forEach((r, n) => { drawRow(d, r, n); bases.push(keep()); });
  // 점수가 오르는 때: [{ at, side }]
  const hits = rows.flatMap((r, n) => (r.best === null ? [] : [{ at: INTRO + n * ROW + HIT, side: r.best }]));

  const sparks = (x, y, seed, { n, k, from = 0, reach, size = 6, color, stars = 0 }) => { // 한 점(from 만큼 떨어진 곳)에서 뻗는 빛줄기와, 그 둘레에 반짝이는 별빛(stars)
    const pick = dice(seed);
    for (let i = 0; i < n; i++) {
      const a = (i + 0.8 * pick()) / n * Math.PI * 2, far = (reach - from) * (0.45 + 0.75 * pick()), q = clamp01(k / (0.55 + 0.3 * pick())), wide = size * (0.6 + 0.6 * pick()), at = v => [x + Math.cos(a) * (from + far * easeOut(v, 2.4)), y + Math.sin(a) * (from + far * easeOut(v, 2.4))];
      if (q < 1) streak(p, ...at(Math.max(0, q - 0.26)), ...at(q), wide * (1 - 0.5 * q), i % 3 ? color : '#ffffff', 1 - q * q);
    }
    for (let i = 0; i < stars; i++) { const a = (i + pick()) / stars * Math.PI * 2, r = from + (reach - from) * (0.3 + 0.7 * pick()), u = (k - 0.15 - 0.35 * pick()) / 0.5, big = 9 + 9 * pick(); if (u > 0 && u < 1) twinkle(p, x + Math.cos(a) * r, y + Math.sin(a) * r, big * Math.sin(u * Math.PI), color, 1, u * 0.5); }
  };
  // 점수판: 점수가 오른 쪽이 튀어 오르고 고리와 불꽃이 퍼진다
  const board = t => {
    const now = [0, 0], pop = [1, 1], fresh = [];
    for (const h of hits) if (t >= h.at) { now[h.side]++; const k = (t - h.at) / 420; if (k < 1) { pop[h.side] = 1 + 0.42 * Math.exp(-4.5 * k) * Math.cos(k * 7); fresh.push([h, k]); } }
    for (const [h, k] of fresh) { const x = MID + (h.side ? SCORE_X : -SCORE_X); d.glow(x - 24, SCORE_Y - 34, 48, 68, 24, 84, '#ffcf5c', 0.75 * (1 - k)); }
    drawScore(d, now, pop);
    for (const [h, k] of fresh) sparks(MID + (h.side ? SCORE_X : -SCORE_X), SCORE_Y, h.at, { n: 14, k, from: 52, reach: 128, size: 7, color: '#ffd76a', stars: 5 });
  };

  // 카드만 옆으로 민 장면. far: 바깥으로 물러난 거리(실제 픽셀). 카드 둘레의 그림자는 새 자리의 바탕을 그만큼 어둡게 한다
  const slide = far => {
    show(bare);
    const from = bases[0], half = p.w >> 1, dx = Math.round(far), [L, R, T, B, C] = [cardX(0), cardX(0) + CARD_W, CARD_Y, CARD_Y + CARD_H, cardX(0) + CARD_W / 2].map(v => v * p.s);
    const solid = (x, y) => { const m = x < half ? x : p.w - 1 - x; return (m >= L && m <= R && y >= T && y <= B) || Math.hypot(m - C, y - B + 8 * p.s) < 44 * p.s; };
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const s = x < half ? x + dx : x - dx;
      if (s < 0 || s >= p.w || (x < half) !== (s < half)) continue;
      const i = (y * p.w + x) * 3, o = (y * p.w + s) * 3;
      const on = solid(s, y);
      for (let c = 0; c < 3; c++) if (from[o + c] !== bare[o + c]) p.buf[i + c] = on ? from[o + c] : Math.min(255, bare[i + c] * (from[o + c] + 1) / (bare[o + c] + 1));
    }
  };
  const intro = t => {
    if (t < CLASH) return slide(170 * (1 - (t / CLASH) ** 2) - 16 * (t / CLASH) ** 2); // 점점 빨라지며 가운데로
    const v = t - CLASH, back = -16 * Math.exp(-v / 70) * Math.cos(v / 48), go = clamp01((v - 440) / 190), k = (v - 560) / 320;
    if (Math.abs(back) > 0.5) slide(back); else show(bases[0]);
    if (v < 420) {
      const boom = v / 420;
      d.glow(MID - 90, 336, 180, 40, 20, 130, '#ffcf5c', 0.8 * (1 - boom));
      sparks(MID, 356, 31, { n: 30, k: boom, from: 60, reach: 330, size: 10, color: '#ffd76a', stars: 12 });
    }
    if (go < 1) d.soft('VS', MID, 356, { size: 168 * (1 + 0.9 * Math.exp(-v / 45) + 0.55 * go * go), color: WHITE, alpha: 1 - smooth(go) });
    if (v < 200) { wash(p, FLASH, 0.55 * (1 - v / 200) ** 2); shake(p, 0, 7 * Math.exp(-v / 80) * Math.cos(v / 22)); }
    if (k > 0) { const s = spring(k, 0.45); drawScore(d, [0, 0], [s, s]); }
  };
  const row = (n, t, u) => {
    show(bases[n]);
    const r = rows[n], y = rowY(n), on = smooth(u / 150), k = easeOut((u - 40) / (JUDGE - 60), 2), won = clamp01((u - JUDGE) / 260), flash = 1 - clamp01((u - JUDGE) / 220);
    if (n) d.streak(MID - 172, ROWS + n * PITCH - 1, 344, 2, '#a3afc9', 0.5 * on);
    if (r.best !== null && won) d.glow(MID + (r.best ? REACH - 88 : 8 - REACH), y - 8, 80, 16, 8, 62, '#ffb42e', 0.3 * won + 0.4 * won * flash);
    d.soft(r.label, MID, y + 12 * (1 - on), { font: 'semi', size: 26, color: '#ccd4e4', maxWidth: 116, alpha: on });
    r.text.forEach((s, i) => {
      const best = r.best === i, size = best ? SMALL + (BIG - SMALL) * spring(won) : SMALL, color = !won || r.best === null ? WHITE : best ? paler(GOLD, flash) : LOSE;
      d.soft(roll(s, k), i ? MID + REACH : MID - REACH, y, { size, align: i ? 'right' : 'left', color, maxWidth: best ? Math.max(NUM_W, NUM_W * size / BIG) : NUM_W, alpha: on });
    });
    // 이긴 숫자에서 나온 빛이 점수로 날아간다
    const fly = (u - FLY) / (HIT - FLY);
    if (r.best !== null && fly > 0 && fly < 1.25) {
      const side = r.best ? 1 : -1, from = [MID + side * (REACH - 46), y - 10], to = [MID + side * SCORE_X, SCORE_Y + 20], bend = [MID + side * (REACH + 6), (from[1] + to[1]) / 2 + 10];
      for (let j = 9; j >= 0; j--) {
        const q = smooth(fly - j * 0.045);
        if (q <= 0 || q >= 1) continue;
        const [x, yy] = [0, 1].map(c => (1 - q) ** 2 * from[c] + 2 * q * (1 - q) * bend[c] + q * q * to[c]), size = 9 - j * 0.8;
        d.glow(x - size, yy - size, 2 * size, 2 * size, size, 16, '#ffc94d', 0.5 * (1 - j / 10));
        p.circle(x, yy, size * 0.62, '#fff4cf', 1 - j / 10);
        if (!j) twinkle(p, x, yy, 26, '#ffe39a', 1, q * 3); // 머리는 별처럼 빛난다
      }
    }
    board(t);
  };
  const settled = t => { show(bases[rows.length]); board(t); };

  // ── 우승 ── 빛이 이긴 카드의 테두리를 돌며 금테로 바꾸고, 위에서 만나 번쩍이면 왕관이 떨어진다
  let turn = null; // { plain, gold, at: 달라지는 칸의 번호, lap: 그 칸을 빛이 지나는 때 }
  const left = winner === null ? 0 : cardX(winner), top = CARD_Y, crownX = left + CARD_W / 2;
  const prepare = () => {
    settled(finaleAt); const plain = keep();
    stage(winner); drawScore(d, score); rows.forEach((r, n) => drawRow(d, r, n)); const gold = keep();
    const at = [], lap = [];
    for (let i = 0, n = 0; i < plain.length; i += 3, n++) if (plain[i] !== gold[i] || plain[i + 1] !== gold[i + 1] || plain[i + 2] !== gold[i + 2]) { at.push(i); lap.push(lapOf((n % p.w + 0.5) / p.s - left, (Math.floor(n / p.w) + 0.5) / p.s - top)); }
    turn = { plain, gold, at, lap };
  };
  const paper = Array.from({ length: 56 }, (_, i) => { const a = -Math.PI * (0.06 + 0.88 * rand()), v = 180 + 460 * rand(); return { vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 40, w: 12 + 8 * rand(), h: 8 + 5 * rand(), a: rand() * 6, spin: 5 + rand() * 9, late: rand() * 90, color: ['#ffd76a', '#ffffff', '#ffb42e', '#fff1c2', mix(cast[winner ?? 0].tint, '#ffffff', 0.35)][i % 5] }; });
  const finale = u => {
    if (!turn) prepare();
    const run = u / RUN;
    if (run >= 1) show(turn.gold);
    else {
      show(turn.plain);
      const { gold, at, lap } = turn, head = smooth(run) * 1.06;
      for (let n = 0; n < at.length; n++) { const k = smooth((head - lap[n]) / 0.05), i = at[n]; if (k > 0) for (let c = 0; c < 3; c++) p.buf[i + c] += (gold[i + c] - p.buf[i + c]) * k; }
      for (const side of [-1, 1]) for (let j = 20; j >= 0; j--) { // 머리는 밝고 꼬리는 가늘게 사라진다
        const s = head - j * 0.0065, fade = 1 - j / 21;
        if (s <= 0 || s > 1) continue;
        const [x, y] = along(s, side), r = 7 * fade;
        if (j % 5 === 0) d.glow(left + x - r, top + y - r, 2 * r, 2 * r, r, 14 + 26 * fade, '#ffd25e', 0.62 * fade);
        p.circle(left + x, top + y, r, '#fffbe8', fade);
      }
      return;
    }
    const v = u - RUN;
    // 번쩍임
    const flash = (1 - clamp01(v / 260)) ** 2;
    if (flash > 0.02) { p.roundRect(left, top, CARD_W, CARD_H, 20, '#fff3c9', 0.62 * flash); d.glow(left, top, CARD_W, CARD_H, 20, 70, '#ffcf5c', 0.5 * flash); }
    // 왕관: 떨어져 두 번 튕긴다
    const c = v - 60, fall = 230;
    if (c > 0) {
      const y = c < fall ? -150 * (1 - (c / fall) ** 2) : -Math.abs(Math.sin((c - fall) / 170 * Math.PI)) * 22 * Math.exp(-(c - fall) / 150);
      d.wear(crownX, top + (c > fall + 700 ? 0 : y));
      const hit = (c - fall) / 420;
      if (hit > 0 && hit < 1) sparks(crownX, top + 6, 77, { n: 22, k: hit, from: 30, reach: 190, size: 8, color: '#ffd76a', stars: 9 });
    }
    // 종이 꽃가루
    for (const f of paper) {
      const s = (v - 120 - f.late) / 1000, left2 = FINALE - RUN - v;
      if (s <= 0 || left2 <= 0) continue;
      const x = crownX + f.vx * (1 - Math.exp(-1.6 * s)) / 1.6, y = top + 14 + f.vy * s + 400 * s * s, a = f.a + f.spin * s, flat = Math.max(0.15, Math.abs(Math.cos(a * 1.3))), cos = Math.cos(a) / 2, sin = Math.sin(a) / 2;
      const px = f.w * cos, py = f.w * sin, qx = -f.h * flat * sin, qy = f.h * flat * cos;
      p.poly([x - px - qx, y - py - qy, x + px - qx, y + py - qy, x + px + qx, y + py + qy, x - px + qx, y - py + qy], f.color, smooth(left2 / 420));
    }
  };

  const scene = t => {
    const n = Math.floor((t - INTRO) / ROW);
    if (t >= end) { p.clear('#000000'); draw(d, view); } else if (t < INTRO) intro(t); else if (n < rows.length) row(n, t, t - INTRO - n * ROW); else if (t < finaleAt) settled(t); else finale(t - finaleAt);
    return p.buf;
  };
  const shots = [], start = () => [0, CLASH * 0.6, CLASH, CLASH + 80, CLASH + 200, CLASH + 400].map(t => Buffer.from(scene(t))), look = () => [INTRO, INTRO + ROW * 2.95, finaleAt - 40, ...(winner === null ? [] : [finaleAt + RUN * 0.6, finaleAt + RUN + 100, finaleAt + RUN + 600]), end].map(t => Buffer.from(scene(t)));
  for (let t = 0; t < end; t += STEP) shots.push([Math.min(STEP, end - t), () => scene(t)]);
  shots.push([STEP, () => scene(end)]);
  return record(p.w, p.h, { lossy: 260, cuts: CUTS, part }, shots, [[0, start, true], [Math.round((CLASH + 440) / STEP), look]]); // 부딪치는 장면은 화면 전체가 움직여 통째로 담는다
}

module.exports = { spin, playMs, roll };
