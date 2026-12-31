// 전적 비교 연출 테스트: node tests/전적/비교연출테스트.js — 움직이는 그림이 언제나 결과 그림에서 끝나는지, 길이와 크기가 알맞은지, 숫자가 바르게 올라가는지
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { spin, playMs, roll } = require(path.join(root, 'handlers', '전적', '비교연출.js'));
const { renderCompare } = require(path.join(root, 'handlers', '전적', '비교그림.js'));
const { decodePng } = require(path.join(root, 'handlers', '공통', 'png.js'));
const { readGif } = require('../움짤읽기.js');
const { drawn } = require('./그림검사.js');

// ── 올라가는 숫자 ── 자릿수·쉼표·단위는 그대로 두고 숫자만 오른다
assert.deepStrictEqual([0, 0.5, 1].map(k => roll('1,234', k)), ['0', '617', '1,234']);
assert.deepStrictEqual([0, 0.5, 1].map(k => roll('4.62', k)), ['0.00', '2.31', '4.62']);
assert.deepStrictEqual([-0.2, 0.5, 1.3].map(k => roll('57%', k)), ['0%', '29%', '57%'], '정해진 때를 벗어나도 넘치지 않는다');
assert.deepStrictEqual(['Perfect', '-'].map(s => roll(s, 0.4)), ['Perfect', '-'], '숫자가 아니면 그대로');

// ── 한 판 ── 항목마다 [왼쪽, 오른쪽]
const HERO = { opt: { size: 1.5, focus: [0.5, 0.4], at: [0.5, 0.36], fade: [0.5, 0.78] } }, LABELS = ['승률', '평점', '킬관여', '분당 CS', '평균 데스'];
const view = (game, names, rows) => ({ game, footer: '최근 20판', sides: names.map((name, i) => ({ name, tier: '골드 2', hero: HERO, stats: rows.map(([a, b], n) => { const text = [a, b][i]; return { label: LABELS[n], text, low: n === 4, value: text === '-' ? null : text === 'Perfect' ? Infinity : parseFloat(text.replace(/,/g, '')) }; }) })) });
const CASES = {
  '왼쪽이 이김': view('lol', ['Mino', '상대편'], [['60%', '45%'], ['3.10', '2.95'], ['52%', '52%'], ['7.1', '8.4'], ['4.2', '5.9']]),
  '오른쪽이 모두 이김': view('valorant', ['가나다라마바사아자차카타파하가나', 'B'], [['41%', '100%'], ['0.90', 'Perfect'], ['3%', '99%'], ['1,204', '12,345'], ['9.9', '0.0']]),
  비김: view('er', ['Mino', 'Jett'], [['50%', '40%'], ['2.10', '2.10'], ['-', '61%'], ['-', '-'], ['6.0', '5.0']]),
};
const len = {};
for (const [name, v] of Object.entries(CASES)) {
  drawn.length = 0;
  const before = renderCompare(v), gif = spin(v), png = decodePng(before), gaps = [];
  // 결과 그림과의 평균 차이: 첫 장면과 마지막 장면
  const { w, h, loops, frames } = readGif(gif, ({ rgb }, n) => { let sum = 0; for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) sum += Math.abs(rgb[i] - png.data[j]) + Math.abs(rgb[i + 1] - png.data[j + 1]) + Math.abs(rgb[i + 2] - png.data[j + 2]); gaps[n] = sum / rgb.length; });
  assert.ok(!loops && w === png.w && h === png.h, `${name}: 결과 그림과 같은 크기로 한 번만 돈다`);
  assert.ok(gif.length < 4 * 1024 * 1024, `${name}: ${Math.round(gif.length / 1024)}KB`);
  assert.deepStrictEqual([frames[0].x, frames[0].y, frames[0].w, frames[0].h], [0, 0, w, h], `${name}: 첫 장면은 그림 전체`);
  assert.ok(gaps[0] > 5 && gaps.at(-1) < 4, `${name}: 결과는 끝에만 나온다(첫 장면 차이 ${gaps[0].toFixed(1)}, 마지막 ${gaps.at(-1).toFixed(1)})`);
  assert.ok(frames.every(f => f.ms >= 20) && frames.length > 60, `${name}: 장면 ${frames.length}장, 가장 짧은 간격 ${Math.min(...frames.map(f => f.ms))}ms`);
  len[name] = frames.slice(0, -1).reduce((t, f) => t + f.ms, 0);
  assert.ok(len[name] <= playMs(v) + 100 && len[name] > playMs(v) - 600, `${name}: 길이 ${len[name]}ms(알린 길이 ${playMs(v)}ms)`); // 끝에 움직임이 없는 만큼은 마지막 장면에 합쳐져 조금 짧다
  for (const t of drawn) { assert.ok(!/NaN|undefined|null|Infinity/.test(t.s), `${name}: 잘못된 글자 "${t.s}"`); assert.ok(t.x - t.w / 2 > -20 && t.x + t.w / 2 < 1140, `${name}: "${t.s}" 가 그림 밖으로 나감`); }
  assert.ok(renderCompare(v).equals(before), `${name}: 연출을 그린 뒤에도 결과 그림은 그대로`);
  if (name === '비김') assert.ok(spin(v).equals(gif), '같은 판은 같은 그림');
}
assert.ok(len.비김 < len['왼쪽이 이김'] - 1500, '비기면 우승 장면 없이 끝난다');
console.log(`전적 비교 연출 테스트 통과 — ${Object.entries(len).map(([k, ms]) => `${k} ${ms}ms`).join(', ')}`);
