// 룰렛연출.js — 룰렛이 도는 모습을 움직이는 그림(GIF) 한 장으로 그린다.
// 릴이 세로로 흐르다 하나씩 덜컥 멈추고, 앞의 두 칸이 같으면 마지막 릴을 오래 끌고, 맞으면 칸이 번쩍이며 금액이 올라간다.
// 해킹 툴(침입) · 블랙월(잠식) · 역린(용의 불길)도 회전과 한 그림으로 이어진다.
// 마지막 장면이 룰렛그림.js 의 결과 그림과 같아서, 카드가 결과로 바뀔 때 튀지 않는다.
const { record } = require('../공통/움짤');
const { WHITE, clamp01, smooth, easeOut, mix, dice, wash, shake, frameLight, rays, twinkle, streak } = require('../공통/연출');
const { paintSlot, SYMBOLS, parts } = require('./룰렛그림');

const { SCALE, WIN_X, WIN_Y, WIN_W, WIN_H, WIN_CY, TOP_PLATE_Y, BOTTOM_PLATE_Y, PLATE_H, PANES, PANE_COLOR, FACE_H, CELL } = parts;
const STEP = 40;                  // 장면 사이 간격(ms)
const FAST = 13;                  // 가장 빠를 때 1초에 지나가는 심볼 수
const SETTLE = 240;               // 마지막 릴이 멈추고 결과가 나올 때까지
const SHOW = [600, 1100, 1700];   // 결과를 보여 주는 시간: 꽝 · 두 칸 · 세 칸
const JACKPOT = 2800;
const INTRUDE = 1900;             // 해킹 툴: 침입하는 시간(이어서 바로 돈다)
const ERODE = [250, 2350];        // 블랙월: 돌고 있는 룰렛이 잠식되는 동안
const IGNITE = 1800;              // 역린: 칸이 타 버리고 새 릴이 드러나기까지

// 기계마다의 색: light 테두리를 도는 빛, stop 릴이 멈출 때, win 맞은 칸, coin 쏟아지는 조각
const SKIN = {
  plain: { base: parts.getBg, light: [255, 250, 214], stop: [255, 246, 190], hot: [255, 96, 60], win: [120, 255, 150], coin: ['#ffd23f', '#fff3b0', '#9a6400'] },
  hack: { base: parts.getHackBg, light: [226, 252, 255], stop: [140, 244, 255], hot: [190, 90, 255], win: [120, 240, 255], coin: ['#3ee6ff', '#e2fdff', '#2a4a9a'] },
  wall: { base: parts.getWallBg, light: [255, 96, 110], stop: [255, 90, 104], hot: [255, 60, 76], win: [255, 206, 80], coin: ['#ffd23f', '#fff3b0', '#8a1424'] },
};
const GOLD = [255, 214, 64];
const BOXES = WIN_X.map(x => ({ cx: (x + WIN_W / 2) * SCALE, cy: WIN_CY * SCALE, w: (WIN_W + 8) * SCALE, h: (WIN_H + 8) * SCALE })); // 칸 테두리(실제 픽셀)

// 언제 무엇이 일어나는지(ms). 카드를 결과로 바꿀 때(룰렛.js)도 이 길이를 쓴다
function timeline({ reels, final, wall = false, reroll = null, intro = false }) {
  const lead = intro ? INTRUDE : 0, tease = reroll == null && !wall && reels[0] === reels[1];
  const stops = reroll != null ? reels.map((_, i) => (i === reroll ? 3500 : 0)) : (wall ? [2900, 3400, 3900] : [1700, 2600, tease ? 5100 : 3650]).map(t => t + lead);
  const last = Math.max(...stops);
  return { lead, tease, stops, last, end: last + SETTLE + (final.jackpot ? JACKPOT : SHOW[Math.max(0, final.winIdx.length - 1)]) };
}
const playMs = view => timeline(view).end;

// 릴 하나가 지나온 심볼 수: 살짝 뒤로 젖혔다가 빠르게 돌고, 느려지다 덜컥 멈추며 한 번 튕긴다.
// rest: 마지막에 맞아떨어져야 하는 자리(심볼 가짓수 kinds 로 나눈 나머지) · slow: 느려지는 시간 · land: 멈추기 직전의 빠르기
function motion(start, stop, rest, kinds, { slow = 420, land = 5 } = {}) {
  if (stop <= start) return () => 0;
  const speed = t => {
    const a = t - start, left = stop - t;
    if (a < 90) return a < 0 ? 0 : -1.4 * Math.sin(a / 90 * Math.PI);
    return Math.min(FAST * smooth((a - 90) / 240), left < slow ? land + (FAST - land) * smooth(left / slow) : FAST);
  };
  const TICK = 5, table = [0];
  for (let t = TICK; t <= stop; t += TICK) table.push(table.at(-1) + speed(t - TICK / 2) * TICK / 1000);
  const total = table.at(-1), goal = Math.max(rest || kinds, rest + kinds * Math.round((total - rest) / kinds)), k = goal / total;
  return t => {
    if (t >= stop) { const a = (t - stop) / 1000; return goal + land * k * 0.032 * Math.exp(-a / 0.08) * Math.sin(a * Math.PI * 10); }
    const at = Math.max(0, t) / TICK, i = Math.floor(at);
    return (table[i] + ((table[i + 1] ?? total) - table[i]) * (at - i)) * k;
  };
}

