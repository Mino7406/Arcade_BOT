// 비교.js — 게임마다 다른 전적 자료(각 그림의 view)를 비교 그림이 읽는 한 가지 모양으로 바꾼다.
// 한 사람: { name, tier, detail, emblem, circle, art, artOpt, stats: [{ label, value, text, low }] 다섯, chars: [{ file, crop, name, text }] }
const path = require('path');
const { tierText } = require('./롤그림');
const { tierKo } = require('./발로그림');

const pct = r => `${Math.round(100 * r)}%`;
const num = n => Math.round(n).toLocaleString('en-US');
const stat = (label, value, show, low = false) => ({ label, value, low, text: value === null ? '-' : value === Infinity ? 'Perfect' : show(value) });
const f1 = n => n.toFixed(1), f2 = n => n.toFixed(2);
const winRate = (wins, losses) => (wins + losses ? wins / (wins + losses) : null);
const charText = (games, rate) => `${games}판 · ${pct(rate)}`;
const LEVELS = path.join(__dirname, '..', '..', 'assets', '티어');

const GAMES = {
  lol: {
    title: '최근 20판', footer: 'Riot Games가 보증하지 않음 · 데이터: Riot API', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, rank = v.solo ?? v.flex, top = s.champs[0]?.champ;
      return {
        name: v.name, tier: rank ? `${v.solo ? '솔랭' : '자랭'} ${tierText(rank)} ${rank.lp ?? 0} LP` : '언랭크', detail: `최근 ${s.games}판 ${s.wins}승 ${s.losses}패`,
        emblem: v.solo ? icons.solo : v.flex ? icons.flex : icons.unranked, art: icons.arts?.[top], artOpt: { focus: [0.5, 0.36] },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('평점', s.rating ?? Infinity, f2), stat('평균 킬', s.avgK, f1), stat('평균 데스', s.avgD, f1, true), stat('평균 어시', s.avgA, f1)],
        chars: s.champs.map(c => ({ file: icons.champs?.[c.champ], name: v.names[c.champ] ?? c.champ, text: charText(c.games, c.wins / c.games) })),
      };
    },
  },
  valorant: {
    title: '최근 20판', footer: 'Riot Games가 보증하지 않음 · 데이터: HenrikDev API', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, prof = v.profile;
      return {
        name: String(prof.name || '발로란트').split('#')[0], tier: `${tierKo(prof.tier)}${prof.rr !== null && prof.rr !== undefined ? ` · ${prof.rr} RR` : ''}`, detail: `최근 ${s.games}판 ${s.wins}승 ${s.losses}패`,
        emblem: icons.tier, art: icons.agents?.[s.agents[0]?.id], artOpt: { focus: [0.5, 0.45] },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('K/D', s.kd ?? Infinity, f2), stat('ACS', s.acs || null, num), stat('ADR', s.adr || null, num), stat('헤드샷', s.hs, pct)],
        chars: s.agents.map(a => ({ file: icons.agents?.[a.id], name: v.names.agents?.[a.id] ?? a.name, text: charText(a.games, a.wins / a.games) })),
      };
    },
  },
  er: {
    title: '최근 20판', footer: 'Nimble Neuron이 보증하지 않음 · 데이터: 이터널 리턴 공식 API · 그림: dak.gg', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, crop = { size: 104 * 74 / 54, focus: [0.5, 0.36] };
      return {
        name: v.player.name, tier: v.tier.text, detail: `최근 ${s.games}판 ${s.wins}승 ${s.losses}패`, emblem: icons.tier, art: icons.arts?.[v.hero], artOpt: { focus: [0.5, 0.36] },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('KDA', s.kda, f2), stat('평균 TK', s.avgTk, f1), stat('TOP 3', s.top3, pct), stat('평균 딜량', s.avgDmg, num)],
        chars: v.chars.map(c => ({ ...(icons.arts?.[c.char] ? { file: icons.arts[c.char], crop } : { file: icons.chars?.[c.char] }), name: v.names?.[c.char] ?? `실험체 ${c.char}`, text: charText(c.games, c.winRate) })),
      };
    },
  },
  ow: {
    title: '전체 기록', footer: '넥슨·Blizzard가 보증하지 않음 · 데이터: 넥슨 오버워치 홈페이지, OverFast', games: v => v.mode?.all.games ?? 0,
    side(v) {
      const t = v.mode.all, icons = v.icons, best = ['tank', 'damage', 'support', 'open'].map(r => v.ranks[r]).filter(Boolean).sort((a, b) => rankOrder(b) - rankOrder(a))[0];
      const per10 = key => (t.sec ? t[key] * 600 / t.sec : null), heroes = v.mode.heroes;
      return {
        name: v.player.name, tier: best ? `최고 ${best.text}` : '배치 전', detail: `${num(t.games)}판 ${num(t.wins)}승`, emblem: best ? path.join(LEVELS, `ow_${best.tier}.png`) : icons.avatar, circle: !best,
        art: icons.heroes[heroes[0]?.hero], artOpt: { focus: [0.5, 0.42] },
        stats: [stat('승률', t.games ? t.wins / t.games : null, pct), stat('KDA', (t.elims + t.assists) / Math.max(1, t.deaths), f2), stat('10분당 처치', per10('elims'), f1), stat('10분당 피해', per10('dmg'), num), stat('10분당 치유', per10('heal'), num)],
        chars: heroes.map(h => ({ file: icons.heroes[h.hero], crop: { size: 90, focus: [0.5, 0.42] }, name: v.names[h.hero] ?? h.hero, text: charText(h.games, h.games ? h.wins / h.games : 0) })),
      };
    },
  },
};
const OW_TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'grandmaster', 'champion'];
const rankOrder = r => OW_TIERS.indexOf(r.tier) * 10 - (r.div ?? 0);

// 두 사람의 view → 비교 그림의 view. 기록이 없는 사람이 있으면 { empty: 그 사람 번호(0 | 1) }.
function buildCompare(game, left, right) {
  const g = GAMES[game], views = [left, right];
  const empty = views.findIndex(v => !v || !g.games(v));
  if (empty >= 0) return { empty };
  return { game, title: g.title, footer: g.footer, sides: views.map(g.side) };
}

module.exports = { buildCompare };
