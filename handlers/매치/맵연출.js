// 맵연출.js — 🗺️ 맵 추첨 연출을 움직이는 그림(GIF) 한 장으로 그린다.
// 맵 카드가 슬롯처럼 옆으로 흘러가다 느려져 당첨 맵에서 잠기고, 번쩍하며 이름이 박힌 결과 그림으로 넘어간다.
// 재료: assets/맵/카드/<게임>/<키>.png · assets/맵/연출/배경_<게임>.png (scripts/맵연출이미지.py) · assets/맵/결과/<게임>/<키>.jpg
const fs = require('fs');
const path = require('path');
const { Painter, loadFont } = require('../레이드/그림판');
const { decodePng } = require('../공통/이모지그림');
const { decodeJpg } = require('../공통/jpg');
const { record } = require('../공통/움짤');
const { WHITE, clamp01, smooth, easeOut, mix, dice, wash, frameLight, rays, twinkle, streak } = require('../공통/연출');
const { mapResultFile, SPIN } = require('./맵');

const ASSET = path.join(__dirname, '..', '..', 'assets', '맵');
const W = 512, H = 288;                       // 디스코드가 보여 주는 크기에 맞춘다(크면 받는 데 오래 걸려 연출이 늦게 시작한다)
const CW = 155, CH = 192, PITCH = 171;        // 카드 크기와 간격
const CX = W / 2, CY = 164;                   // 가운데 칸의 중심
const TOP = 50;                               // 이 위는 제목 자리(번지지 않는다)
const GROW = 0.16;                            // 가운데 칸에 온 카드는 이만큼 커진다
const ACCENT = { valorant: [253, 69, 86], overwatch: [250, 156, 30] };

const fontOf = name => loadFont(path.join(__dirname, '..', '..', 'assets', 'fonts', `Pretendard-${name}.ttf`)); // 전적 카드와 같은 글꼴(한 번 읽으면 함께 쓴다)
const cache = new Map(); // 파일 → { w, h, data } (맵 카드가 정해져 있어 다 들고 있어도 십수 MB)
function load(file) {
  if (!cache.has(file)) {
    let img = null;
    try { img = decodePng(fs.readFileSync(file)); } catch { /* 없으면 null — 그 자리는 빈 배경 */ }
    cache.set(file, img);
  }
  return cache.get(file);
}

// 그림을 (cx, cy) 가운데에 w×h 로 줄이거나 늘려 놓는다. bright 로 어둡게 하고, radius 만큼 모서리를 둥글린다
function place(p, img, cx, cy, w, h, { bright = 1, radius = 0 } = {}) {
  if (!img) return;
  const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2), x1 = Math.round(cx + w / 2), y1 = Math.round(cy + h / 2), kx = img.w / (x1 - x0), ky = img.h / (y1 - y0), { data } = img, b = p.buf;
  for (let y = Math.max(0, y0); y < Math.min(p.h, y1); y++) {
    const edge = Math.min(y - y0, y1 - 1 - y), cut = edge < radius ? Math.round(radius - Math.sqrt(radius * radius - (radius - edge - 0.5) ** 2)) : 0;
    const sy = Math.max(0, Math.min(img.h - 1.001, (y - y0 + 0.5) * ky - 0.5)), iy = Math.floor(sy), ty = sy - iy, row = iy * img.w * 4, below = iy + 1 < img.h ? img.w * 4 : 0;
    for (let x = Math.max(0, x0 + cut); x < Math.min(p.w, x1 - cut); x++) {
      const sx = Math.max(0, Math.min(img.w - 1.001, (x - x0 + 0.5) * kx - 0.5)), ix = Math.floor(sx), tx = sx - ix, o = row + ix * 4, i = (y * p.w + x) * 3;
      const a = (1 - tx) * (1 - ty) * bright, c = tx * (1 - ty) * bright, d = (1 - tx) * ty * bright, e = tx * ty * bright;
      for (let k = 0; k < 3; k++) b[i + k] = data[o + k] * a + data[o + 4 + k] * c + data[o + below + k] * d + data[o + below + 4 + k] * e;
    }
  }
}
// 가로 모션 블러(상자 평균). 빠르게 지나가는 장면을 부드럽게 보이게 한다
function motionBlur(p, y0, y1, r) {
  if (r < 1) return;
  const w = p.w, buf = p.buf, win = 2 * r + 1, row = Buffer.alloc(w * 3);
  for (let y = y0; y < y1; y++) {
    const base = y * w * 3;
    buf.copy(row, 0, base, base + w * 3);
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += row[Math.min(w - 1, Math.max(0, x)) * 3 + c];
      for (let x = 0; x < w; x++) {
        buf[base + x * 3 + c] = sum / win;
        sum += row[Math.min(w - 1, x + r + 1) * 3 + c] - row[Math.max(0, x - r) * 3 + c];
      }
    }
  }
}
// 터져 나가는 빛줄기와, 그 자리에 남아 반짝이다 꺼지는 별빛. t: 0~1
function sparks(p, color, t) {
  const rand = dice(10);
  for (let i = 0; i < 40; i++) {
    const a = (i + rand()) / 40 * Math.PI * 2, far = 120 + rand() * 260, wide = 2 + rand() * 3, q = clamp01(t / (0.4 + 0.3 * rand())), at = k => [CX + Math.cos(a) * (84 + far * easeOut(k, 2.2)), CY + Math.sin(a) * (92 + far * 0.7 * easeOut(k, 2.2))];
    if (q < 1) streak(p, ...at(Math.max(0, q - 0.22)), ...at(q), wide * (1 - q * 0.5), i % 3 ? color : '#ffffff', 1 - q * q);
  }
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, d = 110 + rand() * 190, wait = rand() * 0.45, u = (t - wait) / 0.5, big = 4 + rand() * 7;
    if (u > 0 && u < 1) twinkle(p, CX + Math.cos(a) * d * 1.1, CY - 6 + Math.sin(a) * d * 0.62 - 14 * u, big * Math.sin(u * Math.PI), i % 2 ? color : '#fff2d0', 1, u * 0.6);
  }
}

