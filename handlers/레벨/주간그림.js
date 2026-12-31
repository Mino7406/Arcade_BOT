// 주간그림.js — 주간 결산 그림. 한눈에 보이게 1·2·3위를 카드 시상대로, 그 아래에 부문 1위 여섯만 둔다.
// 그림은 그 사람의 프로필 사진이고 배경은 1위 사진을 흐리게 깐 것이다. view 의 모양은 주간결산.js 의 buildWeeklyView 가 만든다.
const { decorRenderer, W, INK, METAL, GOLD, WHITE, mix, smooth } = require('../공통/장식');
const { tintOf } = require('../전적/꾸밈');

// 1위(가운데, 크게) · 2위(왼쪽) · 3위(오른쪽) 카드의 자리: [x, y, 폭, 높이, 테두리]
const PODIUM = [[W / 2 - 160, 60, 320, 372, METAL.gold], [92, 118, 262, 314, METAL.silver], [W - 92 - 262, 118, 262, 314, METAL.bronze]];
const STRIP = { x: 28, y: 474, w: W - 56, h: 220 }, FACE = 84;
const PLAIN = ['#5f7fd6', '#c56b8c', '#4fa08b', '#c28a4b', '#8a72cf', '#5c9bc2']; // 사진이 없는 사람의 색

// 부문 그림. (0, 0) 이 가운데이고 -1 ~ 1 안에 그린다. 글자 하나면 그 글자를 쓴다
const ICONS = {
  '통화방': (p, x, y, s, c) => {
    p.roundRect(x - 0.3 * s, y - 0.95 * s, 0.6 * s, 1.15 * s, 0.3 * s, c);
    p.fill([arc(x, y - 0.12 * s, 0.62 * s, 0.62 * s, 0, 180, 0.17 * s)], c);
    p.rect(x - 0.09 * s, y + 0.5 * s, 0.18 * s, 0.35 * s, c); p.roundRect(x - 0.42 * s, y + 0.78 * s, 0.84 * s, 0.18 * s, 0.09 * s, c);
  },
  '내전 · 모집': (p, x, y, s, c) => {
    for (const k of [-1, 1]) {
      p.poly([x - 0.92 * s * k, y - 0.95 * s, x - 0.62 * s * k, y - 0.88 * s, x + 0.5 * s * k, y + 0.3 * s, x + 0.28 * s * k, y + 0.52 * s, x - 0.86 * s * k, y - 0.62 * s], c);
      p.line(x + 0.16 * s * k, y + 0.72 * s, x + 0.7 * s * k, y + 0.18 * s, 0.16 * s, c); p.line(x + 0.5 * s * k, y + 0.52 * s, x + 0.82 * s * k, y + 0.84 * s, 0.2 * s, c);
    }
  },
  '미니게임': (p, x, y, s, c, hole) => {
    p.roundRect(x - s, y - 0.55 * s, 2 * s, 1.15 * s, 0.55 * s, c);
    p.rect(x - 0.7 * s, y - 0.1 * s, 0.56 * s, 0.2 * s, hole); p.rect(x - 0.52 * s, y - 0.28 * s, 0.2 * s, 0.56 * s, hole);
    p.circle(x + 0.3 * s, y + 0.12 * s, 0.14 * s, hole); p.circle(x + 0.62 * s, y - 0.12 * s, 0.14 * s, hole);
  },
  '룰렛': '7',
  '퀴즈': '?',
  '레이드': (p, x, y, s, c) => { for (const k of [-0.62, 0, 0.62]) p.poly([x + (k + 0.36) * s, y - s, x + (k + 0.3) * s, y - 0.1 * s, x + (k - 0.42) * s, y + s, x + (k - 0.12) * s, y - 0.05 * s], c); },
};
// 두께 있는 활. 각도는 도(0 이 오른쪽, 90 이 아래)
function arc(cx, cy, rx, ry, from, to, line) {
  const pts = [];
  for (const [r, a, b] of [[0, from, to], [line, to, from]]) for (let i = 0; i <= 12; i++) { const t = (a + (b - a) * i / 12) * Math.PI / 180; pts.push(cx + Math.cos(t) * (rx - r), cy + Math.sin(t) * (ry - r)); }
  return pts;
}

