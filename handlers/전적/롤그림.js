// 롤그림.js — 롤 전적(유저 정보 · 랭크 · 최근 20판 통계 · 최근 5경기)을 PNG 한 장으로 그린다. op.gg 구성에서 10명 표시는 뺐다.
// 공통 모양(머리 판·통계 칸·경기 줄)은 꾸밈.js 에 있고, 여기에는 롤에만 있는 것을 둔다. 폰트·그림판을 못 쓰면 render 는 null.
const { cardRenderer, tintOf, X, BODY, SIDE, RX } = require('./꾸밈');
const { ratio, killParticipation, queueLabel, summarize } = require('./집계');
const { timeAgo } = require('./표시');

const TIER_KO = { IRON: '아이언', BRONZE: '브론즈', SILVER: '실버', GOLD: '골드', PLATINUM: '플래티넘', EMERALD: '에메랄드', DIAMOND: '다이아몬드', MASTER: '마스터', GRANDMASTER: '그랜드마스터', CHALLENGER: '챌린저' };
const APEX = new Set(['MASTER', 'GRANDMASTER', 'CHALLENGER']);
const DIVISION = { I: 1, II: 2, III: 3, IV: 4 };
const LANE_KO = { TOP: '탑', JUNGLE: '정글', MIDDLE: '미드', BOTTOM: '원딜', UTILITY: '서폿' };
const QUEUE_TAB = { all: '전체', solo: '솔랭', flex: '자랭', normal: '일반', aram: '칼바람', arena: '아레나' };
const MULTI_KO = { 2: '더블킬', 3: '트리플킬', 4: '쿼드라킬', 5: '펜타킬' };

function tierText(rank) {
  if (!rank) return '언랭크';
  const name = TIER_KO[rank.tier] ?? rank.tier;
  return APEX.has(rank.tier) ? name : `${name} ${DIVISION[rank.rank] ?? rank.rank}`;
}

const ratingText = r => (r === null ? 'Perfect' : r.toFixed(2));
const LIGHT = '#8fb4ff'; // 랭크가 없을 때 칸 색

const FOOTER = 'Riot Games가 보증하지 않음 · 데이터: Riot API';

