// 비교그림.js — 두 사람의 전적을 한 장에: 전적 카드 두 장이 거울처럼 마주 보고, 가운데에서 항목마다 겨룬다.
// 바깥쪽 칸(승률 고리 · 많이 한 캐릭터)은 전적 카드와 같은 모양이다. view 의 모양은 비교.js 가 만든다.
const { cardRenderer, tintOf, bright, X, GAP, BOTTOM } = require('./꾸밈');
const { compareRows } = require('./비교집계');

const W = 1120, HALF = (W - 2 * X - GAP) / 2, HEAD = 176, BODY = X + HEAD + GAP;
const SIDE = 326, CX = X + SIDE + GAP, CW = W - 2 * CX;      // 바깥 칸의 폭, 가운데 칸의 왼쪽 끝과 폭
const TEAM = ['#3f8cff', '#ff9330'], LIT = ['#9cc4ff', '#ffc48a']; // 왼쪽 사람 · 오른쪽 사람

function draw(k, v) {
  const { p, C, T, D, muted, title, panel, art, icon, face, ring } = k;
  const { rows, score } = compareRows(...v.sides);

  v.sides.forEach((s, i) => {
    const right = i === 1, align = right ? 'right' : 'left', inner = right ? 'left' : 'right', x0 = right ? X + HALF + GAP : X;
    const at = d => (right ? W - X - d : X + d); // 바깥쪽 끝에서 d 만큼 들어온 자리

    // ── 머리 판 ── 바깥쪽에 티어와 이름, 가운데 쪽에 가장 많이 한 캐릭터
    const cy = X + HEAD / 2, aw = 262, box = [x0, X, HALF, HEAD];
    panel(...box, { tint: tintOf(s.hero.file) ?? TEAM[i], strength: 0.55, reach: 1.1, from: inner, edge: TEAM[i], edgeAt: align });
    art(s.hero.file, box, right ? x0 : x0 + HALF - aw, aw, { fade: right ? [0, 0.62] : [0.62, 0], ...s.hero.opt });
    if (s.emblem) (s.circle ? face : icon)(s.emblem, at(72), cy, 116); else p.circle(at(72), cy, 48, C.hole);
    const tx = 138, wide = 244;
    title(k.fit(s.name, wide, 26), at(tx), cy - 42, { size: 42, bold: true, align, maxWidth: wide });
    title(s.tier, at(tx), cy + 6, { size: 28, bold: true, align, color: bright(tintOf(s.emblem)) ?? LIT[i], maxWidth: wide });
    title(s.detail || s.corner, at(tx), cy + 43, { align, color: '#cdd4e2', maxWidth: wide });

    // ── 승률 고리 칸 ──
    const r = s.record, y = BODY, h = 186, bx = right ? W - X - SIDE : X, good = r.total.wins >= r.total.losses;
    panel(bx, y, SIDE, h, { tint: good ? C.win : C.lose, strength: r.total.wins + r.total.losses ? 0.26 : 0, from: align });
    ring(at(70), y + 76, 54, r.total);
    muted(r.title, at(140), y + 28, { align, maxWidth: 176 });
    T(r.main ?? `${r.total.wins}승 ${r.total.losses}패`, at(140), y + 62, { size: 27, bold: true, align, maxWidth: 176 });
    T(r.big, at(140), y + 95, { size: 24, bold: true, align, color: C.big ?? C.accent, maxWidth: 176 });
    muted(r.small, at(140), y + 125, { align, maxWidth: 176 });
    if (r.note) muted(r.note, bx + SIDE / 2, y + 160, { align: 'center', maxWidth: SIDE - 28 });
    const form = (r.results ?? []).slice(0, 20).reverse(), cell = (SIDE - 28) / 20; // 왼쪽이 예전 판, 오른쪽 끝이 방금 판
    form.forEach((o, n) => p.roundRect(bx + 14 + (20 - form.length + n) * cell, y + 152, cell - 3, 20, 3, o === 'win' ? C.win : o === 'loss' ? C.lose : C.hole));

    // ── 많이 한 캐릭터 셋 ── 바깥쪽에서 그림이 스며든다
    const top = BODY + h + GAP, pitch = (BOTTOM + GAP - top) / 3, rh = pitch - GAP;
    for (let n = 0; n < 3; n++) {
      const c = s.chars[n], ry = top + n * pitch, my = ry + rh / 2;
      if (!c) { panel(bx, ry, SIDE, rh, { base: C.vacant }); continue; }
      const file = c.file ?? c.face;
      panel(bx, ry, SIDE, rh, { tint: tintOf(file) ?? TEAM[i], strength: 0.52, reach: 1.25, from: align });
      if (c.file) art(c.file, [bx, ry, SIDE, rh], right ? bx + SIDE - 126 : bx, 126, { fade: right ? [0.45, 0] : [0, 0.45], ...c.opt }); else face(c.face, at(60), my, 68);
      T(c.name, at(134), my - 16, { size: 26, bold: true, align, maxWidth: SIDE - 158 - k.width(k.pct(c.rate), 27, true) });
      muted(c.sub, at(134), my + 17, { align, color: '#c3cad8', maxWidth: SIDE - 146 });
      T(k.pct(c.rate), at(SIDE - 14), my - 16, { size: 27, bold: true, align: inner, color: k.rateColor(c.rate) });
    }
  });

  // 가운데: VS 와 앞선 항목 수
  const mid = W / 2, vy = X + HEAD / 2;
  p.circle(mid, vy, 45, C.accent); p.circle(mid, vy, 41, '#05080e');
  D('VS', mid, vy, { size: 42, align: 'center' });
  const sh = 62;
  const power = i => (score[i] >= score[1 - i] ? 0.8 : 0.3);
  panel(CX, BODY, CW, sh, { tint: TEAM[0], strength: power(0), reach: 0.5, far: { tint: TEAM[1], strength: power(1) } });
  [0, 1].forEach(i => D(score[i], i ? CX + CW - 36 : CX + 36, BODY + sh / 2, { size: 46, align: 'center', color: score[i] >= score[1 - i] ? '#ffffff' : C.muted }));
  T('앞선 항목', mid, BODY + sh / 2, { size: 24, bold: true, align: 'center' });

  // ── 항목 다섯 ── 앞선 쪽에서 색이 번지고, 막대 경계는 진 쪽으로 밀려난다
  const top = BODY + sh + GAP, pitch = (BOTTOM + GAP - top) / rows.length, h = pitch - GAP;
  rows.forEach((r, n) => {
    const y = top + n * pitch, ty = y + 27, by = y + h - 21, x = CX + 20, len = CW - 40, win = r.best;
    panel(CX, y, CW, h, win === null ? {} : { tint: TEAM[win], strength: 0.46, reach: 1.15, from: win ? 'right' : 'left', edge: TEAM[win], edgeAt: win ? 'right' : 'left' });
    T(r.label, mid, ty, { size: 24, bold: true, align: 'center', maxWidth: 150 });
    [0, 1].forEach(i => T(r.text[i], i ? x + len : x, ty, { size: win === i ? 34 : 29, bold: true, align: i ? 'right' : 'left', color: win === i ? LIT[i] : win === null ? C.text : C.muted, maxWidth: 112 }));
    const cut = Math.round(len * Math.max(0.06, Math.min(0.94, r.pull)));
    p.roundRect(x - 2, by - 2, len + 4, 14, 6, '#05080e', 0.55);
    p.roundRect(x, by, cut - 2, 10, 4, TEAM[0], win === 1 ? 0.5 : 1);
    p.roundRect(x + cut + 2, by, len - cut - 2, 10, 4, TEAM[1], win === 0 ? 0.5 : 1);
  });
  return k.footer(v.footer);
}

const sample = () => ({
  footer: '',
  sides: ['왼쪽', '오른쪽'].map((name, i) => ({
    name, corner: '#KR1', tier: '골드 2', detail: '10승 10패', hero: { key: null, file: null, opt: {} }, record: { title: '최근 20판', total: { games: 20, wins: 10, losses: 10 }, big: '평점 3.00', small: '1.0 / 1.0 / 1.0', results: ['win', 'loss'] },
    stats: [['승률', 0.5, '50%'], ['평점', 3 + i, '3.00'], ['킬', 6, '6.0'], ['데스', 5, '5.0', true], ['어시', 7, '7.0']].map(([label, value, text, low]) => ({ label, value, text, low })), chars: [{ name: '아리', sub: '10판 · 평점 3.00', rate: 0.5 }],
  })),
});
const renderers = {}; // 게임마다 배경·모서리가 달라 따로 만든다(그림판은 함께 쓴다)
function renderCompare(view) {
  renderers[view.game] ??= cardRenderer({ name: '전적 비교', theme: view.game, draw, sample })();
  return renderers[view.game].render(view);
}

module.exports = { renderCompare };
