// 이모지그림.js — assets/이모지/*.png (8비트 RGBA/RGB, 인터레이스 없음)를 레이드 그림판(Painter)에 찍는 작은 도구.
// 크기별로 한 번만 줄여(상자 평균) 보관한다. 읽기 실패하면 조용히 아무것도 안 그린다.
const fs = require('fs');
const path = require('path');
const { decodePng } = require('./png');

const DIR = path.join(__dirname, '..', '..', 'assets', '이모지');
const cache = new Map(); // file → { src, sized: Map }

function sizedIcon(file, size) {
  let e = cache.get(file);
  if (!e) {
    try { e = { src: decodePng(fs.readFileSync(path.join(DIR, file))), sized: new Map() }; } catch { e = { src: null, sized: new Map() }; }
    cache.set(file, e);
  }
  if (!e.src) return null;
  if (!e.sized.has(size)) {
    const { w, h, data } = e.src, out = new Float32Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const sx0 = Math.floor(x * w / size), sx1 = Math.max(sx0 + 1, Math.floor((x + 1) * w / size));
        const sy0 = Math.floor(y * h / size), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) * h / size));
        let r = 0, g = 0, b = 0, a = 0, n = 0;
        for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) {
          const i = (yy * w + xx) * 4, al = data[i + 3] / 255;
          r += data[i] * al; g += data[i + 1] * al; b += data[i + 2] * al; a += al; n++;
        }
        const o = (y * size + x) * 4;
        out[o] = a ? r / a : 0; out[o + 1] = a ? g / a : 0; out[o + 2] = a ? b / a : 0; out[o + 3] = a / n;
      }
    }
    e.sized.set(size, out);
  }
  return e.sized.get(size);
}

// 설계 좌표 (cx, cy) 가운데에 size(설계 크기) 정사각형으로 찍는다. p 는 Painter(p.s = 렌더 배율).
function drawEmojiFile(p, file, cx, cy, size) {
  const px = Math.round(size * p.s), img = sizedIcon(file, px);
  if (!img) return;
  const x0 = Math.round(cx * p.s - px / 2), y0 = Math.round(cy * p.s - px / 2);
  for (let y = 0; y < px; y++) {
    const yy = y0 + y;
    if (yy < 0 || yy >= p.h) continue;
    for (let x = 0; x < px; x++) {
      const xx = x0 + x, o = (y * px + x) * 4, a = img[o + 3];
      if (xx < 0 || xx >= p.w || a <= 0.01) continue;
      p.blend((yy * p.w + xx) * 3, [img[o], img[o + 1], img[o + 2]], a);
    }
  }
}

module.exports = { drawEmojiFile, decodePng };
