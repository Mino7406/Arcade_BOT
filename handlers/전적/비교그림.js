// 비교그림.js — 두 사람의 전적을 한 장에 나란히 그린다. 왼쪽 사람은 파랑, 오른쪽 사람은 주황이고, 항목마다 더 좋은 쪽 숫자가 밝다.
// view: { game: 'lol' | 'valorant' | 'er' | 'ow', title, footer, sides: [왼쪽, 오른쪽] } — sides 의 모양은 비교.js 가 만든다.
const { cardRenderer, tintOf, X, GAP } = require('./꾸밈');
const { compareRows } = require('./비교집계');

const W = 1120, HALF = (W - 2 * X - GAP) / 2;
const COLORS = ['#4b8dff', '#ff9a3d'], LIGHT = ['#a9c8ff', '#ffc38a'];

function draw(k, v) {
  const { p, C, T, muted, panel, art, icon, face } = k;
  const { rows, score } = compareRows(...v.sides);

  // 머리 판 둘: 왼쪽 사람은 왼쪽부터, 오른쪽 사람은 거울처럼 오른쪽부터
  v.sides.forEach((s, i) => {
    const x = X + i * (HALF + GAP), h = 128, cy = X + h / 2, right = i === 1, align = right ? 'right' : 'left';
    const at = d => (right ? x + HALF - d : x + d); // 바깥쪽 끝에서 d 만큼 들어온 자리
    panel(x, X, HALF, h, { tint: tintOf(s.art) ?? COLORS[i], strength: 0.45, from: right ? 'right' : 'left' });
    art(s.art, [x, X, HALF, h], right ? x : x + HALF - 250, 250, { size: 250, fade: right ? [0, 0.6] : [0.6, 0], alpha: 0.55, ...s.artOpt });
    p.rect(at(right ? 6 : 0), X, 6, h, COLORS[i]);
    if (s.emblem) (s.circle ? face(s.emblem, at(70), cy, 88) : icon(s.emblem, at(70), cy, 96)); else p.circle(at(70), cy, 40, C.hole);
    const wide = HALF - 132 - 76;
    T(s.name, at(128), cy - 31, { size: 36, bold: true, align, maxWidth: wide });
    T(s.tier, at(128), cy + 8, { size: 25, bold: true, align, color: LIGHT[i], maxWidth: wide });
    muted(s.detail, at(128), cy + 40, { align, maxWidth: wide });
  });
  // 가운데 점수: 더 좋은 항목 수
  p.roundRect(W / 2 - 66, X + 30, 132, 68, 14, '#05080e', 0.92);
  T(score[0], W / 2 - 34, X + 64, { size: 40, bold: true, align: 'center', color: score[0] >= score[1] ? LIGHT[0] : C.muted });
  T(':', W / 2, X + 61, { size: 34, bold: true, align: 'center', color: C.muted });
  T(score[1], W / 2 + 34, X + 64, { size: 40, bold: true, align: 'center', color: score[1] >= score[0] ? LIGHT[1] : C.muted });

  // 항목 다섯: 가운데 이름에서 양쪽으로 뻗는 막대
  const top = 152, h = 340, pitch = h / rows.length, reach = 262;
  panel(X, top, W - 2 * X, h);
  rows.forEach((r, n) => {
    const cy = top + pitch * (n + 0.5);
    if (n) p.rect(X + 20, top + pitch * n, W - 2 * X - 40, 1, C.hole);
    T(r.label, W / 2, cy, { size: 25, bold: true, align: 'center', maxWidth: 170 });
    [0, 1].forEach(i => {
      const sign = i ? 1 : -1, best = r.best === i, from = W / 2 + sign * 96;
      const bar = (len, color, alpha) => p.roundRect(i ? from : from - len, cy - 9, len, 18, 9, color, alpha);
      bar(reach, C.hole, 1);
      if (r.share[i] > 0) bar(Math.max(18, reach * r.share[i]), COLORS[i], best || r.best === null ? 1 : 0.42);
      T(r.text[i], W / 2 + sign * 386, cy, { size: 31, bold: true, align: i ? 'left' : 'right', color: best ? LIGHT[i] : r.best === null ? C.text : C.muted, maxWidth: 140 });
    });
  });

  // 많이 한 캐릭터 셋씩
  const y = top + h + GAP, ch = 676 - y, cell = HALF / 3;
  v.sides.forEach((s, i) => {
    const x = X + i * (HALF + GAP);
    panel(x, y, HALF, ch, { tint: COLORS[i], strength: 0.2, from: i ? 'right' : 'left' });
    if (!s.chars.length) muted('캐릭터 기록 없음', x + HALF / 2, y + ch / 2, { align: 'center' });
    s.chars.slice(0, 3).forEach((c, n) => {
      const cx = x + cell * (n + 0.5);
      face(c.file, cx, y + 50, 74, c.crop);
      T(c.name, cx, y + 109, { size: 23, bold: true, align: 'center', maxWidth: cell - 14 });
      muted(c.text, cx, y + 141, { align: 'center', maxWidth: cell - 14 });
    });
  });
  return k.footer(`${v.title} · ${v.footer}`);
}

const sample = () => ({
  title: '최근 20판', footer: '',
  sides: ['왼쪽', '오른쪽'].map((name, i) => ({ name, tier: '골드 2', detail: '10승 10패', stats: [['승률', 0.5, '50%'], ['평점', 3 + i, '3.00'], ['킬', 6, '6.0'], ['데스', 5, '5.0', true], ['어시', 7, '7.0']].map(([label, value, text, low]) => ({ label, value, text, low })), chars: [] })),
});
const renderers = {}; // 게임마다 배경·모서리가 달라 따로 만든다(그림판은 함께 쓴다)
function renderCompare(view) {
  renderers[view.game] ??= cardRenderer({ name: '전적 비교', theme: view.game, draw, sample })();
  return renderers[view.game].render(view);
}

module.exports = { renderCompare };
