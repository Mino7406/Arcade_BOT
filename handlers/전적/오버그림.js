// 오버그림.js — 오버워치 전적 화면(경쟁전 · 빠른 대전 · 시즌)을 PNG 한 장으로 그린다. 롤·발로란트·이터널 리턴 그림과 같은 그림판·같은 규칙.
// 글자는 20px 이상(디스코드가 900px 그림을 채팅 폭으로 줄여 보여준다). 폰트·그림판을 못 쓰면 render 는 null.
const path = require('path');
const { loadFont, sharedPainter } = require('../레이드/그림판');
const { drawIconFile } = require('./아이콘');
const { ringContours } = require('./표시');

const W = 900;
const H = 900;
const RENDER_SCALE = 0.75;
const BOTTOM = 864; // 본문이 끝나는 높이(그 아래는 출처 줄)
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
const TIER_DIR = path.join(__dirname, '..', '..', 'assets', '티어'); // /티어와 같은 그림
const C = { bg: '#14161c', panel: '#1f222b', text: '#ffffff', muted: '#9aa0ad', accent: '#f99e1a', hole: '#3a3f4d', winBar: '#2dd4bf', loseBar: '#ff4655', warn: '#ffd166' };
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

function createOwRenderer({ fontDir = FONT_DIR } = {}) {
  let fonts = null, painter = null, unavailable = false;

  function load() {
    if (painter || unavailable) return painter;
    try {
      fonts = { regular: loadFont(path.join(fontDir, 'NanumGothic-Regular.ttf')), bold: loadFont(path.join(fontDir, 'NanumGothic-Bold.ttf')) };
      const fallback = loadFont(path.join(fontDir, 'DejaVuSans.ttf')); // 나눔고딕에 없는 글자는 이 폰트로
      fonts.regular.fallback = fallback; fonts.bold.fallback = fallback;
      painter = sharedPainter(W, H, RENDER_SCALE); // 다른 전적과 같은 그림판 하나를 함께 쓴다
    } catch (err) {
      unavailable = true;
      console.error('오버워치 그림을 쓸 수 없어 글자 화면으로 대신합니다:', err.message);
    }
    return painter;
  }

  function draw(p, v) {
    const T = (s, x, y, o = {}) => p.text(o.bold ? fonts.bold : fonts.regular, String(s), x, y, { size: 20, color: C.text, align: 'left', ...o });
    const muted = (s, x, y, o = {}) => T(s, x, y, { color: C.muted, ...o });
    const tierIcon = (name, cx, cy, size) => drawIconFile(p, path.join(TIER_DIR, `${name}.png`), cx, cy, size);
    const empty = (y, message) => { const cy = (y + BOTTOM) / 2; p.roundRect(24, y, 852, BOTTOM - y, 12, C.panel); T('기록 없음', 450, cy - 22, { size: 32, bold: true, align: 'center' }); muted(message, 450, cy + 24, { align: 'center', size: 22, maxWidth: 800 }); };

    function header() {
      p.roundRect(24, 24, 852, 126, 12, C.panel);
      p.rect(24, 40, 6, 94, C.accent);
      p.circle(88, 87, 46, C.hole);
      drawIconFile(p, v.icons.avatar, 88, 87, 96, { circle: true });
      T(`${v.player.name}#${v.player.tag}`, 150, 66, { size: 36, bold: true, maxWidth: 700 });
      if (v.note) T(v.note, 856, 112, { color: C.warn, align: 'right', maxWidth: 340 });
      const details = [v.at ? `${dateText(v.at, v.now)} 갱신` : '', v.player.endorsement ? `추천 레벨 ${v.player.endorsement}` : ''].filter(Boolean);
      muted(details.join(' · ') || '오버워치', 150, 112, { size: 22, maxWidth: 340 });
    }

    // 역할별 티어 칸. 자유(6대6)는 티어가 있을 때만 넷째 칸으로 붙는다.
    function ranks(y, h) {
      const list = ROLES.filter(([role]) => role !== 'open' || v.ranks.open);
      const wide = list.length < 4, gap = 10, w = (852 - gap * (list.length - 1)) / list.length;
      const icon = wide ? 84 : 60, tx = wide ? 110 : 76, cy = y + h / 2;
      list.forEach(([role, name], i) => {
        const x = 24 + i * (w + gap), r = v.ranks[role];
        p.roundRect(x, y, w, h, 10, C.panel);
        tierIcon(r ? `ow_${r.tier}` : `pos_ow_${role}`, x + 10 + icon / 2, cy, r ? icon : icon * 0.6);
        muted(name, x + tx, cy - 18);
        T(r ? r.text : '배치 전', x + tx, cy + 16, { size: 24, bold: true, color: r ? C.text : C.muted, maxWidth: w - tx - 12 });
      });
    }

    // 승패 도넛 + 10분 평균
    function summary(y, h, label, t) {
      p.roundRect(24, y, 852, h, 10, C.panel);
      const cy = y + h / 2, start = -Math.PI / 2, turn = Math.PI * 2;
      const won = t.wins / t.games, played = (t.games - t.draws) / t.games;
      p.fill(ringContours(98, cy, 54, 38, start, start + turn), C.hole); // 무승부는 빈 고리로 남는다
      if (t.wins) p.fill(ringContours(98, cy, 54, 38, start, start + turn * won), C.winBar);
      if (losses(t)) p.fill(ringContours(98, cy, 54, 38, start + turn * won, start + turn * played), C.loseBar);
      T(winRate(t), 98, cy, { align: 'center', bold: true });
      muted(label, 172, cy - 38, { maxWidth: 250 });
      T(`${num(t.games)}전 ${num(t.wins)}승 ${num(losses(t))}패`, 172, cy, { size: 24, bold: true, maxWidth: 260 });
      muted(`플레이 ${clock(t.sec)}`, 172, cy + 38, { maxWidth: 250 });
      muted('10분 평균', 696, y + 24, { align: 'center' });
      [['KDA', kda(t)], ['처치', per10(t, 'elims').toFixed(1)], ['죽음', per10(t, 'deaths').toFixed(1)], ['피해', num(per10(t, 'dmg'))], ['치유', num(per10(t, 'heal'))]].forEach(([name, value], i) => {
        const x = [476, 560, 640, 732, 828][i];
        T(value, x, cy + 6, { size: 26, bold: true, align: 'center', maxWidth: 76 });
        muted(name, x, cy + 42, { align: 'center' });
      });
    }

    // 표: columns 는 [이름, 가운데 x, 값, 글자 모양]
    function table(y, rows, rowH, first, columns, drawFirst) {
      muted(first, 48, y);
      columns.forEach(([label, x]) => muted(label, x, y, { align: 'center' }));
      rows.forEach((r, i) => {
        const top = y + 16 + i * rowH, cy = top + (rowH - 8) / 2;
        p.roundRect(24, top, 852, rowH - 8, 10, C.panel);
        drawFirst(r, cy);
        columns.forEach(([, x, value, o]) => T(value(r), x, cy, { size: 22, align: 'center', maxWidth: 84, ...o }));
      });
    }
    const heroTable = (y, rowH) => table(y, v.mode.heroes, rowH, '영웅', [
      ['판수', 372, h => `${num(h.games)}판`], ['승률', 460, winRate, { size: 24, bold: true }], ['KDA', 546, kda], ['10분 처치', 638, h => per10(h, 'elims').toFixed(1)], ['10분 피해', 734, h => num(per10(h, 'dmg'))], ['10분 치유', 828, h => num(per10(h, 'heal'))],
    ], (h, cy) => {
      p.circle(68, cy, 27, C.hole);
      drawIconFile(p, v.icons.heroes[h.hero], 68, cy, 54, { circle: true });
      T(v.names[h.hero] ?? h.hero, 108, cy - 13, { size: 22, bold: true, maxWidth: 210 });
      muted(clock(h.sec), 108, cy + 14, { maxWidth: 210 });
    });

    function comp() {
      muted(v.rankSeason ? `${seasonText(v.rankSeason)} 티어` : '티어', 28, 174);
      ranks(194, 108);
      if (!v.mode?.all.games) return empty(314, '경쟁전 기록이 없어요');
      summary(314, 150, `${v.mode.season ? `${seasonText(v.mode.season)} ` : ''}경쟁전`, v.mode.all);
      heroTable(484, 73);
    }
    function quick() {
      muted('빠른 대전 · 지금까지 모두 합친 기록', 28, 174);
      if (!v.mode?.all.games) return empty(194, '빠른 대전 기록이 없어요');
      summary(194, 150, '빠른 대전', v.mode.all);
      heroTable(364, 69);
    }
    function season() {
      muted('시즌별 경쟁전 · 역할 고정과 자유를 더한 기록', 28, 174);
      if (!v.seasons) return empty(194, '이 계정은 지난 시즌 기록을 볼 수 없어요');
      if (!v.seasons.length) return empty(194, '경쟁전 기록이 없어요');
      table(210, v.seasons, 79, '시즌', [
        ['판수', 218, s => `${num(s.games)}판`], ['승패', 350, s => `${num(s.wins)}승 ${num(losses(s))}패`, { maxWidth: 160 }], ['승률', 640, winRate, { size: 24, bold: true }], ['KDA', 720, kda], ['플레이', 812, s => clock(s.sec), { maxWidth: 104 }],
      ], (s, cy) => {
        T(seasonText(s.season), 48, cy, { size: 22, bold: true, maxWidth: 124 });
        p.roundRect(446, cy - 5, 150, 10, 5, C.hole);
        if (s.wins) p.roundRect(446, cy - 5, Math.max(10, 150 * s.wins / s.games), 10, 5, C.winBar);
      });
    }

    p.clear(C.bg);
    header();
    ({ comp, quick, season })[v.tab]();
    muted('넥슨·Blizzard가 보증하지 않음 · 데이터: 넥슨 오버워치 홈페이지, OverFast', 450, 884, { align: 'center', maxWidth: 840 });
  }

  function render(view) {
    const p = load();
    if (!p) return null;
    try {
      draw(p, view);
      return p.png();
    } catch (err) {
      console.error('오버워치 그림 그리기 실패(글자 화면으로 대신):', err);
      return null;
    }
  }

  return { render, warm: () => render(sampleView()) !== null };
}

// 미리 데우기용 샘플(아이콘 없이 그린다)
function sampleView() {
  const all = { games: 49, wins: 26, draws: 0, sec: 32513, elims: 900, deaths: 310, assists: 420, dmg: 350000, heal: 210000 };
  return {
    tab: 'comp', player: { name: '미리데우기', tag: '1234', endorsement: 4 }, at: Date.now(), now: Date.now(), note: '', ranks: { damage: { tier: 'gold', div: 1, text: '골드 1' } }, rankSeason: 26,
    mode: { season: 26, all, heroes: [{ hero: '아나', ...all }] }, seasons: null, names: {}, icons: { avatar: null, heroes: {} },
  };
}

const defaultRenderer = createOwRenderer();
const renderOw = view => defaultRenderer.render(view);
const warmOwRender = () => defaultRenderer.warm();

module.exports = { renderOw, createOwRenderer, warmOwRender, seasonText };
