// 그림검사.js — 전적 그림 테스트가 같이 쓰는 검사: 그린 글자를 모아 크기·위치·겹침을 확인한다. --save 를 주면 tests/전적/out/ 에 저장한다.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { Painter } = require(path.join(root, 'handlers', '레이드', '그림판.js'));
const { decodePng } = require(path.join(root, 'handlers', '공통', 'png.js'));

const drawn = [];
const { text } = Painter.prototype;
Painter.prototype.text = function (font, s, x, y, o = {}) {
  const w = this.textWidth(font, String(s), o.size ?? 16);
  if (!o.under) drawn.push({ // under: 글자 테두리로 겹쳐 그린 것
    s: String(s), x, y, size: o.maxWidth && w > o.maxWidth ? o.size * o.maxWidth / w : o.size ?? 16, w: Math.min(w, o.maxWidth ?? w), align: o.align ?? 'center' });
  return text.call(this, font, s, x, y, o);
};
const save = process.argv.includes('--save');

// check(이름, 보기) → 그린 글자를 줄로 이은 것. 디스코드는 그림을 550×350 안에 맞춰 줄이므로, 글자 크기는 줄어든 화면 기준으로 잰다.
// 본문 글자는 10px 이상이어야 한다(폭을 넘어 줄어드는 긴 이름만 minSize 로 봐준다).
const SHOWN = [550, 350], SCALE = 0.8;
function checker(render, prefix) {
  return (name, view, { minSize = 10 } = {}) => {
    drawn.length = 0;
    const png = render(view);
    assert.ok(Buffer.isBuffer(png), `${name}: 그림이 나와야 한다`);
    const { w, h } = decodePng(png);
    const W = w / SCALE, H = h / SCALE, shown = Math.min(SHOWN[0] / W, SHOWN[1] / H);
    assert.ok(W <= 1120 && H <= 713 && W / H > 1.4, `${name}: ${W}x${H} — 가로로 넓어야 디스코드에서 크게 보인다`);
    assert.ok(png.length < 600 * 1024, `${name}: ${Math.round(png.length / 1024)}KB`);
    const boxes = [];
    for (const t of drawn) {
      if (!t.s) continue;
      assert.ok(!/NaN|undefined|null|Infinity/.test(t.s), `${name}: 잘못된 글자 "${t.s}"`);
      assert.ok(t.size * shown >= minSize, `${name}: "${t.s}" 글자가 화면에서 너무 작음(${(t.size * shown).toFixed(1)}px)`);
      const left = t.align === 'center' ? t.x - t.w / 2 : t.align === 'right' ? t.x - t.w : t.x;
      assert.ok(left >= 0 && left + t.w <= W && t.y > 0 && t.y < H, `${name}: "${t.s}" 가 그림 밖으로 나감`);
      const box = { s: t.s, x0: left, x1: left + t.w, y0: t.y - t.size * 0.4, y1: t.y + t.size * 0.4 };
      for (const b of boxes) assert.ok(box.x0 >= b.x1 || box.x1 <= b.x0 || box.y0 >= b.y1 || box.y1 <= b.y0, `${name}: "${t.s}" 와 "${b.s}" 가 겹침`);
      boxes.push(box);
    }
    if (save) { fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'out', `${prefix}-${name}.png`), png); }
    return drawn.map(t => t.s).join('\n');
  };
}
const has = (out, ...wants) => { for (const w of wants) assert.ok(out.includes(w), `"${w}" 가 없음:\n${out}`); };

module.exports = { checker, has, drawn };
