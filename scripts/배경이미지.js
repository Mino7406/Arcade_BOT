// 배경이미지.js — 전적 대결·주간 결산 그림의 배경을 미리 만들어 assets/배경/*.png 로 저장한다(봇은 이 PNG 를 그대로 깔기만 한다).
// 전적 대결은 그 게임의 장면을 잘라 살짝 흐리고 어둡게 손질한 것, 주간 결산(주간.png)은 여기서 직접 그린 시상식 무대다.
// 실행: node scripts/배경이미지.js [lol|valorant|ow|er|maple|주간 ...]   (인터넷에서 받는 원본이 있다)
const fs = require('fs');
const path = require('path');
const { decodePng } = require('../handlers/공통/png');
const { decodeJpg } = require('../handlers/공통/jpg');
const { Painter } = require('../handlers/레이드/그림판');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'assets', '배경');
const W = 896, H = 570; // 장식.js 의 1120×712 를 0.8배로 그린 크기

// focus: 원본에서 그림의 at 자리에 올 지점(0~1), zoom: 원본 폭에서 쓸 비율. 나머지는 bake 참고
const SCENES = {
  lol: { // 소환사의 협곡 (라이엇 클라이언트 그림, CommunityDragon)
    src: 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/content/src/leagueclient/gamemodeassets/classic_sru/img/map-north.png',
    focus: [0.51, 0.5], at: [0.5, 0.48], light: 1.7, sat: 1.2, gamma: 1.05, soft: 2.2, veil: 0.48,
  },
  valorant: { src: 'assets/맵/valorant/ascent.jpg', focus: [0.5, 0.4], light: 0.8, gamma: 1.2 }, // 어센트
  ow: { src: 'assets/맵/overwatch/lijiang-tower.jpg', focus: [0.48, 0.45], veil: 0.45 }, // 리장 타워
  er: { // 브리핑 룸 (스팀 상점의 공식 화면)
    src: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1049590/e4eece820f000e25e858371382e732ba48e8e1d0/ss_e4eece820f000e25e858371382e732ba48e8e1d0.1920x1080.jpg',
    zoom: 0.75, focus: [0.5, 0.46], at: [0.5, 0.3], sigma: 1.6, veil: 0.45,
  },
  maple: { // 밤의 산 코메르츠 (스팀 상점의 공식 화면)
    src: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/216150/1aaa130b50578f59413608175703aee319a0f2d2/ss_1aaa130b50578f59413608175703aee319a0f2d2.1920x1080.jpg',
    zoom: 0.86, focus: [0.545, 0.5], at: [0.5, 0.52], light: 0.82, sigma: 1.6, soft: 4.5, veil: 0.7,
  },
};

const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = t => { const v = clamp01(t); return v * v * (3 - 2 * v); };
const each = fn => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) fn(x, y, (y * W + x) * 3); };

// ── 게임 장면 ──
async function read(src) {
  const buf = /^https:/.test(src) ? Buffer.from(await (await fetch(src)).arrayBuffer()) : fs.readFileSync(path.resolve(ROOT, src));
  return buf[0] === 0xff ? decodeJpg(buf) : decodePng(buf);
}
function crop({ w, h, data }, { zoom = 1, focus = [0.5, 0.5], at = [0.5, 0.5] }) {
  const k = Math.min(w * zoom / W, h / H), n = Math.max(1, Math.ceil(k * 2)), out = new Float32Array(W * H * 3);
  const x0 = Math.max(0, Math.min(w - W * k, focus[0] * w - at[0] * W * k)), y0 = Math.max(0, Math.min(h - H * k, focus[1] * h - at[1] * H * k));
  each((x, y, o) => {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { // 이웃 네 칸을 섞어 읽는다
      const sx = Math.max(0, Math.min(w - 1.001, x0 + (x + (i + 0.5) / n) * k - 0.5)), sy = Math.max(0, Math.min(h - 1.001, y0 + (y + (j + 0.5) / n) * k - 0.5));
      const ix = Math.floor(sx), iy = Math.floor(sy), tx = sx - ix, ty = sy - iy, a = (iy * w + ix) * 4, b = a + w * 4;
      for (let c = 0; c < 3; c++) out[o + c] += ((data[a + c] * (1 - tx) + data[a + 4 + c] * tx) * (1 - ty) + (data[b + c] * (1 - tx) + data[b + 4 + c] * tx) * ty) / (n * n);
    }
  });
  return out;
}
function blur(img, sigma) {
  const r = Math.ceil(sigma * 3), kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))), total = kernel.reduce((a, b) => a + b, 0);
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const from = img, next = new Float32Array(img.length);
    each((x, y, o) => {
      for (let i = -r; i <= r; i++) {
        const a = (Math.max(0, Math.min(H - 1, y + i * dy)) * W + Math.max(0, Math.min(W - 1, x + i * dx))) * 3, k = kernel[i + r] / total;
        next[o] += from[a] * k; next[o + 1] += from[a + 1] * k; next[o + 2] += from[a + 2] * k;
      }
    });
    img = next;
  }
  return img;
}
// 가운데 숫자 줄이 놓이는 자리(0 바깥 ~ 1 한가운데). 여기만 더 흐리고 어둡게 해서 글자가 잘 읽히게 한다
const rowsZone = (u, v) => smooth((0.205 - Math.abs(u - 0.5)) / 0.07) * smooth((v - 0.24) / 0.1) * (1 - smooth((v - 0.92) / 0.08));
// light: 밝기, sat: 색의 진하기, gamma: 1보다 크면 어두운 곳이 더 어둡다, sigma·soft: 흐린 정도(전체·숫자 줄), veil: 숫자 줄을 어둡게 하는 정도
async function bake({ src, sigma = 1.4, soft = 3.2, light = 1, sat = 1.15, gamma = 1.1, veil = 0.5, ...place }) {
  const sharp = crop(await read(src), place), near = blur(sharp, sigma), far = blur(sharp, soft), out = new Float32Array(W * H * 3);
  each((x, y, o) => {
    const u = x / (W - 1), v = y / (H - 1), z = rowsZone(u, v), k = light * (1 - veil * z) * (1 - 0.45 * smooth((v - 0.9) / 0.08));
    const px = [0, 1, 2].map(c => near[o + c] * (1 - z) + far[o + c] * z), gray = px[0] * 0.3 + px[1] * 0.59 + px[2] * 0.11;
    for (let c = 0; c < 3; c++) out[o + c] = 255 * clamp01((gray + (px[c] - gray) * sat) / 255) ** gamma * k;
  });
  return out;
}

