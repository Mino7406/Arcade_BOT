// 배경이미지.js — 전적 대결 그림의 배경을 미리 만들어 assets/배경/*.png 로 저장한다(봇은 이 PNG 를 그대로 깔기만 한다).
// 그 게임의 장면을 잘라 살짝 흐리고 어둡게 손질한 것이다.
// 실행: node scripts/배경이미지.js [lol|valorant|ow|er ...]   (인터넷에서 받는 원본이 있다)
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

function save(name, img) {
  const p = new Painter(W, H, 1);
  for (let i = 0; i < img.length; i++) p.buf[i] = Math.max(0, Math.min(255, Math.round(img[i])));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.png`), p.png({ smooth: true }));
  console.log(`${name}.png`, Math.round(fs.statSync(path.join(OUT, `${name}.png`)).size / 1024) + 'KB');
}
async function main(names) {
  for (const name of names.length ? names : Object.keys(SCENES)) save(name, await bake(SCENES[name]));
}
if (require.main === module) main(process.argv.slice(2));

module.exports = { SCENES, bake };
