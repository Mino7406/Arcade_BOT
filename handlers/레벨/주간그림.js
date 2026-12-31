// 주간그림.js — 주간 결산 그림. view 의 모양은 주간결산.js 의 buildWeeklyView 가 만든다.
const { cardRenderer, X, GAP } = require('../전적/꾸밈');

const W = 1120, INNER = W - 2 * X, TOP = 104, BODY = X + TOP + GAP, FOOT = 92, END = 696;
const LEFT = 612, RX = X + LEFT + GAP, RW = W - X - RX;
const MEDALS = ['#ffd166', '#cfd6e2', '#d99a6c', '#5d6677', '#5d6677'];
const HUES = ['#4db8ea', '#ff6b5e', '#6fd08c', '#ffb03a', '#b18cff', '#ff7fb0']; // 부문마다 다른 색

function draw(k, v) {
  const { p, C, T, muted, panel } = k;
  panel(X, X, INNER, TOP, { tint: C.accent, strength: 0.42, reach: 0.9, edge: C.accent });
  T('주간 결산', X + 32, X + 50, { size: 46, bold: true });
  T(v.period, W - X - 28, X + 52, { size: 30, bold: true, align: 'right', color: C.accent });

  const h = END - FOOT - GAP - BODY, pitch = (h + GAP) / 5, rh = pitch - GAP, max = Math.max(1, ...v.top.map(r => r.xp));
  for (let i = 0; i < 5; i++) {
    const r = v.top[i], y = BODY + i * pitch, cy = y + rh / 2;
    if (!r) { panel(X, y, LEFT, rh, { base: C.vacant }); continue; }
    panel(X, y, LEFT, rh, { tint: MEDALS[i], strength: i < 3 ? 0.3 : 0.12, reach: 0.8 });
    p.circle(X + 48, cy, 27, MEDALS[i]);
    T(i + 1, X + 48, cy, { size: 30, bold: true, align: 'center', color: i < 3 ? '#1b150a' : C.text });
    T(r.name, X + 94, cy - 18, { size: 29, bold: true, maxWidth: 290 });
    T(r.text, X + LEFT - 22, cy - 18, { size: 27, bold: true, align: 'right', color: i ? C.text : C.accent, maxWidth: 190 });
    p.roundRect(X + 94, cy + 13, 256, 12, 6, C.hole);
    p.roundRect(X + 94, cy + 13, Math.max(12, 256 * r.xp / max), 12, 6, MEDALS[i]);
    muted(r.up ? `${r.level} · ${r.up}` : r.level, X + LEFT - 22, cy + 19, { align: 'right', color: r.up ? C.up : C.muted, maxWidth: 210 });
  }

  const tw = (RW - GAP) / 2, th = (h - 2 * GAP) / 3;
  v.awards.forEach((a, i) => {
    const x = RX + (i % 2) * (tw + GAP), y = BODY + Math.floor(i / 2) * (th + GAP), wide = tw - 36;
    panel(x, y, tw, th, { tint: a.name ? HUES[i] : undefined, strength: 0.26, reach: 1, edge: a.name ? HUES[i] : C.hole });
    muted(a.label, x + 22, y + 30, { size: 23, maxWidth: wide });
    if (!a.name) { muted('기록 없음', x + 22, y + th / 2 + 12, { size: 25 }); return; }
    T(a.name, x + 22, y + th / 2 + 6, { size: 29, bold: true, maxWidth: wide });
    T(a.text, x + 22, y + th - 32, { size: 24, bold: true, color: HUES[i], maxWidth: wide });
  });

  const fy = END - FOOT, cell = INNER / v.totals.length;
  panel(X, fy, INNER, FOOT);
  v.totals.forEach(([label, value], i) => {
    if (i) p.rect(X + cell * i, fy + 20, 1, FOOT - 40, C.hole);
    T(value, X + cell * (i + 0.5), fy + 34, { size: 31, bold: true, align: 'center', maxWidth: cell - 20 });
    muted(label, X + cell * (i + 0.5), fy + 67, { align: 'center', maxWidth: cell - 20 });
  });
  return { width: W, height: 712 };
}

const sample = () => ({ period: '1월 1일 ~ 1월 7일', people: 1, top: [{ name: '이름', xp: 1, text: '+1 XP', level: 'Lv.1', up: '' }], awards: [], totals: [['사람', '1명']] });
let renderer = null;
const renderWeekly = view => (renderer ??= cardRenderer({ name: '주간 결산', theme: 'weekly', draw, sample })()).render(view);

module.exports = { renderWeekly };