function draw(d, v) {
  const { p, text, soft, fit } = d;
  const look = who => ({ file: who.photo, letter: [...who.name][0], tint: tintOf(who.photo) ?? PLAIN[[...who.name].reduce((n, c) => n + c.codePointAt(0), 0) % PLAIN.length] });
  d.backdrop([v.top[0] ? look(v.top[0]) : { file: null, tint: METAL.gold }], (x, y) => 0.5 * (1 - 0.8 * smooth(Math.hypot((x - 0.5) * 1.1, y - 0.3) * 1.25)));
  d.rays(W / 2, 190, 660, '#ffdf9a', 0.62);
  for (const [x, y, r] of [[370, 92, 17], [334, 44, 9], [386, 330, 9], [748, 74, 13], [792, 98, 8], [738, 372, 14], [58, 300, 8], [1064, 356, 9]]) d.sparkle(x, y, r, '#ffd98a');
  soft('주간 결산', 40, 52, { size: 50, align: 'left', color: GOLD });
  text(v.period, W - 40, 52, { font: 'semi', size: 28, align: 'right', color: '#e4e9f4' });

  PODIUM.forEach(([x, y, w, h, color], i) => {
    const r = v.top[i], first = i === 0, mid = x + w / 2, base = y + h;
    if (!r) { d.glass(x, y, w, h); text('기록 없음', mid, y + h / 2, { font: 'semi', size: 26, color: INK.dim }); return; }
    d.card(x, y, w, h, { ...look(r), color, first, shade: 0.4, art: { size: Math.max(1, h * 0.9 / w), at: [0.5, 0.43], veil: t => 1 - smooth((t - 0.6) / 0.28) } });
    soft(fit(r.name, w - 32, first ? 34 : 28), mid, base - (first ? 134 : 118), { size: first ? 48 : 38, color: WHITE, maxWidth: w - 32 });
    soft(r.text, mid, base - (first ? 87 : 78), { size: first ? 40 : 32, color: GOLD, maxWidth: w - 32 });
    if (r.up) text(r.up, mid, base - (first ? 49 : 44), { font: 'semi', size: 24, color: INK.up });
    d.medal(mid, base, first ? 28 : 24, i + 1, color);
  });

  d.glass(STRIP.x, STRIP.y, STRIP.w, STRIP.h);
  const cell = STRIP.w / v.awards.length;
  v.awards.forEach((a, i) => {
    const x = STRIP.x + cell * i, mid = x + cell / 2, y = STRIP.y, cy = y + 50 + FACE / 2;
    if (i) p.rect(x, y + 30, 1.5, STRIP.h - 60, '#2c3446');
    text(a.label, mid, y + 28, { font: 'semi', size: 24, color: INK.label });
    if (!a.name) { text('기록 없음', mid, cy, { font: 'semi', size: 24, color: mix(INK.dim, INK.bg, 0.3) }); return; }
    d.portrait(a.photo, mid, cy, FACE, look(a));
    const icon = ICONS[a.label], bx = mid + 33, by = cy + 27;
    d.plate(bx, by, 18, METAL.gold, ['#2b2413', '#120f08'], 3);
    if (typeof icon === 'string') text(icon, bx, by, { size: 25, color: GOLD, under: true }); else icon?.(p, bx, by, 9.5, '#ffd76a', '#1d180d');
    text(fit(a.name, cell - 18, 27), mid, y + 162, { size: 28, maxWidth: cell - 18 });
    text(a.text, mid, y + 195, { size: 28, color: GOLD, maxWidth: cell - 16 });
  });
}

module.exports = { renderWeekly: decorRenderer('주간 결산', draw) };
