// 비교그림.js — 두 사람의 전적을 한눈에: 많이 한 캐릭터가 그려진 카드 두 장이 마주 보고, 가운데에 점수와 항목 다섯.
// 앞선 사람의 카드는 금테에 왕관을 쓰고, 항목마다 이긴 숫자만 금색으로 크게 나온다. view 의 모양은 비교.js 가 만든다.
const path = require('path');
const { decorRenderer, W, METAL, GOLD, WHITE, mix, smooth } = require('../공통/장식');
const { tintOf, headOf } = require('./꾸밈');
const { compareRows } = require('./비교집계');

const BACK = path.join(__dirname, '..', '..', 'assets', '배경'); // 게임마다의 배경(scripts/배경이미지.js 로 만든다)
const CARD_W = 330, CARD_H = 588, CARD_Y = 46, EDGE = 40, MID = W / 2;
const ROWS = 232, PITCH = 82, REACH = 168; // 항목 줄이 시작하는 높이와 간격, 가운데에서 숫자 바깥 끝까지
const BIG = 52, SMALL = 40, NUM_W = 106;   // 이긴 숫자 · 나머지 숫자의 크기, 숫자 칸의 폭
const SCORE_X = 78, SCORE_Y = 124;         // 점수: 가운데에서 떨어진 거리, 높이

// 그림이 실제로 시작하는 줄. 위가 반듯하게 잘린 그림은 그 줄을 카드 끝에 붙이고, 아니면 머리 위를 조금 비운다
function topOf({ w, h, data }) {
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 128) n++;
    if (n > w * 0.01) return [0.5, y / h - (n > w * 0.12 ? 0 : 0.06)];
  }
  return [0.5, 0];
}
const LOSE = ['#c4ccdd', '#a7b1c6', '#8893ab']; // 진 쪽 숫자
const FOCUS = { head: headOf, top: topOf };

// 두 사람의 카드에 쓸 색과 그림
const castOf = v => v.sides.map((s, i) => ({ ...s, file: s.hero.file, tint: tintOf(s.hero.file) ?? ['#4a6fb0', '#a8623c'][i], metal: mix(tintOf(s.emblem) ?? '#9aa5bb', '#ffffff', 0.12) }));
const cardX = i => (i ? W - EDGE - CARD_W : EDGE);

// ── 조각 ── 움직이는 그림(비교연출.js)이 같은 조각을 하나씩 보여 준다
function drawCard(d, s, i, first) {
  const { text, soft, fit } = d, x = cardX(i), mid = x + CARD_W / 2, base = CARD_Y + CARD_H, name = base - (s.emblem ? 142 : 104), { fade, focus, ...art } = s.hero.opt; // 엠블럼이 없는 게임은 이름을 그만큼 내려 쓴다
  d.card(x, CARD_Y, CARD_W, CARD_H, {
    file: s.file, tint: s.tint, color: s.metal, first, letter: [...s.name][0],
    art: { ...art, focus: FOCUS[focus] ?? focus, veil: fade && (t => 1 - smooth((t - fade[0]) / (fade[1] - fade[0]))) },
  });
  soft(fit(s.name, CARD_W - 40, 30), mid, name, { size: 48, color: WHITE, maxWidth: CARD_W - 40 });
  d.streak(mid - 110, name + 31, 220, 2, mix(first ? METAL.gold : s.metal, '#ffffff', 0.3), 0.8);
  text(s.tier, mid, name + 56, { size: 30, color: mix(s.metal, '#ffffff', 0.35), maxWidth: CARD_W - 40 });
  if (!s.emblem) return;
  if (s.circle) d.portrait(s.emblem, mid, base - 10, 78, {});
  else { d.plate(mid, base - 8, 40, first ? METAL.gold : s.metal, ['#262e40', '#0b0e15']); d.emblem(s.emblem, mid, base - 8, 84); }
}
const leader = ([a, b]) => (a === b ? null : a > b ? 0 : 1);
// 점수판. pop: 점수마다 커진 정도
function drawScore(d, score, pop = [1, 1]) {
  const lead = leader(score);
  [0, 1].forEach(i => d.soft(score[i], MID + (i ? SCORE_X : -SCORE_X), SCORE_Y, { size: 150 * pop[i], color: lead === null ? WHITE : lead === i ? GOLD : LOSE }));
  d.soft(':', MID, SCORE_Y - 10, { size: 90, color: LOSE });
}
const rowY = n => ROWS + n * PITCH + PITCH / 2;
function drawRow(d, r, n) {
  const { soft } = d, y = rowY(n);
  if (r.best !== null) d.glow(MID + (r.best ? REACH - 88 : 8 - REACH), y - 8, 80, 16, 8, 62, '#ffb42e', 0.3); // 이긴 숫자 뒤의 금빛
  if (n) d.streak(MID - 172, ROWS + n * PITCH - 1, 344, 2, '#a3afc9', 0.5);
  soft(r.label, MID, y, { font: 'semi', size: 26, color: '#ccd4e4', maxWidth: 116 });
  r.text.forEach((s, i) => soft(s, i ? MID + REACH : MID - REACH, y, {
    size: r.best === i ? BIG : SMALL, align: i ? 'right' : 'left', color: r.best === i ? GOLD : r.best === null ? WHITE : LOSE, maxWidth: NUM_W,
  }));
}
const drawStage = (d, v, cast) => d.scene(path.join(BACK, `${v.game}.png`), cast.map(s => s.tint));
const drawFooter = (d, v) => d.soft(v.footer, MID, 690, { font: 'semi', size: 21, color: '#aab3c6', maxWidth: W - 60 });

function draw(d, v) {
  const { rows, score } = compareRows(...v.sides), winner = leader(score), cast = castOf(v);
  drawStage(d, v, cast);
  cast.forEach((s, i) => { drawCard(d, s, i, winner === i); if (winner === i) d.wear(cardX(i) + CARD_W / 2, CARD_Y); });
  drawScore(d, score);
  rows.forEach((r, n) => drawRow(d, r, n));
  drawFooter(d, v);
}

module.exports = {
  renderCompare: decorRenderer('전적 대결', draw),
  parts: { draw, castOf, drawStage, drawCard, drawScore, drawRow, drawFooter, leader, cardX, rowY, CARD_W, CARD_H, CARD_Y, MID, REACH, ROWS, PITCH, SCORE_X, SCORE_Y, BIG, SMALL, NUM_W, LOSE },
};