// offset 번째 카드가 가운데에 온 장면. step: 앞 장면보다 카드 몇 장을 지나왔는지(클수록 번진다)
function reel(p, game, strip, offset, step, { side = 1, pop = 0 } = {}) {
  const list = [];
  for (let k = Math.floor(offset - 3); k <= Math.ceil(offset + 3); k++) list.push([k, Math.abs(k - offset)]);
  for (const [k, far] of list.sort((a, b) => b[1] - a[1])) { // 먼 것부터
    const lit = smooth(1 - far), size = 0.9 + (GROW + 0.1 + pop) * lit, x = CX + Math.sign(k - offset) * (far * PITCH + 12 * Math.min(1, far));
    place(p, load(path.join(ASSET, '카드', game, `${strip[(k + strip.length) % strip.length]}.png`)), x, CY, CW * size, CH * size, { bright: (0.42 + 0.58 * lit) * (lit > 0.5 ? 1 : side), radius: 9 });
  }
  motionBlur(p, TOP, Math.min(H, CY + CH * 0.62 | 0), Math.min(26, Math.round(Math.abs(step) * PITCH * 0.22)));
}

// 카드 줄(strip)이 흘러가 stop 번째(당첨 맵)에서 멈추는 연출 → GIF Buffer. 길이는 맵.js 의 SPIN
// shift: 당첨 맵에서 이만큼 떨어진 곳에 먼저 멈췄다가 제자리를 찾아간다(+ 지나쳤다 돌아옴, − 앞 카드에서 멈추는 척)
function spin(game, { strip, stop, shift = 0 }, part) {
  const key = strip[stop], accent = ACCENT[game] ?? ACCENT.overwatch, hex = `#${accent.map(v => v.toString(16).padStart(2, '0')).join('')}`;
  const p = new Painter(W, H, 1), back = load(path.join(ASSET, '연출', `배경_${game}.png`));
  p.clear('#0c0f16');
  place(p, back, W / 2, H / 2 - 8, W, H + 16);
  // 배경 그림의 작은 글자(맵 추첨 · 추첨 중...)는 이 크기로 줄이면 뭉개져, 지우고 또렷하게 다시 쓴다
  for (let y = 0; y < TOP - 5; y++) for (let x = 126; x < W; x++) p.buf.copy(p.buf, (y * W + x) * 3, (y * W + 124) * 3, (y * W + 125) * 3);
  p.text(fontOf('ExtraBold'), '맵 추첨', 130, 26, { size: 17, color: hex, align: 'left' });
  const empty = Buffer.from(p.buf), ground = (word, color = '#c3cbdb') => { empty.copy(p.buf); p.text(fontOf('ExtraBold'), word, W - (word.startsWith('추첨') ? 82 : 58), 26, { size: 16, color, align: 'left' }); };
  const box = pop => ({ cx: CX, cy: CY, w: CW * (1 + GROW + pop) + 4, h: CH * (1 + GROW + pop) + 4 });
  const glide = SPIN.roll - SPIN.settle, where = t => (stop + shift) * easeOut(clamp01(t / glide) ** 1.2, 3) - shift * smooth((t - glide) / SPIN.settle); // 빠르게 흐르다 마지막 한 장은 천천히

  // 1) 흘러가다 느려진다
  const rolling = (t, dt) => {
    ground(`추첨 중${'.'.repeat(1 + Math.floor(t / 300) % 3)}`);
    const at = where(t), step = at - where(Math.max(0, t - dt));
    reel(p, game, strip, at, step);
    const beat = Math.abs(Math.cos(at * Math.PI)); // 카드가 가운데를 지날 때마다 테두리가 살짝 밝아진다
    frameLight(p, box(0), accent, { power: 0.3 + 0.3 * beat });
    return p.buf;
  };
  // 2) 당첨 맵에서 잠긴다: 옆 카드가 어두워지고 빛줄기와 불티가 터진다
  const locking = t => {
    const u = t / SPIN.lock, pop = 0.1 * Math.sin(Math.min(1, u * 1.6) * Math.PI) + 0.05 * smooth(u);
    ground('확정!', hex);
    rays(p, CX, CY, accent, 0.5 * smooth(u * 5) * (1 - 0.5 * u), u * 2.2);
    reel(p, game, strip, stop, 0, { side: 0.35, pop });
    frameLight(p, box(pop), mix(WHITE, accent, smooth(u * 2)), { line: 4, reach: 26, power: 0.8 });
    sparks(p, hex, clamp01(u * 1.1));
    wash(p, WHITE, 0.65 * (1 - smooth(u * 4)));
    return p.buf;
  };
  // 3) 당첨 카드가 화면 가득 펼쳐지며 결과 그림이 된다
  let result = null;
  try { result = decodeJpg(fs.readFileSync(mapResultFile(game, key))); } catch (err) { console.error('맵 결과 그림을 읽지 못함:', err.message); }
  const showing = t => {
    const u = t / SPIN.show, size = 1 + 0.16 * (1 - easeOut(u, 3)), open = smooth(u / 0.5), from = box(0.05);
    if (!result) return locking(SPIN.lock);
    if (open >= 1) place(p, result, W / 2, H / 2, W * size, H * size);
    else {
      locking(SPIN.lock); // 펼쳐지는 틀 바깥은 추첨 화면 그대로
      const card = Buffer.from(p.buf), x0 = (from.cx - from.w / 2) * (1 - open), x1 = from.cx + from.w / 2 + (W - from.cx - from.w / 2) * open, y0 = (from.cy - from.h / 2) * (1 - open), y1 = from.cy + from.h / 2 + (H - from.cy - from.h / 2) * open;
      place(p, result, W / 2, H / 2, W * size, H * size);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < x0 || x >= x1 || y < y0 || y >= y1) { const i = (y * W + x) * 3; p.buf[i] = card[i]; p.buf[i + 1] = card[i + 1]; p.buf[i + 2] = card[i + 2]; }
      frameLight(p, { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }, accent, { line: 4, reach: 26, power: 0.8 });
    }
    wash(p, WHITE, 0.5 * (1 - easeOut(u * 1.8, 2)));
    return p.buf;
  };

  const copy = buf => Buffer.from(buf), shots = [], looks = [[0, () => [0.1, 0.25, 0.4, 0.55, 0.75, 1].map(u => copy(rolling(u * SPIN.roll, 0))).concat(copy(locking(0)), copy(locking(SPIN.lock * 0.4)))]];
  for (let t = 0; t < SPIN.roll; t += SPIN.step) shots.push([SPIN.step, () => rolling(t, SPIN.step)]);
  for (let t = 0; t < SPIN.lock; t += SPIN.step) shots.push([SPIN.step, () => locking(t)]);
  looks.push([shots.length, () => [0, 0.2, 0.4, 1, 1, 1].map(u => copy(showing(u * SPIN.show)))]);
  for (let t = 0; t <= SPIN.show; t += SPIN.step) shots.push([SPIN.step, () => showing(t)]);
  return record(W, H, { lossy: SPIN.lossy, part }, shots, looks);
}

module.exports = { spin };