// ── 시상식 무대 ── 빛을 더해 가며 그리고 마지막에 눌러 담는다(밝은 곳이 하얗게 뭉개지지 않게). 자리는 폭 · 높이를 1로 본다
function stage() {
  let seed = 20261228;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const light = new Float32Array(W * H * 3), add = (o, [r, g, b], k) => { light[o] += r * k; light[o + 1] += g * k; light[o + 2] += b * k; };
  const GOLD = [1, 0.68, 0.22], CYAN = [0.12, 0.62, 1], PINK = [1, 0.16, 0.62], VIOLET = [0.44, 0.22, 1], WHITE = [0.95, 0.96, 1];
  const FLOOR = 0.655; // 무대 바닥이 시작하는 높이
  // 옅은 연기: 부드러운 잡음 세 겹
  const grid = Array.from({ length: 4096 }, rand), at = (x, y) => grid[((y & 63) << 6) | (x & 63)];
  const noise = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), tx = smooth(x - ix), ty = smooth(y - iy); return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty; };
  const smoke = (u, v) => noise(u * 5, v * 4) * 0.55 + noise(u * 11 + 7, v * 9) * 0.3 + noise(u * 23 + 3, v * 19) * 0.15;

  // 바탕: 위는 남색, 가운데는 보라, 1위 뒤로 금빛
  each((x, y, o) => {
    const u = x / W, v = y / H, s = smoke(u, v), up = 1 - smooth(v / FLOOR);
    add(o, [0.02, 0.022, 0.07], 1); add(o, [0.34, 0.16, 1], 0.2 * (0.25 + s) * (1 - up * 0.45)); add(o, CYAN, 0.04 * up * s);
    add(o, [1, 0.55, 0.16], 0.4 * Math.exp(-(((u - 0.5) / 0.2) ** 2) - ((v - 0.34) / 0.3) ** 2) * (0.5 + 0.7 * s));
  });
  // 천장 조명과 빛줄기. [자리, 기울기, 색, 세기]
  const lamps = [[0.06, 0.5, CYAN, 0.8], [0.17, 0.3, VIOLET, 0.75], [0.29, 0.5, PINK, 0.55], [0.4, 0.14, GOLD, 0.8], [0.6, -0.14, GOLD, 0.8], [0.71, -0.5, PINK, 0.55], [0.83, -0.3, VIOLET, 0.75], [0.94, -0.5, CYAN, 0.8]];
  const ratio = H / W;
  each((x, y, o) => {
    const u = x / W, v = y / H * ratio;
    for (const [lx, tilt, color, power] of lamps) {
      const ly = 0.012 + 0.02 * Math.cos((lx - 0.5) * 5), dx = u - lx, dy = v - ly, n = Math.hypot(tilt, 1), along = (dx * tilt + dy) / n, off = Math.abs(dx - dy * tilt) / n;
      if (along > 0) { const wide = 0.006 + along * 0.105; add(o, color, power * 0.5 * Math.exp(-((off / wide) ** 2) * 1.6) * (0.4 + 0.9 * smoke(u, y / H)) * Math.exp(-along * 2.3) * smooth((FLOOR + 0.06 - y / H) / 0.16)); }
      const d = Math.hypot(dx, dy); add(o, WHITE, 0.0000075 * power / (d * d + 0.0000045) * 0.6); add(o, color, 0.16 * power * Math.exp(-d / 0.018));
    }
  });
  // 관객석의 흐린 불빛
  const dot = (cx, cy, r, color, k) => {
    for (let y = Math.max(0, Math.floor(cy - r - 1)); y <= Math.min(H - 1, cy + r + 1); y++) for (let x = Math.max(0, Math.floor(cx - r - 1)); x <= Math.min(W - 1, cx + r + 1); x++) {
      const d = Math.hypot(x - cx, y - cy); if (d < r + 1) add((y * W + x) * 3, color, k * clamp01(r + 1 - d) * (0.7 + 0.3 * (d / r) ** 3));
    }
  };
  for (let i = 0; i < 420; i++) {
    const near = rand() ** 2.2, v = FLOOR - 0.02 - rand() ** 1.5 * 0.27, pick = rand();
    dot(rand() * W, v * H, 1.3 + near * 8, pick < 0.4 ? GOLD : pick < 0.62 ? CYAN : pick < 0.8 ? PINK : WHITE, (0.07 + rand() * 0.22) * (1 - near * 0.55));
  }
  // 바닥: 위쪽 장면이 비치고, 한 점으로 모이는 빛줄이 깔린다
  const above = Float32Array.from(light);
  each((x, y, o) => {
    const v = y / H, t = (v - FLOOR) / (1 - FLOOR);
    if (t < 0) return;
    const from = Math.max(0, Math.round((FLOOR - (v - FLOOR) * 1.25) * H)), u = x / W - 0.5;
    let r = 0, g = 0, b = 0;
    for (let i = -7; i <= 7; i++) { const a = (from * W + Math.max(0, Math.min(W - 1, x + i * 3))) * 3; r += above[a]; g += above[a + 1]; b += above[a + 2]; }
    const k = 0.42 * (1 - 0.55 * t) / 15;
    light[o] = r * k; light[o + 1] = g * k; light[o + 2] = b * k;
    const depth = 0.05 / (t + 0.045), line = w => Math.exp(-((w - Math.round(w)) ** 2) / 0.0022);
    add(o, VIOLET, 0.3 * (line(u * depth * 22 + 0.5) * (0.35 + 0.65 * t) + line(depth * 9) * 0.55) * Math.exp(-((u / 0.42) ** 2)) * smooth(t * 9));
  });
  // 카드가 서 있는 둥근 무대의 테두리 빛
  each((x, y, o) => {
    const u = (x / W - 0.5) / 0.485, v = (y / H - 0.632) / 0.05, d = Math.hypot(u, v), side = clamp01(0.5 + u * 0.5), color = CYAN.map((c, i) => c + (PINK[i] - c) * side);
    if (v > -0.35) add(o, color, (1.5 * Math.exp(-(((d - 1) / 0.022) ** 2)) + 0.34 * Math.exp(-Math.abs(d - 1) / 0.12)) * smooth((v + 0.35) / 0.5));
    if (d < 1) add(o, GOLD, 0.2 * (1 - d) ** 0.8);
  });

  const out = new Float32Array(W * H * 3);
  each((x, y, o) => { const u = x / W - 0.5, v = y / H, edge = 1 - 0.35 * smooth((Math.abs(u) - 0.36) / 0.16); for (let c = 0; c < 3; c++) out[o + c] = 255 * (1 - Math.exp(-light[o + c] * 1.55 * edge)) ** 0.86; });
  // 종이 꽃가루: 멀리 있는 것은 작고 흐리다. 제목과 날짜 글자 자리는 피한다
  const colors = [[255, 214, 110], [255, 236, 180], [120, 214, 255], [255, 130, 190], [190, 160, 255], [255, 255, 255]];
  for (let i = 0; i < 190; i++) {
    const u = rand(), v = rand() ** 1.25 * 0.66, big = 1.6 + rand() ** 2 * 5.2, turn = rand() * Math.PI, flat = 0.25 + rand() * 0.75, color = colors[Math.floor(rand() * colors.length)], alpha = 0.35 + rand() * 0.55;
    if (v < 0.13 && (u < 0.25 || u > 0.72)) continue;
    const cx = u * W, cy = v * H, c = Math.cos(turn), s = Math.sin(turn), r = Math.ceil(big * 1.6);
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(H - 1, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, cx + r); x++) {
      const px = Math.abs((x - cx) * c + (y - cy) * s) - big, py = Math.abs((y - cy) * c - (x - cx) * s) - big * 0.55 * flat, a = alpha * clamp01(0.5 - Math.max(px, py));
      const o = (y * W + x) * 3; for (let k = 0; k < 3; k++) out[o + k] += (color[k] * (0.72 + 0.28 * flat) - out[o + k]) * a;
    }
  }
  return out;
}

function save(name, img) {
  const p = new Painter(W, H, 1);
  for (let i = 0; i < img.length; i++) p.buf[i] = Math.max(0, Math.min(255, Math.round(img[i])));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.png`), p.png({ smooth: true }));
  console.log(`${name}.png`, Math.round(fs.statSync(path.join(OUT, `${name}.png`)).size / 1024) + 'KB');
}
async function main(names) {
  for (const name of names.length ? names : [...Object.keys(SCENES), '주간']) save(name, name === '주간' ? stage() : await bake(SCENES[name]));
}
if (require.main === module) main(process.argv.slice(2));

module.exports = { SCENES, bake, stage };
