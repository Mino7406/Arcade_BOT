// 비교그림.js — 두 사람의 전적을 한눈에: 많이 한 캐릭터가 그려진 카드 두 장이 마주 보고, 가운데에 점수와 항목 다섯.
// 앞선 사람의 카드는 금테에 왕관을 쓰고, 항목마다 이긴 숫자만 금색으로 크게 나온다. view 의 모양은 비교.js 가 만든다.
const { decorRenderer, W, INK, mix, smooth } = require('../공통/장식');
const { tintOf, headOf } = require('./꾸밈');
const { compareRows } = require('./비교집계');

const CARD_W = 330, CARD_H = 588, CARD_Y = 46, EDGE = 40, MID = W / 2;
const ROWS = 232, PITCH = 82, REACH = 168; // 항목 줄이 시작하는 높이와 간격, 가운데에서 숫자 바깥 끝까지

function draw(d, v) {
  const { p, text, soft, fit } = d;
  const { rows, score } = compareRows(...v.sides), winner = score[0] === score[1] ? null : score[0] > score[1] ? 0 : 1;
  const sides = v.sides.map((s, i) => ({ ...s, file: s.hero.file, tint: tintOf(s.hero.file) ?? ['#4a6fb0', '#a8623c'][i], metal: mix(tintOf(s.emblem) ?? '#9aa5bb', '#ffffff', 0.12) }));
  d.backdrop(sides, u => 0.3 * (0.55 + 0.9 * Math.abs(u - 0.5)));

  sides.forEach((s, i) => {
    const x = i ? W - EDGE - CARD_W : EDGE, mid = x + CARD_W / 2, base = CARD_Y + CARD_H, { fade, focus, ...art } = s.hero.opt;
    d.card(x, CARD_Y, CARD_W, CARD_H, {
      file: s.file, tint: s.tint, color: s.metal, first: winner === i, letter: [...s.name][0],
      art: { ...art, focus: focus === 'head' ? headOf : focus, veil: fade && (t => 1 - smooth((t - fade[0]) / (fade[1] - fade[0]))) },
    });
    soft(fit(s.name, CARD_W - 40, 30), mid, base - 126, { size: 48, maxWidth: CARD_W - 40 });
    text(s.tier, mid, base - 78, { size: 30, color: mix(s.metal, '#ffffff', 0.35), maxWidth: CARD_W - 40 });
    if (!s.emblem) return;
    d.glow(mid - 28, base - 34, 56, 56, 28, 30, '#000000', 0.6);
    if (s.circle) d.portrait(s.emblem, mid, base - 8, 74, {}); else d.emblem(s.emblem, mid, base - 8, 90);
  });

  [0, 1].forEach(i => soft(score[i], MID + (i ? 78 : -78), 124, { size: 150, color: winner === null || winner === i ? INK.text : '#7b8599' }));
  text(':', MID, 114, { size: 90, color: '#7b8599' });
  rows.forEach((r, n) => {
    const y = ROWS + n * PITCH + PITCH / 2;
    if (n) p.rect(MID - 160, ROWS + n * PITCH, 320, 1.5, '#39425a');
    text(r.label, MID, y, { font: 'semi', size: 26, color: INK.label, maxWidth: 116 });
    r.text.forEach((s, i) => soft(s, i ? MID + REACH : MID - REACH, y, {
      size: r.best === i ? 52 : 40, align: i ? 'right' : 'left', color: r.best === i ? INK.gold : r.best === null ? INK.text : INK.dim, maxWidth: 106,
    }));
  });
  text(v.footer, MID, 690, { font: 'semi', size: 21, color: '#8b95a8', maxWidth: W - 60 });
}

module.exports = { renderCompare: decorRenderer('전적 비교', draw) };
