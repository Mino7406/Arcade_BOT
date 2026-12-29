// 이리그림.js — 이터널 리턴 전적 화면(모드별 최근 20판 · 시즌 · 실험체 · 듀오 · 플레이타임)을 PNG 한 장으로 그린다. 롤·발로란트 그림과 같은 그림판·같은 규칙.
// 글자는 20px 이상(디스코드가 900px 그림을 채팅 폭으로 줄여 보여준다). 폰트·그림판을 못 쓰면 render 는 null.
const path = require('path');
const { loadFont, sharedPainter } = require('../레이드/그림판');
const { drawIconFile } = require('./아이콘');
const { timeAgo, ringContours } = require('./표시');
const { summarizeEr, characterRows, modeName, RANKED, COBALT } = require('./이리집계');

const W = 900;
const H = 900;
const RENDER_SCALE = 0.75;
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const C = {
  bg: '#14161c', panel: '#1f222b', text: '#ffffff', muted: '#9aa0ad', accent: '#4db8ea', hole: '#3a3f4d',
  win: '#16363a', winBar: '#2dd4bf', winText: '#6ee7d8', lose: '#44222a', loseBar: '#ff4655', loseText: '#ff8a7a', cell: '#272b36',
};
const GRADE = { 1: '#6b7280', 2: '#4d9e5b', 3: '#3f7fd6', 4: '#9259d9', 5: '#d9a520', 6: '#e04b4b' }; // 장비 등급: 일반 · 고급 · 희귀 · 영웅 · 전설 · 초월
const MODE_LABEL = { all: '전체', rank: '랭크', normal: '일반', cobalt: '코발트' };