function draw(k, v) {
  const { p, C, T, muted, panel, icon, slot, stack, bar } = k;
  const icons = v.icons ?? {}, names = v.names ?? {}, sum = v.summary, now = v.now ?? Date.now();
  const nameOf = champ => names[champ] ?? champ;
  const top = sum.champs[0]?.champ;
  k.header({
    w: 412, aw: 230, name: v.name, line: `#${v.tag}`, detail: v.level ? `레벨 ${v.level}` : '', emblem: icons.profile, circle: true,
    art: icons.arts?.[top], artOpt: { size: 260, focus: [0.5, 0.36] },
  });

  // 랭크 두 칸: 색은 티어 엠블럼에서 가져온다
  const rankBox = (x, label, rank, emblem) => {
    const file = rank ? emblem : icons.unranked, w = 330, tx = x + 112;
    panel(x, X, w, 120, { tint: tintOf(file) ?? LIGHT, strength: rank ? 0.45 : 0.14 });
    if (file) icon(file, x + 58, 76, 100); else p.circle(x + 58, 76, 38, C.hole);
    muted(label, tx, 40);
    T(tierText(rank), tx, 71, { size: 28, bold: true, maxWidth: w - 126, color: rank ? C.text : C.muted });
    if (!rank) return;
    const games = rank.wins + rank.losses;
    T(`${rank.lp ?? 0} LP`, x + w - 14, 40, { size: 24, bold: true, align: 'right', color: C.accent });
    muted(`${rank.wins}승 ${rank.losses}패`, tx, 101, { maxWidth: 146 });
    if (games) { T(`${Math.round(100 * rank.wins / games)}%`, x + w - 14, 101, { align: 'right' }); bar(tx, 119, w - 126, rank.wins / games, C.win, 6); }
  };
  rankBox(436, '솔로랭크', v.solo, icons.solo);
  rankBox(774, '자유랭크', v.flex, icons.flex);

  if (!sum.games) return k.footer(FOOTER, k.empty('최근 경기 기록이 없어요'));
  k.record({
    title: `${QUEUE_TAB[v.queue] ?? '전체'} 최근 ${sum.games}판`, total: sum, big: `평점 ${ratingText(sum.rating)}`,
    small: `${sum.avgK.toFixed(1)} / ${sum.avgD.toFixed(1)} / ${sum.avgA.toFixed(1)}`, results: (v.form ?? []).map(win => (win ? 'win' : 'loss')),
  });
  k.most(sum.champs.map(c => ({ file: icons.champs?.[c.champ], name: nameOf(c.champ), games: c.games, sub: `평점 ${ratingText(c.rating)}`, rate: c.wins / c.games })));
  if (sum.positions.length) {
    panel(X, BODY + 410, SIDE, 120);
    sum.positions.forEach((pos, i) => {
      const cy = BODY + 441 + i * 58;
      icon(icons.positions?.[pos.pos], X + 42, cy, 40);
      T(LANE_KO[pos.pos] ?? pos.pos, X + 80, cy, { size: 24, bold: true });
      muted(`${pos.games}판`, X + 142, cy);
      T(k.pct(pos.wins / pos.games), X + SIDE - 14, cy, { size: 26, bold: true, align: 'right', color: k.rateColor(pos.wins / pos.games) });
    });
  } else k.facts([['평균 킬', sum.avgK.toFixed(1)], ['데스', sum.avgD.toFixed(1)], ['어시', sum.avgA.toFixed(1)]]); // 칼바람·아레나는 포지션이 없다

  k.list(v.matches, 5, (m, y, h) => {
    const cy = y + h / 2, art = icons.arts?.[m.champ], [tint, color] = k.resultColor(m.win ? 'win' : 'loss');
    k.row(y, h, { tint, edge: tint, art, artOpt: { size: 150, focus: [0.5, 0.36] } });
    if (!art) k.face(icons.champs?.[m.champ], RX + 62, cy, 72);
    if (MULTI_KO[m.multi]) { p.roundRect(RX + 14, y + h - 34, 96, 27, 4, C.lose); T(MULTI_KO[m.multi], RX + 62, y + h - 20, { align: 'center', bold: true, maxWidth: 88 }); }
    T(m.win ? '승리' : '패배', RX + 132, cy - 29, { size: 28, bold: true, color });
    T(`${queueLabel(m.queue)} ${Math.round(m.dur / 60)}분`, RX + 132, cy + 3, { maxWidth: 142 });
    muted(timeAgo(m.ts, now), RX + 132, cy + 32, { maxWidth: 142 });
    [0, 1].forEach(i => slot(icons.spells?.[m.spells?.[i]], RX + 296, cy - 19 + i * 38, 34));
    slot(icons.runes?.[m.keystone], RX + 335, cy - 19, 34, { circle: true });
    slot(icons.styles?.[m.subStyle], RX + 335, cy + 19, 34, { circle: true, inner: 26 });
    const r = ratio(m.k, m.d, m.a);
    stack(RX + 431, cy, `${m.k} / ${m.d} / ${m.a}`, r === null ? 'Perfect' : `평점 ${ratingText(r)}`, { size: 30, maxWidth: 144 });
    for (let i = 0; i < 7; i++) slot(icons.items?.[m.items?.[i]], RX + 530 + i * 37.5, cy - 20, 35, { circle: i === 6 });
    muted(`CS ${m.cs} (${(m.cs / Math.max(1, m.dur / 60)).toFixed(1)})`, RX + 512, cy + 26, { maxWidth: 126 });
    T(`킬관여 ${Math.round(100 * killParticipation(m))}%`, RX + 772, cy + 26, { align: 'right', maxWidth: 130 });
  });
  return k.footer(FOOTER);
}

// 미리 데우기용 샘플(아이콘 없이 그린다)
function sampleView() {
  const matches = [0, 1, 2, 3, 4].map(i => ({
    id: `W${i}`, ts: Date.now() - (i + 1) * 3600000, dur: 1500 + i * 60, queue: i % 2 ? 440 : 420, win: i % 2 === 0, champ: 'Ahri', champId: 103,
    k: 8 - i, d: 3 + i, a: 6, cs: 180, lvl: 16, items: [0, 0, 0, 0, 0, 0, 0], spells: [4, 14], keystone: 0, subStyle: 0, vision: 1, pos: 'MIDDLE', multi: 0, teamKills: 30,
  }));
  return {
    name: '미리 데우기', tag: 'KR1', level: 100, queue: 'all', solo: { tier: 'GOLD', rank: 'II', lp: 50, wins: 10, losses: 10 }, flex: null,
    summary: summarize(matches), matches, form: matches.map(m => m.win), icons: {}, names: { Ahri: '아리' },
  };
}

const createLolRenderer = cardRenderer({ name: '롤', theme: 'lol', draw, sample: sampleView });
const defaultRenderer = createLolRenderer();
const renderLol = view => defaultRenderer.render(view);
const warmLolRender = () => defaultRenderer.warm();

module.exports = { renderLol, createLolRenderer, tierText, warmLolRender };
