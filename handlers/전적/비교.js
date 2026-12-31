// 비교.js — 게임마다 다른 전적 자료(각 그림의 view)를 비교 그림이 읽는 한 가지 모양으로 바꾼다.
// 한눈에 누가 앞서는지 보이게 이름 · 티어 · 항목 다섯만 넘긴다(자세한 기록은 각자의 전적 카드에 있다).
// 한 사람: {
//   name, tier, emblem, circle(엠블럼 대신 동그란 얼굴),
//   hero: { key, file, opt, big }     가장 많이 한 캐릭터. file 은 큰 그림을 받기 전까지 쓸 작은 그림, big 은 큰 그림을 놓는 법
//     { size: 그림 폭이 카드 폭의 몇 배, focus: 그림에서 카드의 at 자리에 올 지점('head' 면 전신 그림의 머리, 'top' 이면 그림이 시작하는 줄), fade: 아래쪽이 지워지는 구간 }
//   stats: [{ label, value, text, low(낮을수록 좋음) }] 다섯
// }
const path = require('path');
const { tierText } = require('./롤그림');
const { tierKo } = require('./발로그림');
const { shortNum } = require('./메이플집계');

const pct = r => `${Math.round(100 * r)}%`;
const num = n => Math.round(n).toLocaleString('en-US');
const f1 = n => n.toFixed(1), f2 = n => n.toFixed(2);
const stat = (label, value, show, low = false) => ({ label, value, low, text: value === null ? '-' : value === Infinity ? 'Perfect' : show(value) });
const winRate = (wins, losses) => (wins + losses ? wins / (wins + losses) : null);
const LEVELS = path.join(__dirname, '..', '..', 'assets', '티어');
const ROLES = { tank: '돌격', damage: '공격', support: '지원', open: '자유' };

const GAMES = {
  lol: {
    source: '데이터: Riot API · Riot Games가 보증하지 않음', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, rank = v.solo ?? v.flex, top = s.champs[0]?.champ;
      return {
        name: v.name, tier: rank ? tierText(rank) : '언랭크', emblem: v.solo ? icons.solo : v.flex ? icons.flex : icons.unranked,
        hero: { key: top, file: icons.arts?.[top], opt: { size: 2, focus: [0.5, 0.36], at: [0.5, 0.34] }, big: { size: 1.88 } },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('평점', s.rating ?? Infinity, f2), stat('킬관여', s.kp, pct), stat('분당 CS', s.cspm, f1), stat('평균 데스', s.avgD, f1, true)],
      };
    },
  },
  valorant: {
    source: '데이터: HenrikDev API · Riot Games가 보증하지 않음', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, prof = v.profile, top = s.agents[0]?.id;
      return {
        name: String(prof.name || '발로란트').split('#')[0], tier: tierKo(prof.tier), emblem: icons.tier,
        hero: { key: top, file: icons.agents?.[top], opt: { size: 1.5, focus: [0.5, 0.45], at: [0.5, 0.36], fade: [0.5, 0.78] }, big: { size: 2.6, focus: 'head', at: [0.5, 0.27] } },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('K/D', s.kd ?? Infinity, f2), stat('ACS', s.acs || null, num), stat('ADR', s.adr || null, num), stat('헤드샷', s.hs, pct)],
      };
    },
  },
  er: {
    source: '데이터: 이터널 리턴 공식 API · 그림: dak.gg · Nimble Neuron이 보증하지 않음', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, art = { size: 1.62, focus: 'top', at: [0.5, 0], fade: [0.6, 0.88] };
      return {
        name: v.player.name, tier: v.tier.text.split(' · ')[0], emblem: icons.tier,
        hero: { key: v.heroArt ?? v.hero, file: icons.arts?.[v.hero], opt: art, big: art },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('KDA', s.kda, f2), stat('평균 TK', s.avgTk, f1), stat('TOP 3', s.top3, pct), stat('평균 딜량', s.avgDmg, num)],
      };
    },
  },
  ow: {
    source: '데이터: 넥슨 오버워치 홈페이지, OverFast · 넥슨·Blizzard가 보증하지 않음', basis: '전체 기록 · 처치·피해·치유는 10분당', games: v => v.mode?.all.games ?? 0,
    side(v) {
      const t = v.mode.all, icons = v.icons, art = { size: 1.28, focus: [0.5, 0], at: [0.5, 0.012], fade: [0.5, 0.7] }, top = v.mode.heroes[0]?.hero;
      const best = Object.keys(ROLES).filter(role => v.ranks[role]).map(role => ({ role: ROLES[role], ...v.ranks[role] })).sort((a, b) => rankOrder(b) - rankOrder(a))[0];
      const per10 = key => (t.sec ? t[key] * 600 / t.sec : null);
      return {
        name: v.player.name, tier: best ? `${best.role} ${best.text}` : '배치 전', emblem: best ? path.join(LEVELS, `ow_${best.tier}.png`) : icons.avatar, circle: !best,
        hero: { key: top, file: icons.heroes[top], opt: art, big: art },
        stats: [stat('승률', t.games ? t.wins / t.games : null, pct), stat('KDA', (t.elims + t.assists) / Math.max(1, t.deaths), f2), stat('처치', per10('elims'), f1), stat('피해', per10('dmg'), num), stat('치유', per10('heal'), num)],
      };
    },
  },
  maple: { // 경기가 없는 게임이라 판 수를 세지 않고, 두 캐릭터가 지금까지 키운 것을 견준다
    source: 'Data based on NEXON Open API', basis: '지금 캐릭터', games: () => Infinity,
    side(v) {
      const s = v.stat, me = v.player;
      return {
        name: me.name, tier: me.job, emblem: null,
        hero: { key: v.art, file: v.icons.body, opt: { size: 4.55, focus: v.look, at: [0.5, 0.765] }, big: { size: 5 / 3, focus: [0.51, 0.92], at: [0.5, 0.765] } },
        stats: [stat('레벨', me.level, String), stat('전투력', s.전투력 ?? null, shortNum), stat('유니온', v.union?.level || null, num), stat('스타포스', s.스타포스 ?? null, num), stat('무릉도장', v.dojang?.floor || null, n => `${n}층`)],
      };
    },
  },
};
const OW_TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'grandmaster', 'champion'];
const rankOrder = r => OW_TIERS.indexOf(r.tier) * 10 - (r.div ?? 0);

// 두 사람의 view → 비교 그림의 view(games 는 두 사람의 판 수). 기록이 없는 사람이 있으면 { empty: 그 사람 번호(0 | 1) }.
function buildCompare(game, left, right) {
  const g = GAMES[game], views = [left, right], games = views.map(v => (v ? g.games(v) : 0));
  const empty = games.findIndex(n => !n);
  if (empty >= 0) return { empty };
  const basis = g.basis ?? `최근 ${games[0] === games[1] ? games[0] : games.join('판 · ')}판`;
  return { game, games, footer: `${basis} · ${g.source}`, sides: views.map(g.side) };
}

// 전적 카드에는 없는 큰 캐릭터 그림을 받아 채운다. art(캐릭터) → 파일 | null
async function addArt(view, art) {
  await Promise.all(view.sides.map(async ({ hero }) => {
    const file = art && hero.key !== undefined && hero.key !== null ? await Promise.resolve(art(hero.key)).catch(() => null) : null;
    if (file) Object.assign(hero, { file, opt: hero.big });
  }));
  return view;
}

module.exports = { buildCompare, addArt };