const num = n => Math.round(n).toLocaleString('en-US');
const pct = r => (r === null ? '-' : `${Math.round(100 * r)}%`);
const place = r => (r === null ? '-' : `${r.toFixed(1)}등`);
const signed = n => (n > 0 ? `+${num(n)}` : num(n));
function clock(min) {
  const m = Math.round(min);
  return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}`;
}

function createErRenderer({ fontDir = FONT_DIR } = {}) {
  let fonts = null, painter = null, unavailable = false;

  function load() {
    if (painter || unavailable) return painter;
    try {
      fonts = { regular: loadFont(path.join(fontDir, 'NanumGothic-Regular.ttf')), bold: loadFont(path.join(fontDir, 'NanumGothic-Bold.ttf')) };
      const fallback = loadFont(path.join(fontDir, 'DejaVuSans.ttf')); // 나눔고딕에 없는 글자는 이 폰트로
      fonts.regular.fallback = fallback; fonts.bold.fallback = fallback;
      painter = sharedPainter(W, H, RENDER_SCALE); // 롤·발로 전적과 같은 그림판 하나를 함께 쓴다
    } catch (err) {
      unavailable = true;
      console.error('이터널 리턴 그림을 쓸 수 없어 글자 화면으로 대신합니다:', err.message);
    }
    return painter;
  }

  function draw(p, v) {
    const T = (s, x, y, o = {}) => p.text(o.bold ? fonts.bold : fonts.regular, String(s), x, y, { size: 20, color: C.text, align: 'left', ...o });
    const muted = (s, x, y, o = {}) => T(s, x, y, { color: C.muted, ...o });
    const names = v.names ?? {}, icons = v.icons ?? {};
    const nameOf = id => names[id] ?? `실험체 ${id}`;
    const face = (id, cx, cy, size) => { p.circle(cx, cy, size / 2, C.hole); drawIconFile(p, icons.chars?.[id], cx, cy, size, { circle: true }); };
    const title = (s, x, y) => { p.rect(x, y - 11, 5, 22, C.accent); T(s, x + 16, y, { size: 22, bold: true }); };
    const bar = (x, y, w, frac, color) => { p.roundRect(x, y, w, 8, 4, C.hole); if (frac > 0) p.roundRect(x, y, Math.max(8, w * frac), 8, 4, color); };
    const empty = message => { p.roundRect(24, 194, 852, 670, 12, C.panel); T('기록 없음', 450, 505, { size: 32, bold: true, align: 'center' }); muted(message, 450, 550, { align: 'center', size: 22 }); };
    // 칸 하나: 위에 큰 값, 아래에 이름
    const tile = (x, y, w, h, label, value) => { p.roundRect(x, y, w, h, 10, C.panel); T(value, x + w / 2, y + h / 2 - 14, { size: 28, bold: true, align: 'center', maxWidth: w - 24 }); muted(label, x + w / 2, y + h / 2 + 20, { align: 'center' }); };

    function header() {
      p.roundRect(24, 24, 852, 126, 12, C.panel);
      p.rect(24, 40, 6, 94, C.accent);
      if (icons.tier) drawIconFile(p, icons.tier, 88, 87, 100); else p.circle(88, 87, 46, C.hole);
      const level = v.player.level ? `Lv.${v.player.level}` : '';
      T(v.player.name || '이터널 리턴', 150, 56, { size: 34, bold: true, maxWidth: 560 });
      if (level) muted(level, 856, 56, { size: 22, align: 'right' });
      T(v.tier.text, 150, 94, { size: 28, bold: true, color: C.accent, maxWidth: 700 });
      const details = [v.season, v.rank?.rp ? `${num(v.rank.rp)} RP` : '', v.rank?.rank ? `전체 ${num(v.rank.rank)}위` : ''].filter(Boolean);
      muted(details.join(' · ') || '이터널 리턴', 150, 124, { maxWidth: 700 });
    }

    // ── 모드별 최근 20판 ── 롤·발로란트와 같은 배치(통계 세 칸 + 최근 5경기)
    function recent() {
      const sum = v.summary;
      muted(`최근 ${sum.games}판 · ${MODE_LABEL[v.tab]}`, 28, 174);
      if (!sum.games) return empty(v.searched ? `최근 ${v.searched}판 안에 ${MODE_LABEL[v.tab]} 기록이 없어요` : '최근 경기 기록이 없어요');
      p.roundRect(24, 194, 280, 170, 10, C.panel);
      p.roundRect(314, 194, 300, 170, 10, C.panel);
      p.roundRect(624, 194, 252, 170, 10, C.panel);
      const start = -Math.PI / 2, turn = Math.PI * 2;
      if (sum.wins) p.fill(ringContours(98, 279, 52, 36, start, start + turn * sum.winRate), C.winBar);
      if (sum.losses) p.fill(ringContours(98, 279, 52, 36, start + turn * sum.winRate, start + turn), C.loseBar);
      T(pct(sum.winRate), 98, 279, { align: 'center', bold: true });
      T(`${sum.games}전 ${sum.wins}승 ${sum.losses}패`, 164, 238, { maxWidth: 134 });
      T(`KDA ${sum.kda.toFixed(2)}`, 164, 280, { size: 26, bold: true, maxWidth: 134 });
      muted(`평균 TK ${sum.avgTk.toFixed(1)}`, 164, 322, { maxWidth: 134 });
      v.chars.forEach((c, i) => {
        const cy = 234 + i * 47;
        face(c.char, 350, cy, 42);
        T(nameOf(c.char), 382, cy - 11, { bold: true, maxWidth: 222 });
        muted(`${c.games}판 ${pct(c.winRate)} · KDA ${c.kda.toFixed(2)}`, 382, cy + 12, { maxWidth: 222 });
      });
      const placed = sum.top3 !== null; // 코발트만 있으면 등수가 없어 킬·어시를 보여 준다
      [placed ? ['TOP 3', pct(sum.top3)] : ['평균 킬', sum.avgK.toFixed(1)], placed ? ['평균 순위', place(sum.avgRank)] : ['평균 어시', sum.avgA.toFixed(1)], ['평균 딜량', num(sum.avgDmg)]].forEach(([label, value], i) => {
        const cy = 235 + i * 44;
        muted(label, 644, cy);
        T(value, 856, cy, { align: 'right', size: 24, bold: true, maxWidth: 120 });
      });
      v.games.forEach((g, i) => gameRow(g, 376 + i * 96));
    }
    function gameRow(g, y) {
      const cy = y + 45, color = g.win ? C.winText : C.loseText;
      p.roundRect(24, y, 852, 90, 10, g.win ? C.win : C.lose);
      p.rect(24, y + 8, 6, 74, g.win ? C.winBar : C.loseBar);
      // 코발트는 팀 대 팀이라 등수 대신 승패를 쓴다
      T(g.mode === COBALT ? (g.win ? '승리' : '패배') : `${g.rank}등`, 44, cy - 25, { size: 26, bold: true, color, maxWidth: 140 });
      T(`${modeName(g.mode)} · ${Math.round(g.sec / 60)}분`, 44, cy + 3, { maxWidth: 140 });
      muted(g.at === null ? '' : timeAgo(g.at, v.now), 44, cy + 27, { maxWidth: 140 });
      face(g.char, 222, cy, 64);
      T(nameOf(g.char), 268, cy - 13, { size: 22, bold: true, maxWidth: 150 });
      muted(`KDA ${((g.k + g.a) / Math.max(1, g.d)).toFixed(2)}`, 268, cy + 16, { maxWidth: 150 });
      T(`${g.tk} / ${g.k} / ${g.a}`, 492, cy - 13, { size: 26, bold: true, align: 'center', maxWidth: 134 });
      muted('TK / K / A', 492, cy + 17, { align: 'center' });
      T(num(g.dmg), 612, cy - 13, { size: 24, bold: true, align: 'center', maxWidth: 88 });
      muted('딜량', 612, cy + 17, { align: 'center' });
      const ranked = g.mode === RANKED;
      const iy = ranked ? cy - 16 : cy;
      for (let k = 0; k < 5; k++) {
        const x = 672 + k * 38, item = g.items[k];
        p.roundRect(x, iy - 17, 34, 34, 6, GRADE[item?.grade] ?? C.hole, item ? 0.75 : 0.5);
        if (item) drawIconFile(p, icons.items?.[item.id], x + 17, iy, 32);
      }
      if (ranked) T(`${signed(g.rpGain)} RP`, 860, cy + 24, { size: 22, bold: true, align: 'right', color: g.rpGain > 0 ? C.winText : g.rpGain < 0 ? C.loseText : C.muted });
    }

    // ── 시즌 ──
    const basis = games => `${v.season || '이번 시즌'} · 최근 ${games}판 기준`;
    function season() {
      const sum = v.summary;
      muted(basis(sum.games), 28, 174);
      if (!sum.games) return empty('이번 시즌 경기 기록이 없어요');
      p.roundRect(24, 194, 418, 272, 10, C.panel);
      title('랭크 RP', 44, 224);
      T(v.rank?.rp ? num(v.rank.rp) : '-', 44, 276, { size: 48, bold: true, maxWidth: 230 });
      rpChart(v.series, 44, 322, 378, 104);
      const w = 208, h = 84;
      [['승률', pct(sum.winRate)], ['TOP 3', pct(sum.top3)], ['평균 순위', place(sum.avgRank)], ['KDA', sum.kda.toFixed(2)], ['평균 딜량', num(sum.avgDmg)], ['플레이타임', clock(sum.sec / 60)]]
        .forEach(([label, value], i) => tile(452 + (i % 2) * (w + 8), 194 + Math.floor(i / 2) * (h + 10), w, h, label, value));

      p.roundRect(24, 478, 418, 386, 10, C.panel);
      title('모드별 승률', 44, 510);
      v.modes.slice(0, 5).forEach((m, i) => {
        const y = 556 + i * 62;
        T(m.name, 44, y, { bold: true, maxWidth: 110 });
        muted(`${m.games}판 ${m.wins}승`, 164, y, { maxWidth: 160 });
        T(pct(m.winRate), 422, y, { size: 24, bold: true, align: 'right' });
        bar(44, y + 20, 378, m.winRate, C.winBar);
      });

      p.roundRect(452, 478, 424, 386, 10, C.panel);
      title('많이 한 실험체', 472, 510);
      v.chars.forEach((c, i) => {
        const cy = 592 + i * 102;
        face(c.char, 514, cy, 80);
        T(nameOf(c.char), 570, cy - 27, { size: 24, bold: true, maxWidth: 190 });
        muted(`${c.games}판 ${c.wins}승 ${c.losses}패`, 570, cy + 3, { maxWidth: 190 });
        muted(`KDA ${c.kda.toFixed(2)} · 평균 ${place(c.avgRank)}`, 570, cy + 29, { maxWidth: 286 });
        T(pct(c.winRate), 856, cy - 13, { size: 28, bold: true, align: 'right' });
      });
    }
    // RP 흐름: 축 대신 변화량을 글자로 적고, 선은 오르내림만 보여 준다
    function rpChart(series, x, y, w, h) {
      if (series.length < 2) return muted(series.length ? '랭크를 두 판 이상 하면 흐름이 보여요' : '이번 시즌 랭크 기록이 없어요', x, y + h / 2, { maxWidth: w });
      const lo = Math.min(...series), span = Math.max(...series) - lo || 1;
      const px = i => x + 6 + i * (w - 12) / (series.length - 1), py = rp => y + h - 6 - (rp - lo) * (h - 12) / span;
      for (let i = 1; i < series.length; i++) p.line(px(i - 1), py(series[i - 1]), px(i), py(series[i]), 3, C.accent);
      p.circle(px(series.length - 1), py(series.at(-1)), 9, C.panel);
      p.circle(px(series.length - 1), py(series.at(-1)), 6, C.accent);
      const diff = series.at(-1) - series[0];
      T(`${signed(diff)} RP`, x + w, 270, { size: 24, bold: true, align: 'right', color: diff > 0 ? C.winText : diff < 0 ? C.loseText : C.muted });
      muted(`랭크 ${series.length}판 동안`, x + w, 300, { align: 'right' });
      muted(`최저 ${num(lo)} · 최고 ${num(Math.max(...series))}`, x + w, y + h + 18, { align: 'right' });
    }

    // ── 표(실험체 · 듀오) ── columns: [이름, 가운데 x, 값]
    function table(columns, rows, first, top, rowH, drawFirst) {
      muted(first, 48, top);
      columns.forEach(([label, x]) => muted(label, x, top, { align: 'center' }));
      rows.forEach((r, i) => {
        const y = top + 22 + i * rowH, cy = y + (rowH - 8) / 2;
        p.roundRect(24, y, 852, rowH - 8, 10, C.panel);
        drawFirst(r, cy);
        columns.forEach(([, x, value, o]) => T(value(r), x, cy, { size: 22, align: 'center', maxWidth: 96, ...o }));
      });
    }
    function chars() {
      const sum = v.summary;
      muted(sum.games ? `${basis(sum.games)} · 실험체 ${v.charCount}명` : basis(0), 28, 174, { maxWidth: 840 });
      if (!sum.games) return empty('이번 시즌 경기 기록이 없어요');
      table([
        ['판수', 384, r => `${r.games}판`], ['승률', 470, r => pct(r.winRate), { size: 24, bold: true }], ['TOP 3', 554, r => pct(r.top3)], ['평균 순위', 644, r => place(r.avgRank)], ['KDA', 730, r => r.kda.toFixed(2)], ['딜량', 818, r => num(r.avgDmg)],
      ], v.chars, '실험체', 212, 90, (r, cy) => { face(r.char, 74, cy, 62); T(nameOf(r.char), 118, cy, { size: 24, bold: true, maxWidth: 210 }); });
    }
    function duo() {
      muted(`최근 ${v.checked}판에서 같은 팀이었던 사람`, 28, 174);
      if (!v.checked) return empty('최근 경기 기록이 없어요');
      if (!v.duos.length) return empty('최근 경기에서 같은 팀이었던 사람이 없어요');
      table([
        ['같이 한 판', 488, r => `${r.games}판`, { size: 24, bold: true }], ['승패', 610, r => `${r.wins}승 ${r.losses}패`], ['승률', 716, r => pct(r.winRate)], ['평균 순위', 816, r => place(r.avgRank)],
      ], v.duos, '닉네임', 212, 78, (r, cy) => T(r.nickname, 48, cy, { size: 24, bold: true, maxWidth: 350 }));
    }

    // ── 플레이타임 ── 요일 × 시간 칸. 많이 한 시간일수록 밝다(0분은 빈 칸 색).
    function time() {
      const t = v.play;
      muted('최근 7일 · 한국 시간', 28, 174);
      if (!t.games) return empty('최근 7일 동안 한 경기 기록이 없어요');
      [['합계', clock(t.total)], ['하루 평균', clock(t.perDay)], ['한 판 평균', clock(t.perGame)], ['가장 오래 이어서', clock(t.longest)]]
        .forEach(([label, value], i) => tile(24 + i * 214, 194, 210, 100, label, value));
      p.roundRect(24, 306, 852, 484, 10, C.panel);
      const x0 = 138, y0 = 362, cw = 25, ch = 56;
      for (let hour = 0; hour < 24; hour += 3) muted(`${hour}시`, x0 + hour * cw + cw / 2, 336, { align: 'center' });
      t.days.forEach((d, row) => {
        const y = y0 + row * ch, cy = y + ch / 2 - 2;
        T(d.dow, 44, cy, { bold: true });
        muted(d.date, 70, cy, { maxWidth: 62 });
        d.hours.forEach((min, hour) => {
          const x = x0 + hour * cw;
          p.roundRect(x, y, cw - 3, ch - 5, 4, C.cell);
          if (min > 0) p.roundRect(x, y, cw - 3, ch - 5, 4, C.accent, 0.3 + 0.7 * Math.min(1, min / 60));
        });
        T(d.total ? clock(d.total) : '-', 864, cy, { align: 'right', maxWidth: 122, color: d.total ? C.text : C.muted });
      });
      muted('어두움 = 짧게 · 밝음 = 한 시간 내내', 44, 770);
      p.roundRect(24, 802, 852, 62, 10, C.panel);
      T(`${t.games}판을 했어요`, 48, 833, { size: 22, bold: true });
      if (t.prevTotal !== null) {
        const diff = Math.round(t.total - t.prevTotal);
        T(diff ? `지난주보다 ${clock(Math.abs(diff))} ${diff > 0 ? '더' : '덜'} 했어요` : '지난주와 똑같이 했어요', 852, 833, { size: 22, align: 'right', color: C.muted });
      }
    }

    p.clear(C.bg);
    header();
    ({ season, chars, duo, time }[v.tab] ?? recent)();
    muted('Nimble Neuron이 보증하지 않음 · 데이터: 이터널 리턴 공식 API · 그림: dak.gg', 450, 884, { align: 'center', maxWidth: 840 });
  }

  function render(view) {
    const p = load();
    if (!p) return null;
    try {
      draw(p, view);
      return p.png();
    } catch (err) {
      console.error('이터널 리턴 그림 그리기 실패(글자 화면으로 대신):', err);
      return null;
    }
  }

  return { render, warm: () => render(sampleView()) !== null };
}

// 미리 데우기용 샘플(아이콘 없이 그린다)
function sampleView() {
  const now = Date.now();
  const games = [0, 1, 2, 3, 4].map(i => ({ id: i, mode: 3, char: i, rank: i + 1, win: i === 0, tk: 9, k: 4, a: 5, d: 2, dmg: 15234, rpGain: 12 - i * 6, rpAfter: 0, at: now - (i + 1) * 3600000, sec: 1200, items: [], seasonId: 0, level: 67, team: 1 }));
  return { tab: 'all', searched: 5, player: { name: '미리 데우기', level: 189 }, rank: { rp: 4312, rank: 2210 }, tier: { text: '플래티넘 2 · 12 RP', emblem: null }, season: '시즌 13', summary: summarizeEr(games), chars: characterRows(games).slice(0, 3), games, names: {}, icons: {}, now };
}

const defaultRenderer = createErRenderer();
const renderEr = view => defaultRenderer.render(view);
const warmErRender = () => defaultRenderer.warm();

module.exports = { renderEr, createErRenderer, warmErRender };
