// 룰렛 연출 테스트: node tests/룰렛연출테스트.js — 움직이는 그림이 어느 경우에나 결과 그림에서 끝나는지, 길이와 크기가 알맞은지, 릴이 제자리에서 멈추는지
const assert = require('assert');
const { spin, playMs } = require('../handlers/게임/룰렛연출');
const { renderSlot, paintSlot, parts: { SCALE, WIN_X, WIN_W, WIN_H, WIN_Y } } = require('../handlers/게임/룰렛그림');
const { resultSlot } = require('../handlers/게임/룰렛');
const { decodePng } = require('../handlers/공통/png');
const { readGif } = require('./움짤읽기');

const make = (reels, multiplier, bet = 100, o = {}) => {
  const net = Math.round(bet * multiplier) - bet, hacks = o.hacked ? 1 : 0;
  return { reels, from: ['🍋', '🔔', '🍒'], bet, net, seed: 7, hacked: false, wall: false, reroll: null, intro: false, ...o, final: resultSlot({ bet, net, reels, multiplier, hacks, gateway: !!o.wall, rerolled: o.reroll ?? null }) };
};
const CASES = {
  꽝: make(['💎', '🔔', '🍒'], 0),
  더블: make(['🍇', '🍋', '🍋'], 1.2),
  '앞 두 칸이 같음': make(['🍇', '🍇', '🍋'], 1.2),
  잭팟: make(['7️⃣', '7️⃣', '7️⃣'], 10, 300),
  '해킹 툴(침입부터)': make(['🔔', '🔔', '🔔'], 4, 100, { hacked: true, intro: true }),
  '해킹 툴(두 번째)': make(['💎', '🔔', '🍒'], 0, 100, { hacked: true }),
  블랙월: make(['7️⃣', '7️⃣', '7️⃣'], 10, 300, { wall: true }),
  역린: make(['🍋', '🍋', '🍒'], 1.2, 100, { reroll: 1 }),
  '해킹 툴 뒤 역린': make(['🍋', '🔔', '🍋'], 1.2, 100, { reroll: 2, hacked: true }),
};
// 두 그림(RGB)의 평균 차이
const gap = (a, b, step) => { let sum = 0, n = 0; for (let i = 0, j = 0; i < a.length; i += 3, j += step) { sum += Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]); n += 3; } return sum / n; };

const len = {};
for (const [name, view] of Object.entries(CASES)) {
  const gif = spin(view), { w, h, loops, frames } = readGif(gif), png = decodePng(renderSlot(view.final));
  assert.ok(!loops && w === png.w && h === png.h, `${name}: 결과 그림과 같은 크기로 한 번만 돈다`);
  assert.ok(gif.length < 3 * 1024 * 1024, `${name}: ${Math.round(gif.length / 1024)}KB`);
  const total = frames.slice(0, -1).reduce((t, f) => t + f.ms, 0);
  assert.ok(total <= playMs(view) + 40 && total > playMs(view) - 500, `${name}: 길이 ${total}ms(알린 길이 ${playMs(view)}ms)`); // 끝에 움직임이 없는 만큼은 마지막 장면에 합쳐져 조금 짧다
  assert.ok(gap(frames.at(-1).rgb, png.data, 4) < 4, `${name}: 마지막 장면이 결과 그림과 같다(차이 ${gap(frames.at(-1).rgb, png.data, 4).toFixed(2)})`);
  assert.ok(gap(frames[0].rgb, png.data, 4) > 5, `${name}: 처음부터 결과를 보여 주지 않는다`);
  assert.ok(frames.length > 40, `${name}: 장면 ${frames.length}장`);
  len[name] = total;
}
assert.ok(len['앞 두 칸이 같음'] > len.더블 + 1000, '앞의 두 칸이 같으면 마지막 릴을 더 끈다');
assert.ok(len.꽝 >= 4000, `릴이 도는 모습이 너무 빨리 끝나지 않는다(${len.꽝}ms)`);
assert.ok(len.잭팟 > len.꽝 + 2000, '크게 맞을수록 오래 보여 준다');

// 역린: 결과 그림에는 다시 돌린 칸의 테두리만 남는다. 빛줄기나 불씨가 심볼, 옆 칸, 위아래 판을 덮지 않는다
for (const [name, reels, multiplier, index] of [['꽝 난 칸', ['🔔', '🔔', '🍒'], 1.2, 2], ['맞은 칸', ['💎', '💎', '🍒'], 1.2, 1], ['세 칸이 맞음', ['🍇', '🍇', '🍇'], 3, 0]]) {
  const slot = rerolled => Buffer.from(paintSlot({ ...make(reels, multiplier).final, rerolled }).buf), plain = slot(null), marked = slot(index), edge = 10, w = 600 * SCALE, stray = [];
  let mark = 0;
  for (let i = 0; i < plain.length; i++) {
    if (plain[i] === marked[i]) continue;
    const x = (Math.floor(i / 3) % w + 0.5) / SCALE - WIN_X[index], y = (Math.floor(i / 3 / w) + 0.5) / SCALE - WIN_Y;
    if (x < -edge || x > WIN_W + edge || y < -edge || y > WIN_H + edge || (x > edge && x < WIN_W - edge && y > edge && y < WIN_H - edge)) stray.push([Math.round(x), Math.round(y)]); else mark++;
  }
  assert.ok(!stray.length, `역린(${name}): 테두리 밖에 그려진 점 ${stray.length}개`);
  assert.ok(mark > 1000, `역린(${name}): 다시 돌린 칸을 알아볼 수 있다`);
}

// 같은 판은 언제 그려도 같은 그림이고, 그리고 나서도 다른 그림이 달라지지 않는다
assert.ok(spin(CASES.더블).equals(spin(CASES.더블)), '같은 판은 같은 그림');
const before = Buffer.from(paintSlot(CASES.더블.final).buf);
spin(CASES.블랙월);
assert.ok(before.equals(paintSlot(CASES.더블.final).buf), '연출을 그린 뒤에도 결과 그림은 그대로');
console.log(`룰렛 연출 테스트 통과 — ${Object.keys(CASES).length}가지, ${Math.min(...Object.values(len))}~${Math.max(...Object.values(len))}ms`);
