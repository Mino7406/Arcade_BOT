// 주간그림.js — 주간 결산 그림. 한눈에 보이게 1·2·3위를 카드 시상대로, 그 아래에 부문 1위 여섯만 둔다.
// 그림은 그 사람의 프로필 사진이고 배경은 1위 사진을 흐리게 깐 것이다. view 의 모양은 주간결산.js 의 buildWeeklyView 가 만든다.
const { decorRenderer, W, INK, METAL, mix, smooth } = require('../공통/장식');
const { tintOf } = require('../전적/꾸밈');

// 1위(가운데, 크게) · 2위(왼쪽) · 3위(오른쪽) 카드의 자리: [x, y, 폭, 높이, 테두리]
const PODIUM = [[W / 2 - 160, 60, 320, 372, METAL.gold], [92, 118, 262, 314, METAL.silver], [W - 92 - 262, 118, 262, 314, METAL.bronze]];
const STRIP = { x: 28, y: 474, w: W - 56, h: 220 }, FACE = 84;
const PLAIN = ['#5f7fd6', '#c56b8c', '#4fa08b', '#c28a4b', '#8a72cf', '#5c9bc2']; // 사진이 없는 사람의 색

function draw(d, v) {
  const { p, text, soft, fit } = d;
  const look = who => ({ file: who.photo, letter: [...who.name][0], tint: tintOf(who.photo) ?? PLAIN[[...who.name].reduce((n, c) => n + c.codePointAt(0), 0) % PLAIN.length] });
  d.backdrop([v.top[0] ? look(v.top[0]) : { file: null, tint: METAL.gold }], (x, y) => 0.36 * (1 - 0.63 * Math.hypot(x - 0.5, y - 0.4)));
  soft('주간 결산', 40, 50, { size: 46, align: 'left' });
  text(v.period, W - 40, 50, { font: 'semi', size: 28, align: 'right', color: '#d5dbe8' });

  PODIUM.forEach(([x, y, w, h, color], i) => {
    const r = v.top[i], first = i === 0, mid = x + w / 2, base = y + h;
    if (!r) { d.glass(x, y, w, h); text('기록 없음', mid, y + h / 2, { font: 'semi', size: 26, color: INK.dim }); return; }
    d.card(x, y, w, h, { ...look(r), color, first, shade: 0.42, art: { size: Math.max(1, h * 0.9 / w), at: [0.5, 0.43], veil: t => 1 - smooth((t - 0.6) / 0.28) } });
    soft(fit(r.name, w - 32, first ? 34 : 28), mid, base - (first ? 130 : 116), { size: first ? 48 : 38, maxWidth: w - 32 });
    text(r.text, mid, base - (first ? 84 : 76), { size: first ? 36 : 30, color: INK.gold, maxWidth: w - 32 });
    if (r.up) text(r.up, mid, base - (first ? 48 : 44), { font: 'semi', size: 24, color: INK.up });
    d.medal(mid, base, first ? 27 : 23, i + 1, color);
  });

  d.glass(STRIP.x, STRIP.y, STRIP.w, STRIP.h);
  const cell = STRIP.w / v.awards.length;
  v.awards.forEach((a, i) => {
    const x = STRIP.x + cell * i, mid = x + cell / 2, y = STRIP.y;
    if (i) p.rect(x, y + 30, 1.5, STRIP.h - 60, '#2c3446');
    text(a.label, mid, y + 28, { font: 'semi', size: 24, color: INK.label });
    if (!a.name) { text('기록 없음', mid, y + 50 + FACE / 2, { font: 'semi', size: 24, color: mix(INK.dim, INK.bg, 0.3) }); return; }
    d.portrait(a.photo, mid, y + 50 + FACE / 2, FACE, look(a));
    text(fit(a.name, cell - 18, 27), mid, y + 162, { size: 28, maxWidth: cell - 18 });
    text(a.text, mid, y + 195, { size: 28, color: INK.gold, maxWidth: cell - 16 });
  });
}

module.exports = { renderWeekly: decorRenderer('주간 결산', draw) };
