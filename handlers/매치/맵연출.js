// 맵연출.js — 🗺️ 맵 추첨 연출을 움직이는 그림(GIF) 한 장으로 그린다.
// 맵 카드가 슬롯처럼 옆으로 흘러가다 느려져 당첨 맵에서 잠기고, 번쩍하며 이름이 박힌 결과 그림으로 넘어간다.
// 재료: assets/맵/카드/<게임>/<키>.png · assets/맵/연출/배경_<게임>.png (scripts/맵연출이미지.py) · assets/맵/결과/<게임>/<키>.jpg
const fs = require('fs');
const path = require('path');
const { Painter } = require('../레이드/그림판');
const { decodePng } = require('../공통/이모지그림');
const { decodeJpg } = require('../공통/jpg');
const { createGif } = require('../공통/움짤');
const { mapResultFile, SPIN } = require('./맵');

const ASSET = path.join(__dirname, '..', '..', 'assets', '맵');
const W = 512, H = 288;                       // 디스코드가 보여 주는 크기에 맞춘다(크면 받는 데 오래 걸려 연출이 늦게 시작한다)
const CW = 155, CH = 192, PITCH = 171;        // 카드 크기와 간격
const CX = W / 2, CY = 164;                   // 가운데 칸의 중심
const TOP = 50;                               // 이 위는 제목 자리(번지지 않는다)
const GROW = 0.16;                            // 가운데 칸에 온 카드는 이만큼 커진다
const ACCENT = { valorant: [253, 69, 86], overwatch: [250, 156, 30] };
const WHITE = [255, 255, 255];

