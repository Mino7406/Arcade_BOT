// 이리그림.js — 이터널 리턴 전적 화면(모드별 최근 20판 · 시즌 · 실험체 · 듀오 · 플레이타임)을 PNG 한 장으로 그린다.
// 공통 모양은 꾸밈.js 에 있다. 폰트·그림판을 못 쓰면 render 는 null.
const { cardRenderer, tintOf, X, GAP, BODY, BOTTOM, SIDE, RX } = require('./꾸밈');
const { timeAgo } = require('./표시');
const { summarizeEr, characterRows, modeName, RANKED, COBALT } = require('./이리집계');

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

const FOOTER = 'Nimble Neuron이 보증하지 않음 · 데이터: 이터널 리턴 공식 API · 그림: dak.gg';
const FACE = [0.5, 0.36]; // 실험체 그림에서 얼굴이 있는 곳

function draw(k, v) {
  const { p, C, T, muted, panel, stack, pct } = k;
  const names = v.names ?? {}, icons = v.icons ?? {};
  const nameOf = id => names[id] ?? `실험체 ${id}`;
  const signColor = n => (n > 0 ? C.winText : n < 0 ? C.loseText : C.muted);
  const wide = 1120, right = wide - X;

  function header() {
    const details = [v.season, v.rank?.rp ? `${num(v.rank.rp)} RP` : '', v.rank?.rank ? `전체 ${num(v.rank.rank)}위` : ''].filter(Boolean);
    k.header({
      name: v.player.name || '이터널 리턴', corner: v.player.level ? `Lv.${v.player.level}` : '', line: v.tier.text, detail: details.join(' · ') || '이터널 리턴',
      emblem: icons.tier, art: icons.arts?.[v.hero], aw: 310, artOpt: { size: 270, focus: FACE },
    });
  }
  const none = message => { k.page(900); header(); return k.footer(FOOTER, k.empty(message)); };

  // ── 모드별 최근 20판 ── 왼쪽 통계, 오른쪽 최근 5경기
  function recent() {
    const sum = v.summary;
    if (!sum.games) return none(v.searched ? `최근 ${v.searched}판 안에 ${MODE_LABEL[v.tab]} 기록이 없어요` : '최근 경기 기록이 없어요');
    header();
    k.record({ title: `${MODE_LABEL[v.tab]} 최근 ${sum.games}판`, total: sum, big: `KDA ${sum.kda.toFixed(2)}`, small: `평균 TK ${sum.avgTk.toFixed(1)}`, results: (v.form ?? []).map(win => (win ? 'win' : 'loss')) });
    // 얼굴은 경기 줄과 같은 스킨으로(스킨 그림이 없으면 기본 얼굴)
    const skinOf = id => (icons.arts?.[id] ? { file: icons.arts[id], crop: { size: 104, focus: FACE } } : { file: icons.chars?.[id] });
    k.most(v.chars.map(c => ({ ...skinOf(c.char), name: nameOf(c.char), games: c.games, sub: `KDA ${c.kda.toFixed(2)}`, rate: c.winRate })));
    const placed = sum.top3 !== null; // 코발트만 있으면 등수가 없어 킬·어시를 보여 준다
    k.facts([placed ? ['TOP 3', pct(sum.top3)] : ['평균 킬', sum.avgK.toFixed(1)], placed ? ['평균 순위', place(sum.avgRank)] : ['평균 어시', sum.avgA.toFixed(1)], ['평균 딜량', num(sum.avgDmg)]]);
    k.list(v.games, 5, gameRow);
    return k.footer(FOOTER);
  }
  function gameRow(g, y, h) {
    const cy = y + h / 2, [tint, color] = k.resultColor(g.win ? 'win' : 'loss'), art = icons.arts?.[g.char];
    k.row(y, h, { tint, edge: tint, art, artOpt: { size: 165, focus: FACE } });
    if (!art) k.face(icons.chars?.[g.char], RX + 62, cy, 72);
    const result = g.mode === COBALT ? (g.win ? '승리' : '패배') : `${g.rank}등`; // 코발트는 팀 대 팀이라 등수 대신 승패를 쓴다
    const tx = RX + 132, rw = k.width(result, 30, true);
    T(result, tx, cy - 28, { size: 30, bold: true, color });
    T(nameOf(g.char), tx + rw + 12, cy - 27, { size: 24, bold: true, maxWidth: 194 - rw - 12 });
    T(`${modeName(g.mode)} · ${Math.round(g.sec / 60)}분`, tx, cy + 4, { maxWidth: 194 });
    muted(g.at === null ? '' : timeAgo(g.at, v.now), tx, cy + 32, { maxWidth: 194 });
    stack(RX + 402, cy, `${g.tk} / ${g.k} / ${g.a}`, `KDA ${((g.k + g.a) / Math.max(1, g.d)).toFixed(2)}`, { size: 30, maxWidth: 140 });
    stack(RX + 526, cy, num(g.dmg), '딜량', { size: 26, maxWidth: 88 });
    const ranked = g.mode === RANKED;
    for (let i = 0; i < 5; i++) {
      const item = g.items[i];
      k.slot(item && icons.items?.[item.id], RX + 600 + i * 38, ranked ? cy - 17 : cy, 36, { color: GRADE[item?.grade] ?? C.hole, alpha: item ? 0.8 : 0.5, inner: 33 });
    }
    if (ranked) T(`${signed(g.rpGain)} RP`, RX + 770, cy + 27, { size: 26, bold: true, align: 'right', color: signColor(g.rpGain) });
  }

  // ── 시즌 ── 위: RP 흐름과 숫자 여섯, 아래: 모드별 승률과 많이 한 실험체 셋
  function season() {
    const sum = v.summary;
    if (!sum.games) return none('이번 시즌 경기 기록이 없어요');
    header();
    const lw = 440, tx = X + lw + GAP, cw = (right - tx - 2 * GAP) / 3, top = 240, y2 = BODY + top + GAP, h2 = BOTTOM - y2;
    panel(X, BODY, lw, top, { tint: C.accent, strength: 0.16 });
    muted('랭크 RP', X + 20, BODY + 28);
    T(v.rank?.rp ? num(v.rank.rp) : '-', X + 20, BODY + 72, { size: 54, bold: true, maxWidth: 220 });
    rpChart(v.series, X + 20, BODY + 106, lw - 40, 92);
    const th = (top - GAP) / 2;
    [['승률', pct(sum.winRate)], ['TOP 3', pct(sum.top3)], ['평균 순위', place(sum.avgRank)], ['KDA', sum.kda.toFixed(2)], ['평균 딜량', num(sum.avgDmg)], ['플레이타임', clock(sum.sec / 60)]].forEach(([label, value], i) => {
      const x = tx + (i % 3) * (cw + GAP), y = BODY + Math.floor(i / 3) * (th + GAP);
      panel(x, y, cw, th);
      stack(x + cw / 2, y + th / 2, value, label, { size: 34, maxWidth: cw - 20 });
    });

    panel(X, y2, lw, h2);
    muted(`모드별 승률 · 최근 ${sum.games}판`, X + 20, y2 + 30, { maxWidth: lw - 40 });
    const modes = v.modes.slice(0, 5), step = Math.min(66, (h2 - 58) / modes.length); // 모드가 적으면 줄 사이를 벌린다
    modes.forEach((m, i) => {
      const cy = y2 + 52 + (i + 0.5) * step;
      T(m.name, X + 20, cy, { size: 24, bold: true, maxWidth: 104 });
      k.splitBar(X + 134, cy - 6, 136, 12, m);
      muted(`${m.games}판`, X + 338, cy, { align: 'right', maxWidth: 60 });
      T(pct(m.winRate), X + lw - 16, cy, { size: 26, bold: true, align: 'right', color: k.rateColor(m.winRate) });
    });
    v.chars.forEach((c, i) => {
      const x = tx + i * (cw + GAP), mid = x + cw / 2, art = icons.arts?.[c.char];
      panel(x, y2, cw, h2, { tint: tintOf(art) ?? C.accent, strength: 0.35, reach: 1.6 });
      k.art(art, [x, y2, cw, 176], x, cw, { size: 250, focus: [0.5, 0.42], fade: [0, 0], below: 0.45 });
      if (!art) k.face(icons.chars?.[c.char], mid, y2 + 84, 110);
      T(nameOf(c.char), mid, y2 + 178, { size: 27, bold: true, align: 'center', maxWidth: cw - 24 });
      T(pct(c.winRate), x + 18, y2 + 219, { size: 34, bold: true, color: k.rateColor(c.winRate) });
      T(`${c.games}판`, x + cw - 18, y2 + 219, { size: 24, align: 'right' });
      muted(`KDA ${c.kda.toFixed(2)}`, x + 18, y2 + 256, { maxWidth: 104 });
      muted(place(c.avgRank), x + cw - 18, y2 + 256, { align: 'right', maxWidth: 70 });
    });
    return k.footer(FOOTER);
  }
  // RP 흐름: 축 대신 변화량을 글자로 적고, 선은 오르내림만 보여 준다
  function rpChart(series, x, y, w, h) {
    if (series.length < 2) return muted(series.length ? '랭크를 두 판 이상 하면 흐름이 보여요' : '이번 시즌 랭크 기록이 없어요', x, y + h / 2, { maxWidth: w });
    const lo = Math.min(...series), hi = Math.max(...series), span = hi - lo || 1, floor = y + h;
    const px = i => x + 6 + i * (w - 12) / (series.length - 1), py = rp => floor - 8 - (rp - lo) * (h - 16) / span;
    const line = series.flatMap((rp, i) => [px(i), py(rp)]);
    const [r, g, b] = [1, 3, 5].map(i => parseInt(C.accent.slice(i, i + 2), 16)), y0 = y * p.s, len = h * p.s;
    p.shade([[px(0), floor, ...line, px(series.length - 1), floor]], (_, yy) => [r, g, b, 0.45 * Math.max(0, 1 - (yy - y0) / len)]); // 선 아래를 옅게 채운다
    for (let i = 1; i < series.length; i++) p.line(px(i - 1), py(series[i - 1]), px(i), py(series[i]), 3, C.accent);
    p.circle(px(series.length - 1), py(series.at(-1)), 7, C.text);
    const diff = series.at(-1) - series[0];
    T(`${signed(diff)} RP`, x + w, BODY + 58, { size: 28, bold: true, align: 'right', color: signColor(diff) });
    muted(`랭크 ${series.length}판 동안`, x + w, BODY + 90, { align: 'right' });
    muted(`최저 ${num(lo)}`, x, floor + 20);
    muted(`최고 ${num(hi)}`, x + w, floor + 20, { align: 'right' });
  }

  // ── 실험체 ── 줄마다 그 실험체 그림
  function chars() {
    const sum = v.summary;
    if (!sum.games) return none('이번 시즌 경기 기록이 없어요');
    header();
    const columns = [['승률', 516, r => pct(r.winRate), r => k.rateColor(r.winRate)], ['TOP 3', 628, r => pct(r.top3)], ['평균 순위', 736, r => place(r.avgRank)], ['KDA', 842, r => r.kda.toFixed(2)], ['TK', 930, r => r.avgTk.toFixed(1)], ['딜량', 1034, r => num(r.avgDmg)]];
    muted(`최근 ${sum.games}판 · 실험체 ${v.charCount}명`, X + 6, BODY + 16, { maxWidth: 320 });
    columns.forEach(([label, x]) => muted(label, x, BODY + 16, { align: 'center' }));
    const top = BODY + 34, pitch = (BOTTOM + GAP - top) / 7, h = pitch - GAP;
    v.chars.forEach((r, i) => {
      const y = top + i * pitch, cy = y + h / 2, art = icons.arts?.[r.char], file = art ?? icons.chars?.[r.char];
      k.row(y, h, { x: X, w: right - X, tint: tintOf(file) ?? C.accent, strength: 0.5, art, artOpt: { size: 150, focus: FACE } });
      if (!art) k.face(icons.chars?.[r.char], X + 60, cy, 52);
      T(nameOf(r.char), X + 134, cy, { size: 27, bold: true, maxWidth: 160 });
      T(`${r.games}판`, 444, cy, { size: 24, align: 'right' });
      columns.forEach(([, x, value, color]) => T(value(r), x, cy, { size: 27, bold: true, align: 'center', maxWidth: 104, color: color?.(r) ?? C.text }));
    });
    return k.footer(FOOTER, top + v.chars.length * pitch - GAP);
  }

  // ── 듀오 ── 사람 수만큼만 높이를 쓴다
  function duo() {
    if (!v.checked) return none('최근 경기 기록이 없어요');
    if (!v.duos.length) return none('최근 경기에서 같은 팀이었던 사람이 없어요');
    k.page(980);
    header();
    const columns = [['승패', 640, r => `${r.wins}승 ${r.losses}패`, 24], ['승률', 772, r => pct(r.winRate), 28], ['평균 순위', 888, r => place(r.avgRank), 26]];
    muted(`최근 ${v.checked}판에서 같은 팀이었던 사람`, X + 6, BODY + 16);
    columns.forEach(([label, x]) => muted(label, x, BODY + 16, { align: 'center' }));
    const top = BODY + 34, pitch = 62, most = v.duos[0].games;
    v.duos.forEach((r, i) => {
      const y = top + i * pitch, cy = y + 27;
      panel(X, y, 948, 54, { tint: C.accent, strength: 0.5 * r.games / most }); // 많이 같이 한 사람일수록 진하다
      T(i + 1, X + 34, cy, { size: 28, bold: true, align: 'center', color: i ? C.muted : C.gold });
      T(r.nickname, X + 70, cy, { size: 27, bold: true, maxWidth: 290 });
      k.splitBar(X + 376, cy - 7, 90 * Math.max(0.2, r.games / most), 14, r);
      T(`${r.games}판`, X + 536, cy, { size: 24, align: 'right' });
      columns.forEach(([label, x, value, size]) => T(value(r), x, cy, { size, bold: true, align: 'center', maxWidth: 120, color: label === '승률' ? k.rateColor(r.winRate) : C.text }));
    });
    return k.footer(FOOTER, top + v.duos.length * pitch - GAP);
  }

  // ── 플레이타임 ── 왼쪽 숫자 넷, 오른쪽 요일 × 시간 칸(많이 한 시간일수록 밝다)
  function time() {
    const t = v.play;
    if (!t.games) return none('최근 7일 동안 한 경기 기록이 없어요');
    header();
    const th = (BOTTOM - BODY - 3 * GAP) / 4;
    [[`최근 7일 · ${t.games}판`, clock(t.total)], ['하루 평균', clock(t.perDay)], ['한 판 평균', clock(t.perGame)], ['가장 오래 이어서', clock(t.longest)]].forEach(([label, value], i) => {
      const y = BODY + i * (th + GAP);
      panel(X, y, SIDE, th, i ? {} : { tint: C.accent, strength: 0.4 });
      stack(X + SIDE / 2, y + th / 2, value, label, { size: i ? 32 : 40, maxWidth: SIDE - 24 });
    });
    panel(RX, BODY, right - RX, BOTTOM - BODY);
    const x0 = RX + 108, y0 = BODY + 50, cw = 22.6, ch = 61;
    for (let hour = 0; hour < 24; hour += 3) muted(`${hour}시`, x0 + hour * cw + cw / 2, BODY + 28, { align: 'center' });
    t.days.forEach((d, row) => {
      const y = y0 + row * ch, cy = y + ch / 2 - 3;
      T(d.dow, RX + 16, cy, { size: 24, bold: true });
      muted(d.date, RX + 44, cy, { maxWidth: 60 });
      d.hours.forEach((min, hour) => {
        const x = x0 + hour * cw;
        p.roundRect(x, y, cw - 3, ch - 6, 4, C.hole, 0.55);
        if (min > 0) p.roundRect(x, y, cw - 3, ch - 6, 4, C.accent, 0.35 + 0.65 * Math.min(1, min / 60));
      });
      T(d.total ? clock(d.total) : '-', right - 12, cy, { align: 'right', maxWidth: 108, color: d.total ? C.text : C.muted });
    });
    muted('밝을수록 오래 했어요 · 한국 시간', RX + 16, BOTTOM - 26);
    if (t.prevTotal !== null) {
      const diff = Math.round(t.total - t.prevTotal);
      T(diff ? `지난주보다 ${clock(Math.abs(diff))} ${diff > 0 ? '더' : '덜'} 했어요` : '지난주와 똑같이 했어요', right - 12, BOTTOM - 26, { align: 'right', maxWidth: 380 });
    }
    return k.footer(FOOTER);
  }

  return ({ season, chars, duo, time }[v.tab] ?? recent)();
}

// 미리 데우기용 샘플(아이콘 없이 그린다)
function sampleView() {
  const now = Date.now();
  const games = [0, 1, 2, 3, 4].map(i => ({ id: i, mode: 3, char: i, rank: i + 1, win: i === 0, tk: 9, k: 4, a: 5, d: 2, dmg: 15234, rpGain: 12 - i * 6, rpAfter: 0, at: now - (i + 1) * 3600000, sec: 1200, items: [], seasonId: 0, level: 67, team: 1 }));
  return { tab: 'all', searched: 5, player: { name: '미리 데우기', level: 189 }, rank: { rp: 4312, rank: 2210 }, tier: { text: '플래티넘 2 · 12 RP', emblem: null }, season: '시즌 13', summary: summarizeEr(games), chars: characterRows(games).slice(0, 3), games, form: games.map(g => g.win), names: {}, icons: {}, now };
}

const createErRenderer = cardRenderer({ name: '이터널 리턴', theme: 'er', draw, sample: sampleView });
const defaultRenderer = createErRenderer();
const renderEr = view => defaultRenderer.render(view);
const warmErRender = () => defaultRenderer.warm();

module.exports = { renderEr, createErRenderer, warmErRender };
