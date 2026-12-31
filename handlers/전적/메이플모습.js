// 메이플모습.js — 넥슨이 주는 캐릭터 그림(300×300 도트)에서 얼굴과 전적 대결에 크게 넣을 그림을 잘라 둔다.
// 서 있는 자리가 늘 같아서(발끝이 가운데 아래) 모자·무기·날개가 커도 얼굴은 언제나 같은 칸에 있다. 도트라서 정수배로만 키운다.
// 그림 주소에 캐릭터의 생김새가 그대로 들어 있어 파일 이름은 주소를 해시한 값으로 한다. 받은 그림은 30일이 지나면 지우고 새로 받는다(넥슨 조건).
const fs = require('fs');
const crypto = require('crypto');
const { decodePng } = require('../공통/png');
const { encodePng } = require('./아이콘');

const FEET = [146 / 300, 201 / 300];                 // 그림에서 두 발 사이가 있는 자리(0~1)
const FACE = { box: [130, 133, 37, 37], zoom: 2 };   // 머리 판의 동그란 칸이 실제 74픽셀이라 딱 맞는다
const BIG = { box: [90, 100, 110, 110], zoom: 6 };   // 대결 카드
const KEEP_MS = 30 * 24 * 60 * 60 * 1000, DAY_MS = 24 * 60 * 60 * 1000;

// 그림의 [x, y, w, h] 부분을 점 하나당 zoom×zoom 칸으로 키운 PNG
function cut(png, { box: [x0, y0, w, h], zoom }) {
  const src = decodePng(png), out = Buffer.alloc(w * h * zoom * zoom * 4);
  for (let y = 0; y < h * zoom; y++) for (let x = 0; x < w * zoom; x++) {
    const sx = x0 + Math.floor(x / zoom), sy = y0 + Math.floor(y / zoom);
    if (sx < src.w && sy < src.h) src.data.copy(out, (y * w * zoom + x) * 4, (sy * src.w + sx) * 4, (sy * src.w + sx) * 4 + 4);
  }
  return encodePng(out, w * zoom, h * zoom);
}

function createLook({ statics }) {
  const raw = url => (url ? statics.urlIcon('maple-look', crypto.createHash('sha1').update(url).digest('hex').slice(0, 24), url) : null);
  // 자른 그림을 원본 옆에 둔다. 실패하면 null
  function piece(file, name, part) {
    if (!file) return null;
    const out = file.replace(/\.png$/, `-${name}.png`);
    try {
      if (!fs.existsSync(out)) fs.writeFileSync(out, cut(fs.readFileSync(file), part));
      return out;
    } catch {
      return null;
    }
  }
  // 캐릭터 그림 주소 → { files: { body, face }, at: 발끝 자리 }
  async function of(url) {
    const body = await raw(url);
    return { files: { body, face: piece(body, 'face', FACE) }, at: FEET };
  }
  const big = async url => piece(await raw(url), 'big', BIG);
  function clean() {
    for (const kind of ['maple-look', 'maple-icon']) statics.prune(kind, KEEP_MS);
  }
  setInterval(clean, DAY_MS).unref?.();
  return { of, big, clean };
}

module.exports = { createLook, cut };