const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = t => { const v = clamp01(t); return v * v * (3 - 2 * v); };
const easeOut = (t, p = 3) => 1 - (1 - clamp01(t)) ** p;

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
// 화면 전체를 한 색 쪽으로 섞는다
function wash(p, color, a) {
  if (a <= 0) return;
  for (let i = 0; i < p.buf.length; i += 3) for (let c = 0; c < 3; c++) p.buf[i + c] += (color[c] - p.buf[i + c]) * a;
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
// 가운데 칸 테두리와 바깥으로 번지는 빛
function frameLight(p, w, h, color, { line = 3, reach = 12, power = 0.45 } = {}) {
  const hw = w / 2, hh = h / 2, r = 11;
  for (let y = Math.max(0, Math.floor(CY - hh - reach)); y < Math.min(H, CY + hh + reach); y++) for (let x = Math.max(0, Math.floor(CX - hw - reach)); x < Math.min(W, CX + hw + reach); x++) {
    const qx = Math.abs(x + 0.5 - CX) - hw + r, qy = Math.abs(y + 0.5 - CY) - hh + r, d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    const a = d >= reach || d <= -line - 1 ? 0 : d > 0 ? power * (1 - d / reach) ** 2 + (1 - clamp01(d)) * (1 - power) : clamp01(d + line + 1);
    if (a > 0) p.blend((y * W + x) * 3, color, a);
  }
}
// 카드 뒤에서 퍼지는 빛줄기. 칸마다의 각도와 거리는 늘 같아 한 번만 잰다
let polar = null;
function rays(p, color, power, turn) {
  polar ??= Float32Array.from({ length: W * H * 2 }, (_, i) => { const n = i >> 1, dx = n % W - CX, dy = Math.floor(n / W) - CY; return i & 1 ? clamp01(1.15 - Math.hypot(dx, dy) / 320) : Math.atan2(dy, dx) * 12; });
  for (let n = 0; n < W * H; n++) {
    const beam = 0.5 + 0.5 * Math.sin(polar[n * 2] + turn), a = power * beam * beam * polar[n * 2 + 1];
    if (a > 0.01) p.blend(n * 3, color, a);
  }
}
// 터져 나가는 불티. t: 0~1
function sparks(p, color, t) {
  let seed = 11;
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 34; i++) {
    const a = rand() * Math.PI * 2, far = 90 + rand() * 210, size = 1 + rand() * 2.4, go = easeOut(t, 2.4), x = CX + Math.cos(a) * (70 + far * go), y = CY + Math.sin(a) * (60 + far * 0.75 * go) + 40 * t * t;
    p.circle(x, y, size * (1 - t * 0.7), i % 3 ? color : '#ffffff', 1 - t);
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
function spin(game, { strip, stop, shift = 0 }) {
  const key = strip[stop], accent = ACCENT[game] ?? ACCENT.overwatch, hex = `#${accent.map(v => v.toString(16).padStart(2, '0')).join('')}`;
  const p = new Painter(W, H, 1), back = load(path.join(ASSET, '연출', `배경_${game}.png`));
  p.clear('#0c0f16');
  place(p, back, W / 2, H / 2 - 8, W, H + 16);
  const empty = Buffer.from(p.buf), ground = () => empty.copy(p.buf);
  const box = pop => [CW * (1 + GROW + pop) + 4, CH * (1 + GROW + pop) + 4];
  const glide = SPIN.roll - SPIN.settle, where = t => (stop + shift) * easeOut(clamp01(t / glide) ** 1.2, 3) - shift * smooth((t - glide) / SPIN.settle); // 빠르게 흐르다 마지막 한 장은 천천히
  const gif = createGif(W, H, { lossy: SPIN.lossy });

  // 1) 흘러가다 느려진다
  const rolling = (t, dt) => {
    ground();
    const at = where(t), step = at - where(Math.max(0, t - dt));
    reel(p, game, strip, at, step);
    const beat = Math.abs(Math.cos(at * Math.PI)); // 카드가 가운데를 지날 때마다 테두리가 살짝 밝아진다
    frameLight(p, ...box(0), accent, { power: 0.3 + 0.3 * beat });
    return p.buf;
  };
  // 2) 당첨 맵에서 잠긴다: 옆 카드가 어두워지고 빛줄기와 불티가 터진다
  const locking = t => {
    const u = t / SPIN.lock, pop = 0.1 * Math.sin(Math.min(1, u * 1.6) * Math.PI) + 0.05 * smooth(u);
    ground();
    rays(p, accent, 0.5 * smooth(u * 5) * (1 - 0.5 * u), u * 2.2);
    reel(p, game, strip, stop, 0, { side: 0.35, pop });
    frameLight(p, ...box(pop), WHITE.map((v, c) => v + (accent[c] - v) * smooth(u * 2)), { line: 4, reach: 26, power: 0.8 });
    sparks(p, hex, clamp01(u * 1.1));
    wash(p, WHITE, 0.65 * (1 - smooth(u * 4)));
    return p.buf;
  };
  // 3) 번쩍하며 결과 그림으로 넘어간다
  let result = null;
  try { result = decodeJpg(fs.readFileSync(mapResultFile(game, key))); } catch (err) { console.error('맵 결과 그림을 읽지 못함:', err.message); }
  const showing = t => {
    const u = t / SPIN.show, size = 1 + 0.16 * (1 - easeOut(u, 3));
    if (!result) return locking(SPIN.lock);
    place(p, result, W / 2, H / 2, W * size, H * size);
    wash(p, WHITE, (1 - easeOut(u, 2.2)) * 0.95);
    return p.buf;
  };

  const copy = buf => Buffer.from(buf);
  gif.palette([0.1, 0.25, 0.4, 0.55, 0.75, 1].map(u => copy(rolling(u * SPIN.roll, 0))).concat(copy(locking(0)), copy(locking(SPIN.lock * 0.4))));
  for (let t = 0; t < SPIN.roll; t += SPIN.step) gif.add(rolling(t, SPIN.step), SPIN.step);
  for (let t = 0; t < SPIN.lock; t += SPIN.step) gif.add(locking(t), SPIN.step);
  gif.palette([0, 0.25, 1, 1].map(u => copy(showing(u * SPIN.show))));
  for (let t = 0; t <= SPIN.show; t += SPIN.step) gif.add(showing(t), SPIN.step);
  return gif.done();
}

module.exports = { spin };