// ── 빛과 조각 ──
// 기계 테두리를 따라 도는 빛 세 개. 테두리 픽셀과 그 자리(한 바퀴 0~1)는 기계마다 한 번만 잰다
const edges = new Map();
function edgeOf(skin) {
  if (!edges.has(skin)) {
    const base = SKIN[skin].base(), w = 600 * SCALE, list = [], [mx, my] = skin === 'wall' ? [4, 4] : [20, 8], bw = 600 - mx * 2, bh = 256 - my * 2, lap = 2 * (bw + bh);
    for (let y = 0; y < base.length / 3 / w; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5) / SCALE - mx, dy = (y + 0.5) / SCALE - my, sides = [dy, bw - dx, bh - dy, dx], near = Math.min(...sides), side = sides.indexOf(near); // 위 · 오른쪽 · 아래 · 왼쪽
      const i = (y * w + x) * 3, bright = Math.max(base[i], base[i + 1], base[i + 2]);
      if (near < -4 || near > 12 || bright < (skin === 'wall' ? 90 : 170)) continue; // 테두리 색인 곳만(모서리는 둥글어서 조금 안쪽까지)
      const along = [dx, bw + dy, bw + bh + bw - dx, 2 * bw + bh + bh - dy][side];
      list.push(i, along / lap);
    }
    edges.set(skin, Float64Array.from(list));
  }
  return edges.get(skin);
}
function edgeLights(p, skin, turn, power) {
  const at = edgeOf(skin), color = SKIN[skin].light;
  for (let k = 0; k < at.length; k += 2) {
    const d = Math.abs((((at[k + 1] - turn) * 3) % 1 + 1.5) % 1 - 0.5) / 3, a = power * Math.exp(-((d / 0.03) ** 2));
    if (a > 0.03) p.blend(at[k], color, a);
  }
}
// 칸 안쪽만 한 색 쪽으로 섞는다(멈추거나 맞은 순간의 번쩍임)
function flash(p, i, color, a) {
  if (a <= 0) return;
  p.fill([paneShape(i)], `#${color.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`, a);
}
const paneShape = i => p0.roundRectPts(WIN_X[i], WIN_Y, WIN_W, WIN_H, 10);
const p0 = parts.getPainter().constructor;
// 세 칸 바깥을 어둡게 눌러 칸에 눈이 가게 한다
function dimAround(p, k) {
  const y0 = BOXES[0].cy - BOXES[0].h / 2, y1 = y0 + BOXES[0].h;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (y >= y0 && y < y1 && BOXES.some(b => Math.abs(x + 0.5 - b.cx) < b.w / 2)) continue;
    const i = (y * p.w + x) * 3; p.buf[i] *= k; p.buf[i + 1] *= k; p.buf[i + 2] *= k;
  }
}
// 세 칸과 위아래 판은 다른 장면 그대로 둔다(빛줄기가 심볼과 글자 뒤로 지나가게)
let front = null;
function keepFront(p, from) {
  if (!front) {
    const now = Buffer.from(p.buf);
    p.clear('#000000');
    for (const y of [TOP_PLATE_Y, BOTTOM_PLATE_Y]) p.roundRect(50, y, 500, PLATE_H, 12, '#ffffff');
    for (const x of WIN_X) p.roundRect(x - 9, WIN_Y - 9, WIN_W + 18, WIN_H + 18, 18, '#ffffff');
    front = Float32Array.from({ length: p.w * p.h }, (_, i) => p.buf[i * 3] / 255);
    now.copy(p.buf);
  }
  for (let n = 0, i = 0; n < front.length; n++) for (let c = 0; c < 3; c++, i++) if (front[n]) p.buf[i] += (from[i] - p.buf[i]) * front[n];
}
// 돌면서 날아가는 동전(설계 좌표). 두께가 있고, 앞면에는 테와 별이 새겨져 있다
function coin(p, x, y, r, turn, [body, shine, edge], alpha) {
  if (alpha <= 0) return;
  const c = Math.cos(turn), k = Math.max(0.1, Math.abs(c)), thick = r * 0.26 * Math.sqrt(1 - k * k) * (Math.sin(turn) * c > 0 ? 1 : -1), oval = (cx, rx, ry) => Array.from({ length: 40 }, (_, i) => (i % 2 ? y + Math.sin((i >> 1) / 20 * Math.PI * 2) * ry : cx + Math.cos((i >> 1) / 20 * Math.PI * 2) * rx));
  for (const s of [1, 0.5]) p.poly(oval(x + thick * s, r * k + 1, r + 1), edge, alpha);
  p.poly(oval(x, r * k + 0.8, r + 0.8), edge, alpha);
  p.poly(oval(x, r * k, r), body, alpha);
  if (k < 0.3) return;
  p.poly(oval(x, r * k * 0.76, r * 0.76), edge, alpha * 0.55);
  p.poly(oval(x, r * k * 0.66, r * 0.66), body, alpha);
  p.poly(Array.from({ length: 20 }, (_, i) => { const a = (i >> 1) / 5 * Math.PI - Math.PI / 2, d = r * ((i >> 1) % 2 ? 0.2 : 0.46); return i % 2 ? y + Math.sin(a) * d : x + Math.cos(a) * d * k; }), shine, alpha);
  p.poly(oval(x - r * k * 0.5, r * k * 0.13, r * 0.3), '#ffffff', alpha * 0.8);
}
// 칸 속의 그림을 가운데를 기준으로 s 배 키운다(맞은 심볼이 튀어 오른다)
function bulge(p, i, s) {
  if (Math.abs(s - 1) < 0.01) return;
  const { cx, cy } = BOXES[i], hw = WIN_W * SCALE * 0.46, hh = WIN_H * SCALE * 0.46, from = Buffer.from(p.buf);
  for (let y = Math.ceil(cy - hh); y < cy + hh; y++) for (let x = Math.ceil(cx - hw); x < cx + hw; x++) {
    const u = Math.max(cx - hw, Math.min(cx + hw, cx + (x + 0.5 - cx) / s)) - 0.5, v = Math.max(cy - hh, Math.min(cy + hh, cy + (y + 0.5 - cy) / s)) - 0.5, x0 = Math.floor(u), y0 = Math.floor(v), a = u - x0, b = v - y0, n = (y0 * p.w + x0) * 3, o = (y * p.w + x) * 3, w = p.w * 3;
    for (let c = 0; c < 3; c++) p.buf[o + c] = (from[n + c] * (1 - a) + from[n + 3 + c] * a) * (1 - b) + (from[n + w + c] * (1 - a) + from[n + w + 3 + c] * a) * b;
  }
}
// 잭팟: 띠가 가로지르고 큰 글자가 박혔다가, 위 판으로 올라가 자리를 잡는다(위 판에 다른 글자가 있는 해킹·블랙월에서는 제자리에서 흩어진다)
const BANNER = { plain: ['#2a0608', '#ffd23f', ['#fffbe0', '#ffc21f'], '#6a1200'], hack: ['#0a0420', '#3ee6ff', ['#ffffff', '#58ecff'], '#1c1060'], wall: ['#0a0204', '#ff3a4a', ['#fff0c8', '#ff5a4a'], '#3a0208'] };
const BANNER_MS = 1250;
function banner(p, u, look) {
  const [band, line, face, rim] = BANNER[look], out = smooth((u - 1000) / 250), wide = 600 * easeOut(u / 120, 2), high = 46 * easeOut(u / 200) * (1 - out);
  if (high > 1) { p.poly([300 - wide / 2, WIN_CY - high, 300 + wide / 2, WIN_CY - high, 300 + wide / 2, WIN_CY + high, 300 - wide / 2, WIN_CY + high], band, 0.86); for (const s of [-1, 1]) p.rect(300 - wide / 2, WIN_CY + s * high - 1.5, wide, 3, line); }
  if (u < 80) return;
  const v = u - 80, size = (84 + 64 * (1 - easeOut(v / 170, 2)) + 9 * Math.exp(-v / 160) * Math.sin(v / 36)) * (look === 'plain' ? 1 - out : 1 + 0.35 * out) + (look === 'plain' ? 26 * out : 0), y = WIN_CY + (look === 'plain' ? (TOP_PLATE_Y + PLATE_H / 2 - WIN_CY) * out : 0), f = parts.getFont(), alpha = look === 'plain' ? 1 : 1 - out;
  for (let k = 0; k < 12; k++) p.text(f, 'JACKPOT !', 300 + Math.cos(k / 6 * Math.PI) * size * 0.06, y + Math.sin(k / 6 * Math.PI) * size * 0.06 + size * 0.03, { size, color: rim, alpha });
  p.text(f, 'JACKPOT !', 300, y, { size, color: face, alpha });
  for (let k = 0; k < 7; k++) { const q = ((v / 460 + k * 0.37) % 1), on = Math.sin(q * Math.PI) * (1 - out); twinkle(p, 110 + (k * 137) % 380, WIN_CY + (k % 2 ? 24 : -26) + (k % 3) * 5, 15 * on, '#fff6d0', 1); }
}
// 해골(0~1 로 비치게). 크기가 계속 바뀌어 원본 한 장에서 바로 줄여 찍는다
function skull(p, cx, cy, size, alpha) {
  const N = 128, img = parts.getSkull(N), px = size * SCALE, x0 = cx * SCALE - px / 2, y0 = cy * SCALE - px / 2;
  if (!img || alpha <= 0) return;
  for (let y = Math.max(0, Math.ceil(y0)); y < Math.min(p.h, y0 + px); y++) for (let x = Math.max(0, Math.ceil(x0)); x < Math.min(p.w, x0 + px); x++) {
    const o = (Math.min(N - 1, Math.floor((y - y0) / px * N)) * N + Math.min(N - 1, Math.floor((x - x0) / px * N))) * 4;
    if (img[o + 3] > 0.01) p.blend((y * p.w + x) * 3, [img[o], img[o + 1], img[o + 2]], img[o + 3] * alpha);
  }
}

