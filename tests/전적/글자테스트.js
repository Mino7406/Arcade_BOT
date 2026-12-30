// 그림판 글자 테스트: node tests/전적/글자테스트.js
// 나눔고딕에 없는 글자(예: 그리스 문자 ω)가 물음표 대신 대체 폰트(DejaVu Sans)로 그려지는지, 처진 영문이 제자리에 놓이는지 확인한다.
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { Painter, loadFont } = require(path.join(root, 'handlers', '레이드', '그림판.js'));

const FONTS = path.join(root, 'assets', 'fonts');
const draw = (font, text) => {
  const p = new Painter(120, 40, 1);
  p.clear('#000000');
  p.text(font, text, 8, 20, { size: 28, color: '#ffffff', align: 'left' });
  return Buffer.from(p.buf);
};

// 대체 폰트가 없으면 ω 는 ? 로 바뀐다(예전 동작)
const plain = loadFont(path.join(FONTS, 'NanumGothic-Regular.ttf'));
assert.ok(draw(plain, 'ω').equals(draw(plain, '?')), '대체 폰트 없이는 ω 가 ? 와 같게 그려짐');

// 대체 폰트를 달면 ω 가 자기 모양으로 그려진다
const withFallback = loadFont(path.join(FONTS, 'NanumGothic-Bold.ttf'));
withFallback.fallback = loadFont(path.join(FONTS, 'DejaVuSans.ttf'));
assert.ok(!draw(withFallback, 'ω').equals(draw(withFallback, '?')), '대체 폰트가 있으면 ω 는 ? 가 아님');
assert.ok(!draw(withFallback, 'OωO').equals(draw(withFallback, 'O?O')), '섞인 글자도 ω 만 대체 폰트로');
assert.ok(draw(withFallback, 'OωO').some(v => v > 0), '비어 있지 않음');

// 한글·영문은 원래 폰트 그대로(대체 폰트를 달아도 모양이 바뀌지 않는다)
const same = loadFont(path.join(FONTS, 'NanumGothic-Regular.ttf'));
const before = draw(same, '전적 Mino 123');
same.fallback = loadFont(path.join(FONTS, 'DejaVuSans.ttf'));
assert.ok(draw(same, '전적 Mino 123').equals(before), '원래 폰트에 있는 글자는 그대로');
// 어느 폰트에도 없는 글자는 여전히 ?
assert.ok(draw(same, '\u{1F600}').equals(draw(same, '?')) || draw(same, '\u{1F600}').every(v => v === 0), '이모지는 그리지 않거나 ?');

// 나눔고딕 파일에서 몇몇 영문이 아래로 처져 있다(얇은 글꼴 i j I J Y, 굵은 글꼴 i). 옆 글자와 같은 줄에 놓여야 한다
const span = (font, ch) => { // 그려진 글자의 [맨 윗줄, 맨 아랫줄]
  const p = new Painter(300, 400, 1);
  p.clear('#000000');
  p.text(font, ch, 20, 200, { size: 200, color: '#ffffff', align: 'left' });
  const rows = Array.from({ length: 400 }, (_, y) => y).filter(y => { for (let x = 0; x < 300; x++) if (p.buf[(y * 300 + x) * 3] > 127) return true; return false; });
  return [rows[0], rows[rows.length - 1]];
};
for (const name of ['Regular', 'Bold']) {
  const font = loadFont(path.join(FONTS, `NanumGothic-${name}.ttf`));
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, `${name} ${what}: ${a} ≠ ${b}`);
  near(span(font, 'i')[1], span(font, 'n')[1], 'i 와 n 의 아랫줄');
  near(span(font, 'j')[1], span(font, 'y')[1], 'j 와 y 의 아랫줄');
  for (const c of 'IY') { near(span(font, c)[0], span(font, 'H')[0], `${c} 와 H 의 윗줄`); near(span(font, c)[1], span(font, 'H')[1], `${c} 와 H 의 아랫줄`); }
  near(span(font, 'J')[0], span(font, 'H')[0], 'J 와 H 의 윗줄');
}
console.log('글자 테스트 통과');
