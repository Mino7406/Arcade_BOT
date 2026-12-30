// 오버그림.js — 오버워치 전적 화면(전체 · 경쟁전 · 빠른 대전 · 시즌)을 PNG 한 장으로 그린다.
// 공통 모양은 꾸밈.js 에 있다. 폰트·그림판을 못 쓰면 render 는 null.
const path = require('path');
const { cardRenderer, tintOf, X, GAP, BODY, BOTTOM, SIDE, RX } = require('./꾸밈');

const TIER_DIR = path.join(__dirname, '..', '..', 'assets', '티어'); // /티어와 같은 그림
const LEVEL_DIR = path.join(__dirname, '..', '..', 'assets', '추천레벨'); // 게임의 추천 레벨 아이콘 1~5
const ROLES = [['tank', '돌격'], ['damage', '공격'], ['support', '지원'], ['open', '자유']];

const num = n => Math.round(n).toLocaleString('en-US');
const winRate = t => (t.games ? `${Math.round(100 * t.wins / t.games)}%` : '-');
const losses = t => Math.max(0, t.games - t.wins - t.draws);
const kda = t => ((t.elims + t.assists) / Math.max(1, t.deaths)).toFixed(2);
const per10 = (t, key) => (t.sec ? t[key] * 600 / t.sec : 0);
// 자료의 시즌 번호는 계속 이어지지만(21, 22 …) 게임은 2026년부터 해마다 1시즌으로 다시 센다(한 해 6시즌).
const seasonText = n => (n > 20 ? `${2026 + Math.floor((n - 21) / 6)} 시즌 ${(n - 21) % 6 + 1}` : `시즌 ${n}`);
function clock(sec) {
  const m = Math.round(sec / 60), h = Math.floor(m / 60);
  return h >= 100 ? `${num(h)}시간` : h ? `${h}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
}
// 한국 날짜. 올해가 아니면 연도도 적는다.
function dateText(at, now) {
  const kst = ms => new Date(ms + 9 * 3600_000), d = kst(at);
  const year = d.getUTCFullYear();
  return `${year === kst(now).getUTCFullYear() ? '' : `${year}년 `}${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

const FOOTER = '넥슨·Blizzard가 보증하지 않음 · 데이터: 넥슨 오버워치 홈페이지, OverFast';
const TAB_NAME = { all: '전체', comp: '경쟁전', quick: '빠른 대전', season: '시즌별 경쟁전' };
const FACE = [0.5, 0.42]; // 영웅 초상화에서 얼굴이 있는 곳
const PER10 = t => [['처치', per10(t, 'elims').toFixed(1)], ['죽음', per10(t, 'deaths').toFixed(1)], ['도움', per10(t, 'assists').toFixed(1)], ['피해', num(per10(t, 'dmg'))], ['치유', num(per10(t, 'heal'))]];

function draw(k, v) {
  const { C, T, muted, width, panel, icon, stack } = k;
  const right = 1120 - X;
  const hero = name => v.icons.heroes[name];

  function header() {
    const details = [TAB_NAME[v.tab], v.at ? `${dateText(v.at, v.now)} 갱신` : ''].filter(Boolean);
    k.header({ name: v.player.name, corner: `#${v.player.tag}`, detail: details.join(' · '), note: v.note, badge: v.player.endorsement >= 1 && v.player.endorsement <= 5 ? path.join(LEVEL_DIR, `${v.player.endorsement}.png`) : null, emblem: v.icons.avatar, circle: true, card: v.icons.card, art: hero(v.favorite), aw: 270, artOpt: { size: 230, focus: FACE } });
  }
  const none = message => { k.page(900); header(); return k.footer(FOOTER, k.empty(message)); };

  // 역할별 티어 칸(색은 티어 그림에서). 자유(6대6)는 티어가 있을 때만 넷째로 붙는다.
  const roles = ROLES.filter(([role]) => role !== 'open' || v.ranks.open);
  function rankBox([role, name], x, y, w, h, label = name) {
    const r = v.ranks[role], file = path.join(TIER_DIR, `${r ? `ow_${r.tier}` : `pos_ow_${role}`}.png`), size = Math.min(92, h - 6), narrow = w < 280, ix = narrow ? 46 : 58, tx = narrow ? 94 : 114;
    panel(x, y, w, h, { tint: r ? tintOf(file) : null, strength: 0.42 });
    icon(file, x + ix, y + h / 2, r ? size : size * 0.55);
    muted(label, x + tx, y + h / 2 - 17, { maxWidth: w - tx - 10 });
    T(r ? r.text : '배치 전', x + tx, y + h / 2 + 16, { size: 27, bold: true, color: r ? C.text : C.muted, maxWidth: w - tx - 10 });
  }
  const total = t => ({ games: t.games, wins: t.wins, losses: losses(t) });
  const record = title => { const t = v.mode.all; return k.record({ title, total: total(t), main: `${num(t.wins)}승 ${num(losses(t))}패`, big: `KDA ${kda(t)}`, small: `${num(t.games)}판`, note: `플레이 ${clock(t.sec)}` }); };

  // 영웅 줄: 그 영웅의 초상화와 색. 칸 이름은 맨 위에 한 번만 적는다.
  const columns = [['승률', 356, winRate], ['KDA', 446, kda], ['10분 처치', 538, h => per10(h, 'elims').toFixed(1)], ['피해', 632, h => num(per10(h, 'dmg'))], ['치유', 722, h => num(per10(h, 'heal'))]];
  function heroes(count, top) {
    columns.forEach(([name, x]) => muted(name, RX + x, top + 13, { align: 'center' }));
    muted('오래 한 영웅', RX + 6, top + 13);
    k.list(v.mode.heroes, count, (h, y, rh) => {
      const cy = y + rh / 2, file = hero(h.hero);
      k.row(y, rh, { tint: tintOf(file) ?? C.accent, strength: 0.5, art: file, artOpt: { size: 128, focus: FACE } });
      if (!file) k.face(null, RX + 58, cy, 54);
      T(v.names[h.hero] ?? h.hero, RX + 132, cy - 14, { size: 26, bold: true, maxWidth: 176 });
      muted(`${num(h.games)}판 · ${clock(h.sec)}`, RX + 132, cy + 17, { maxWidth: 176 });
      columns.forEach(([name, x, value]) => T(value(h), RX + x, cy, { size: 28, bold: true, align: 'center', maxWidth: 86, color: name === '승률' && h.games ? k.rateColor(h.wins / h.games) : C.text }));
    }, top + 30);
  }

  function averages() {
    panel(RX, BODY, right - RX, 92, { tint: C.accent, strength: 0.2 });
    T('10분 평균', RX + 24, BODY + 46, { size: 26, bold: true });
    PER10(v.mode.all).forEach(([name, value], i) => stack(RX + 244 + i * 118, BODY + 46, value, name, { size: 30, maxWidth: 108 }));
  }

  // 전체: 왼쪽은 합계와 모드별 칸, 오른쪽은 티어(없으면 10분 평균)와 오래 한 영웅
  function modeBox(title, t, y, h, small) {
    panel(X, y, SIDE, h, { tint: C.accent, strength: 0.16 });
    const x0 = X + 20, x1 = X + SIDE - 20;
    if (!t?.games) { muted(title, x0, y + 28, { maxWidth: x1 - x0 }); return muted('기록이 없어요', X + SIDE / 2, y + h / 2 + 12, { align: 'center' }); }
    const games = `${num(t.games)}판`;
    muted(title, x0, y + 28, { maxWidth: x1 - x0 - width(games, 22) - 10 });
    muted(games, x1, y + 28, { align: 'right' });
    T(winRate(t), x0, y + 70, { size: 36, bold: true, color: k.rateColor(t.wins / t.games) });
    T(`${num(t.wins)}승 ${num(losses(t))}패`, x1, y + 72, { size: 24, bold: true, align: 'right', maxWidth: 176 });
    k.splitBar(x0, y + 98, x1 - x0, 12, total(t));
    muted(small ?? `KDA ${kda(t)}`, x0, y + h - 28);
    return muted(clock(t.sec), x1, y + h - 28, { align: 'right' });
  }
  function all() {
    if (!v.mode?.all.games) return none('아직 기록이 없어요');
    header();
    const y0 = record('전체 기록'), h = (BOTTOM - y0 - GAP) / 2;
    modeBox('빠른 대전', v.mode.quick, y0, h);
    modeBox('경쟁전', v.mode.comp, y0 + h + GAP, h, v.mode.season ? seasonText(v.mode.season) : undefined); // 한 시즌 것뿐이면 시즌을 적는다
    // 티어는 세 칸. 자유 티어가 있으면 배치 전인 역할 하나와 바꾼다
    const first = [...ROLES].sort((a, b) => !!v.ranks[b[0]] - !!v.ranks[a[0]]).slice(0, 3), w = (right - RX - 2 * GAP) / 3;
    if (Object.keys(v.ranks).length) ROLES.filter(r => first.includes(r)).forEach((r, i) => rankBox(r, RX + i * (w + GAP), BODY, w, 92));
    else averages();
    heroes(5, BODY + 92 + GAP);
    return k.footer(FOOTER);
  }

  function comp() {
    if (!v.mode?.all.games) { // 티어는 있는데 기록이 없는 사람: 티어 칸을 가로로 놓는다
      k.page(980); header();
      const w = (948 - (roles.length - 1) * GAP) / roles.length;
      roles.forEach((r, i) => rankBox(r, X + i * (w + GAP), BODY, w, 100));
      return k.footer(FOOTER, k.empty('경쟁전 기록이 없어요', BODY + 100 + GAP));
    }
    header();
    const y0 = record(v.mode.season ? seasonText(v.mode.season) : '경쟁전');
    // 티어를 받은 시즌이 기록의 시즌과 다르면(새 시즌에 아직 안 한 사람) 티어 칸에 시즌을 적는다
    const other = v.rankSeason && v.mode.season && v.rankSeason !== v.mode.season ? ` · ${seasonText(v.rankSeason)}` : '';
    const pitch = (BOTTOM + GAP - y0) / roles.length;
    roles.forEach((r, i) => rankBox(r, X, y0 + i * pitch, SIDE, pitch - GAP, r[1] + other));
    averages();
    heroes(5, BODY + 92 + GAP);
    return k.footer(FOOTER);
  }
  function quick() {
    if (!v.mode?.all.games) return none('빠른 대전 기록이 없어요');
    header();
    const y0 = record('모두 합친 기록'), h = BOTTOM - y0;
    panel(X, y0, SIDE, h, { tint: C.accent, strength: 0.16 });
    T('10분 평균', X + 20, y0 + 36, { size: 26, bold: true });
    PER10(v.mode.all).forEach(([name, value], i) => {
      const cy = y0 + 92 + i * 56;
      muted(name, X + 20, cy, { size: 24 });
      T(value, X + SIDE - 20, cy, { size: 32, bold: true, align: 'right', maxWidth: 170 });
    });
    heroes(7, BODY);
    return k.footer(FOOTER);
  }

  // 시즌: 막대 길이는 판수, 색은 승패. 앞에는 그 시즌에 오래 한 영웅 셋
  function season() {
    if (!v.seasons) return none('이 계정은 지난 시즌 기록을 볼 수 없어요');
    if (!v.seasons.length) return none('경쟁전 기록이 없어요');
    header();
    const columns = [['판수', 816, s => `${num(s.games)}판`, 24], ['승률', 896, winRate, 28], ['KDA', 972, kda, 26], ['플레이', 1052, s => (s.sec >= 3600 ? `${num(s.sec / 3600)}시간` : clock(s.sec)), 24]];
    columns.forEach(([label, x]) => muted(label, x, BODY + 14, { align: 'center' }));
    muted('많이 한 영웅', X + 246, BODY + 14, { align: 'center' });
    muted('승패', X + 456, BODY + 14, { align: 'center' });
    const top = BODY + 32, pitch = (BOTTOM + GAP - top) / 8, h = pitch - GAP, most = Math.max(...v.seasons.map(s => s.games));
    v.seasons.forEach((s, i) => {
      const y = top + i * pitch, cy = y + h / 2, files = (s.heroes ?? []).map(hero);
      panel(X, y, right - X, h, { tint: tintOf(files[0]) ?? C.accent, strength: 0.42, edge: tintOf(files[0]) ?? C.accent });
      T(seasonText(s.season), X + 22, cy, { size: 26, bold: true, maxWidth: 142 });
      files.forEach((f, j) => k.face(f, X + 200 + j * 46, cy, 44));
      k.splitBar(X + 326, cy - 8, 260 * Math.max(0.12, s.games / most), 16, { wins: s.wins, draws: s.draws, losses: losses(s) });
      muted(`${num(s.wins)}승 ${num(losses(s))}패`, X + 750, cy, { align: 'right', maxWidth: 146 });
      columns.forEach(([label, x, value, size]) => T(value(s), x, cy, { size, bold: true, align: 'center', maxWidth: 84, color: label === '승률' && s.games ? k.rateColor(s.wins / s.games) : C.text }));
    });
    return k.footer(FOOTER, top + v.seasons.length * pitch - GAP);
  }

  return { all, comp, quick, season }[v.tab]();
}

// 미리 데우기용 샘플(아이콘 없이 그린다)
function sampleView() {
  const all = { games: 49, wins: 26, draws: 0, sec: 32513, elims: 900, deaths: 310, assists: 420, dmg: 350000, heal: 210000 };
  return {
    tab: 'comp', player: { name: '미리데우기', tag: '1234', endorsement: 4 }, at: Date.now(), now: Date.now(), note: '', ranks: { damage: { tier: 'gold', div: 1, text: '골드 1' } }, rankSeason: 26,
    mode: { season: 26, all, heroes: [{ hero: '아나', ...all }] }, seasons: null, names: {}, icons: { avatar: null, heroes: {} },
  };
}

const createOwRenderer = cardRenderer({ name: '오버워치', theme: 'ow', draw, sample: sampleView });
const defaultRenderer = createOwRenderer();
const renderOw = view => defaultRenderer.render(view);
const warmOwRender = () => defaultRenderer.warm();

module.exports = { renderOw, createOwRenderer, warmOwRender, seasonText };