/**
 * 한 판의 움직이는 그림(GIF Buffer).
 * @param {object} view
 * @param {string[]} view.reels    멈출 심볼 3개
 * @param {string[]} view.from     처음에 보이는 심볼 3개(직전 결과)
 * @param {number} view.bet
 * @param {number} view.net        마지막에 보여 줄 손익
 * @param {object} view.final      결과 그림(paintSlot)에 넘길 값 그대로
 * @param {boolean} [view.hacked]  해킹된 기계로 돈다 · intro 면 침입하는 장면부터
 * @param {boolean} [view.wall]    블랙월: 돌고 있는 룰렛이 잠식되며 7️⃣만 남는다
 * @param {number} [view.reroll]   역린: 이 칸만 타 버리고 다시 돈다
 * @param {number} [view.seed]     심볼 순서와 조각이 흩어지는 모양
 * @param {[number, number]} [part] 토막 [몇 번째, 몇 개](움짤.js record)
 */
function spin(view, part) {
  const { reels, from, bet, net, final, hacked = false, wall = false, reroll = null, intro = false, seed = 1 } = view;
  const { lead, tease, stops, last, end } = timeline(view);
  const p = parts.getPainter(), rand = dice(seed), look = wall ? 'wall' : hacked ? 'hack' : 'plain', skin = SKIN[look], keep = () => Buffer.from(p.buf);

  const mixed = () => SYMBOLS.map(key => [rand(), key]).sort((a, b) => a[0] - b[0]).map(v => v[1]);
  const lines = reels.map((key, i) => {
    const order = mixed(), kinds = wall ? 1 : order.length, start = order.indexOf(from[i]), rest = wall ? 0 : (start - order.indexOf(key) + kinds) % kinds;
    const long = tease && i === 2, go = motion(reroll != null ? 700 : lead, stops[i], rest, kinds, long ? { slow: 1750, land: 2.2 } : {});
    return { start, go, stop: stops[i], tapes: { [look]: parts.makeTape(wall ? ['7️⃣'] : order, PANE_COLOR[look]), ...(wall ? { plain: parts.makeTape(order, PANE_COLOR.plain) } : {}) } };
  });
  const drawLine = (i, t, kind) => { const { start, go, tapes } = lines[i], at = go(t); parts.drawReel(p, i, tapes[kind], start - at, Math.abs(at - go(t - STEP)) * FACE_H * 0.85, SKIN[kind].base()); };

  // 기계와 칸: 도는 동안의 바탕이 되는 장면
  const machine = (t, kind) => {
    SKIN[kind].base().copy(p.buf);
    if (kind === 'plain') parts.drawBulbs(p, Math.floor(t / 240)); else if (kind === 'hack') parts.drawHackDecor(p, Math.floor(t / 240));
    edgeLights(p, kind, t / (tease && t > stops[1] ? 1100 : 2200), 0.9);
    for (let i = 0; i < 3; i++) drawLine(i, t, kind);
  };
  // 멈추는 순간: 칸이 번쩍하고 테두리가 밝아졌다 사라진다
  const clunk = (t, color) => {
    for (const [i, { stop }] of lines.entries()) {
      const u = (t - stop) / 260;
      if (stop <= 0 || u < 0 || u >= 1) continue;
      flash(p, i, WHITE, 0.6 * (1 - u) ** 2);
      frameLight(p, BOXES[i], color, { line: 3, reach: 16, power: 0.6, alpha: 1 - u });
    }
  };
  // 기계에 마지막으로 덮는 것: 해킹된 기계의 글리치, 블랙월의 오염
  const cover = (t, kind) => {
    const tick = Math.floor(t / 120), kick = lines.some(({ stop }) => stop > 0 && t >= stop && t < stop + 120);
    if (kind === 'hack') parts.applyGlitch(p, tick, kick ? 1.7 : 0.5);
    if (kind === 'wall') { parts.wallPlate(p, tick, kick ? 1 : 0); parts.wallOverlay(p, tick); parts.applyGlitch(p, tick + 11, kick ? 1.1 : 0.3); }
  };
  const WAIT = { bet, right: '돌리는 중...', rightColor: '#c9b8a0' };

  // 앞의 두 칸이 같다: 주위가 어두워지고, 마지막 칸은 심볼이 지날 때마다 테두리가 달아오른다
  const thrill = t => {
    const u = t - stops[1] - 160;
    if (!tease || u <= 0) return;
    const on = smooth(u / 240), beat = Math.abs(Math.cos(lines[2].go(t) * Math.PI)) ** 3;
    dimAround(p, 1 - 0.5 * on);
    for (const i of [0, 1]) frameLight(p, BOXES[i], GOLD, { reach: 16, power: 0.4 + 0.25 * Math.sin(u / 110), alpha: on });
    frameLight(p, BOXES[2], mix(skin.hot, GOLD, beat), { line: 3 + 1.5 * beat, reach: 14 + 14 * beat, power: 0.4 + 0.45 * beat, alpha: on });
  };

  const rolling = t => {
    if (wall && t < ERODE[1]) { // 평범한 룰렛이 도는 채로 가장자리부터 블랙월에 덮인다
      machine(t, 'plain');
      parts.plateText(p, { ...WAIT, right: '잠식 중...', rightColor: '#ff6a78' });
      const intact = keep(), far = (Math.floor(t / 80) * 80 - ERODE[0]) / (ERODE[1] - ERODE[0]);
      if (far <= 0) return;
      machine(t, 'wall');
      parts.plateText(p, { ...WAIT, right: '잠식 중...', rightColor: '#ff6a78' });
      cover(t, 'wall');
      parts.mixErosion(p, intact, far, 5);
      return;
    }
    machine(t, look);
    thrill(t);
    clunk(t, skin.stop);
    parts.plateText(p, WAIT);
    cover(t, look);
    if (wall) wash(p, [255, 50, 66], 0.55 * (1 - smooth((t - ERODE[1]) / 260)));
    if (intro) { // 침입이 끝나는 번쩍임과 해골이 커지며 사라진다
      const u = (t - lead) / 320;
      if (u < 1) { skull(p, 300, WIN_CY, 150 + 190 * easeOut(u), 0.9 * (1 - u) ** 1.5); wash(p, [62, 230, 255], 0.6 * (1 - u) ** 2); }
    }
  };

  // ── 해킹 툴: 가운데 해골에서부터 칸칸이 뒤집히며 해킹된 기계가 된다 ──
  let was = null, taken = null;
  const intrude = t => {
    if (!was) {
      paintSlot({ reels: from, bet, right: `-${bet} XP`, rightColor: '#ff9a9a' }); was = keep();
      machine(0, 'hack'); for (let i = 0; i < 3; i++) parts.dimWindow(p, WIN_X[i], 0.3);
      parts.plateText(p, { bet, right: '침입 중...', rightColor: '#7ff3ff' }); taken = keep();
    }
    was.copy(p.buf);
    const u = t / lead, tick = Math.floor(t / 80), step = tick * 80 / lead, level = Math.min(3, 1 + Math.floor(step * 3)), far = smooth((step - 0.08) / 0.78) * 1.1;
    if (step < 0.66) { // 글자가 점점 깨진다
      p.roundRect(96, TOP_PLATE_Y + 3, 408, PLATE_H - 6, 8, '#150a14');
      parts.drawBrokenPlate(p, parts.getFont(), TOP_PLATE_Y, [{ text: parts.corruptText('ARCADE  ROULETTE', step * 6, 3 + (tick >> 1)), x: 300, align: 'center', size: 19, color: '#f5c542' }], level, 31 + tick);
    }
    const w = 12, h = 6, half = Math.hypot(p.w / 2, p.h / 2), hash = dice(77);
    for (let y = 0; y < p.h; y += h) for (let x = 0; x < p.w; x += w) {
      const gate = 0.5 * hash() + 0.5 * Math.hypot(x + w / 2 - p.w / 2, y + h / 2 - p.h / 2) / half, over = far - gate;
      if (over <= 0) continue;
      const fresh = over < 0.06 && hash() < 0.55 ? [[62, 230, 255], [178, 107, 255], [20, 8, 48]][Math.floor(hash() * 3)] : null;
      for (let yy = y; yy < Math.min(p.h, y + h); yy++) for (let i = (yy * p.w + x) * 3, e = (yy * p.w + Math.min(p.w, x + w)) * 3; i < e; i++) p.buf[i] = fresh ? fresh[i % 3] : taken[i];
    }
    const shiver = dice(tick * 13 + 5), jump = 3 * step;
    skull(p, 300 + (shiver() - 0.5) * 2 * jump, WIN_CY + (shiver() - 0.5) * 2 * jump, (44 + 106 * easeOut(step, 2)) * (0.95 + 0.1 * shiver()), smooth(step * 6) * (0.78 + 0.22 * shiver()));
    parts.applyGlitch(p, tick + 3, 0.3 + 1.6 * step);
    if (u > 0.92) wash(p, [62, 230, 255], 0.6 * (u - 0.92) / 0.08);
  };

  // ── 역린: 용의 기운이 맺혀 터지며 칸의 그림이 타들어 가고, 그 자리에서 새 릴이 돈다 ──
  const DRAGON = { reach: [70, 130, 250, 190], core: [26, 46, 70, 30], power: [0.2, 0.8, 1, 0.4], ring: [30, 74, 160, 260], burn: [-0.05, 0.3, 0.78, 1.1], spread: [60, 100, 230, 270], sparks: [12, 26, 110, 50] };
  const ignite = t => {
    const index = reroll, x = WIN_X[index], cx = x + WIN_W / 2, slow = Math.floor(t / 80) * 80, kind = look;
    const s = slow < 700 ? slow / 700 : slow < 1050 ? 1 + (slow - 700) / 350 : Math.min(3, 2 + (slow - 1050) / (IGNITE - 1050)); // 응축(0) → 격발(1) → 폭발(2) → 여운(3)
    const v = Object.fromEntries(Object.entries(DRAGON).map(([k, list]) => { const i = Math.min(2, Math.floor(s)); return [k, list[i] + (list[i + 1] - list[i]) * (s - i)]; }));
    const gone = smooth((t - IGNITE) / 500); // 여운이 사라지는 정도
    machine(t, kind);
    for (let i = 0; i < 3; i++) if (i !== index) parts.dimWindow(p, WIN_X[i], 1 - 0.55 * smooth(t / 260));
    if (v.burn < 1.05) {
      const fresh = keep(), dark = 1 - 0.42 * smooth(t / 400);
      parts.drawReel(p, index, lines[index].tapes[kind], lines[index].start, 1, SKIN[kind].base());
      for (let cj = Math.floor(WIN_Y / CELL); cj < Math.ceil((WIN_Y + WIN_H) / CELL); cj++) for (let ci = Math.floor(x / CELL); ci < Math.ceil((x + WIN_W) / CELL); ci++) {
        const px = ci * CELL + CELL / 2, py = cj * CELL + CELL / 2;
        if (px < x || px > x + WIN_W || py < WIN_Y || py > WIN_Y + WIN_H) continue;
        const d = Math.hypot((px - cx) / (WIN_W / 2), (py - WIN_CY) / (WIN_H / 2)), n = parts.fbm(px / 9, py / 9, 5) * 0.75 + (1 - Math.min(1, d)) * 0.25; // 가장자리일수록 먼저 탄다
        if (n < v.burn - 0.07) parts.copyCell(p, fresh, ci, cj);
        else if (n < v.burn - 0.02) parts.cell(p, ci, cj, parts.dramp(0.98, ci, cj));
        else if (n < v.burn + 0.035) parts.cell(p, ci, cj, parts.dramp(0.62 + (v.burn + 0.035 - n) * 6, ci, cj));
        else parts.darkenCell(p, ci, cj, dark);
      }
    }
    if (gone < 1) {
      parts.dragonField(p, { cx, cy: WIN_CY, R: v.reach, coreR: s < 2.6 ? v.core : 0, power: v.power * (1 - gone), rot: slow / 900, seed: 11 + Math.floor(slow / 160), alphaK: (1 - gone) * smooth(slow / 240 + 0.2) });
      if (s > 0.9 && s < 3) parts.dragonRing(p, cx, WIN_CY, v.ring, 1.2, 0.75, 0.9 * (1 - (s - 1) / 2.4));
      parts.dragonSparks(p, 47 + Math.floor(slow / 160), Math.round(v.sparks * (1 - gone)), cx, WIN_CY, v.spread);
    }
    const calm = smooth((t - last) / (SETTLE * 0.7)); // 릴이 멈추면 불씨가 잦아들고 테두리가 결과 그림의 두께로 줄어든다
    if (s >= 2.6) parts.dragonSparks(p, 41 + Math.floor(t / 160), Math.round(18 * (1 - calm)), cx, WIN_CY, 100, true); // 도는 동안은 칸 둘레에서 불씨만 반짝인다
    const pulse = 0.5 + 0.5 * Math.sin(t / 95), hot = smooth(t / 500), rim = (grow, lw, a, b) => p.strokeRoundRect(x - grow, WIN_Y - grow, WIN_W + grow * 2, WIN_H + grow * 2, 10 + grow, lw, hexOf(mix(a, b, hot * (0.6 + 0.4 * pulse))));
    rim((10 + 2 * pulse) * (1 - calm) + 7 * calm, 3, [18, 4, 26], [90, 14, 76]);
    rim(6 - 2 * calm, 4 + calm, [42, 12, 82], [232, 68, 158]);
    rim(2 - calm, 3 + 2 * calm, [90, 26, 150], [255, 200, 230]);
    clunk(t, [255, 150, 210]);
    if (t > 640 && t < 1000) wash(p, [255, 190, 236], 0.4 * (1 - Math.abs(t - 760) / 240));
    if (s > 1) p.roundRect(53, BOTTOM_PLATE_Y + 3, 494, PLATE_H - 6, 10, '#150a14', 0.7); // 빛줄기가 판 위로 번져도 글자가 읽히게
    parts.plateText(p, { bet, right: '역린 발동 중...', rightColor: '#ffb0dc' });
    cover(t, kind);
  };

  // ── 결과 ── 맞은 칸이 번쩍이고 금액이 올라간다. 세 칸이면 빛줄기와 동전, 잭팟이면 더 크게
  const wins = final.winIdx, big = wins.length === 3, show = end - last - SETTLE;
  const bits = Array.from({ length: wins.length * (big ? 16 : 13) }, (_, k) => { const i = wins[k % wins.length], a = (k + rand()) / (big ? 16 : 13) * Math.PI * 2 / wins.length * 1.7, far = 46 + rand() * (big ? 120 : 84); return { x: WIN_X[i] + WIN_W / 2, y: WIN_CY, a, far, w: 3 + rand() * 3.5, r: 7 + rand() * 9, at: wins.indexOf(i) * (big ? 90 : 0), wait: 60 + rand() * 420, color: [hexOf(skin.win), skin.coin[0], '#ffffff'][k % 3] }; }); // 칸에서 뻗는 빛줄기와 둘레의 별빛
  // 동전: 맞은 칸에서 솟구쳤다가 떨어진다. 잭팟은 하늘에서도 쏟아진다
  const spout = Array.from({ length: big ? (final.jackpot ? 34 : 20) : 0 }, (_, k) => ({ x: WIN_X[wins[k % 3]] + WIN_W / 2 + (rand() - 0.5) * 70, y: WIN_CY + 10, at: (k % 3) * 90 + rand() * (final.jackpot ? 420 : 200), vx: (rand() - 0.5) * 360, vy: -230 - rand() * 210, r: 9 + rand() * 6, turn: rand() * 6, spin: 7 + rand() * 9 }));
  const coins = [...spout, ...Array.from({ length: final.jackpot ? 34 : 0 }, () => ({ x: 20 + rand() * 560, y: -18, at: 1000 + rand() * 900, vy: 60 + rand() * 120, vx: (rand() - 0.5) * 60, r: 9 + rand() * 7, turn: rand() * 6, spin: 6 + rand() * 8 }))];
  const money = k => (net === 0 ? final.right : `${net > 0 ? '+' : ''}${Math.round(net * k)} XP`);
  let before = null; // 결과가 나오기 직전의 장면
  const result = u => {
    if (!before) { scene(last + SETTLE - STEP); before = keep(); }
    const k = easeOut(u / (big ? 900 : 520), 2);
    paintSlot({ ...final, right: money(k), badge: u > 90 ? final.badge : '' });
    if (wins.length) {
      wins.forEach((i, n) => { const v = u - (big ? n * 90 : 0); if (v >= 0) bulge(p, i, 1 + 0.26 * Math.exp(-v / 190) * Math.cos(v / 85)); });
      const on = big ? smooth(u / 140) * (1 - smooth((u - show + 700) / 620)) : 0;
      if (on > 0) {
        if (final.jackpot && look === 'plain') parts.topText(p, u < BANNER_MS ? '' : 'JACKPOT !', { size: 26, color: Math.floor(u / 140) % 2 ? ['#ffffff', '#ffe98a'] : ['#fffbe0', '#ffd23f'] });
        const still = keep();
        dimAround(p, 1 - 0.45 * on);
        rays(p, p.w / 2, WIN_CY * SCALE, look === 'plain' ? GOLD : skin.win, (final.jackpot ? 0.7 : 0.45) * on, u / 420, { beams: 16, reach: 300, core: 0.1, crisp: 3 });
        keepFront(p, still);
      }
      wins.forEach((i, n) => {
        const v = u - (big ? n * 90 : 0);
        if (v < 0) return;
        flash(p, i, WHITE, 0.85 * (1 - clamp01(v / 300)) ** 2);
        frameLight(p, { ...BOXES[i], w: BOXES[i].w + 8, h: BOXES[i].h + 8, r: 14 }, final.jackpot ? GOLD : skin.win, { line: 0, reach: 12 + 20 * easeOut(v / 260), power: 0.85, alpha: (1 - smooth((v - 250) / (show - 450))) * (0.75 + 0.25 * Math.cos(v / 85)) });
      });
      for (const b of bits) {
        const q = (u - b.at) / 340, at = k => [b.x + Math.cos(b.a) * (58 + b.far * easeOut(k, 2)), b.y + Math.sin(b.a) * (50 + b.far * 0.75 * easeOut(k, 2))], s = (u - b.at - b.wait) / 380;
        if (q > 0 && q < 1) streak(p, ...at(Math.max(0, q - 0.3)), ...at(q), b.w * (1 - q * 0.5), b.color, 1 - q * q);
        if (s > 0 && s < 1) twinkle(p, b.x + Math.cos(b.a * 2.3) * 78, b.y + Math.sin(b.a * 2.3) * 62, b.r * Math.sin(s * Math.PI), b.color, 1, s * 0.5);
      }
      for (const c of coins) { const s = (u - c.at) / 1000; if (s > 0) coin(p, c.x + c.vx * s, c.y + c.vy * s + (c.vy < 0 ? 640 : 420) * s * s, c.r, c.turn + c.spin * s, skin.coin, 1 - smooth((u - show + 380) / 340)); }
      if (big && u < 340) shake(p, Math.sin(u / 14) * (final.jackpot ? 4 : 2.5) * (1 - u / 340), Math.cos(u / 11) * (final.jackpot ? 3 : 2) * (1 - u / 340));
    }
    const near = smooth(u / 170);
    if (near < 1) for (let y = 0, i = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { // 아래 판의 글자는 겹쳐 보이지 않게 바로 바꾼다
      const words = y > (BOTTOM_PLATE_Y + 4) * SCALE && y < (BOTTOM_PLATE_Y + PLATE_H - 4) * SCALE && x > 88 * SCALE && x < 512 * SCALE;
      for (let c = 0; c < 3; c++, i++) if (!words) p.buf[i] = before[i] + (p.buf[i] - before[i]) * near;
    }
    if (final.jackpot) wash(p, WHITE, 0.92 * (1 - clamp01(u / 320)) ** 1.6);
    if (final.jackpot && u < BANNER_MS) banner(p, u, look);
  };

  const scene = t => {
    if (t < lead) intrude(t); else if (t >= last + SETTLE) { if (t >= end) paintSlot(final); else result(t - last - SETTLE); } else if (reroll != null) ignite(t); else rolling(t);
    return p.buf;
  };

  const cuts = [...new Set([0, lead, wall ? ERODE[1] : 0, reroll != null ? IGNITE : 0, last + SETTLE, end])].sort((a, b) => a - b); // 분위기가 바뀌는 자리마다 색을 새로 고른다
  const copy = t => Buffer.from(scene(t)), shots = [], looks = [];
  for (let c = 0; c + 1 < cuts.length; c++) {
    const [a, b] = [cuts[c], cuts[c + 1]];
    looks.push([shots.length, () => [0, 0.06, 0.2, 0.35, 0.5, 0.65, 0.8, 1].map(k => copy(k === 1 ? (b === end ? end : b - STEP) : a + (b - a) * k))]);
    for (let t = a; t < b; t += STEP) shots.push([Math.min(STEP, b - t), () => scene(t)]);
  }
  looks.push([shots.length, () => [copy(end)]]); // 가장 오래 보이는 장면이라 색을 따로 고른다
  shots.push([STEP, () => scene(end)]);
  return record(p.w, p.h, { lossy: 300, part }, shots, looks);
}
const hexOf = c => `#${c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

module.exports = { spin, playMs };
