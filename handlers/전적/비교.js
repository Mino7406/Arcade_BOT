// 비교.js — 게임마다 다른 전적 자료(각 그림의 view)를 비교 그림이 읽는 한 가지 모양으로 바꾼다.
// 한 사람: {
//   name, corner(이름 옆 작은 글자), tier, detail, emblem, circle(엠블럼 대신 동그란 얼굴),
//   hero: { key, file, opt }          머리 판에 크게 까는, 가장 많이 한 캐릭터. file 은 큰 그림을 받기 전까지 쓸 작은 그림
//   record: { title, total, main, big, small, note, results }   꾸밈.js 의 승률 고리 칸과 같은 뜻
//   stats: [{ label, value, text, low(낮을수록 좋음) }] 다섯
//   chars: [{ key, file, opt, name, sub, rate }]  많이 한 캐릭터 셋까지
// }
const path = require('path');
const { tierText } = require('./롤그림');
const { tierKo } = require('./발로그림');

const pct = r => `${Math.round(100 * r)}%`;
const num = n => Math.round(n).toLocaleString('en-US');
const f1 = n => n.toFixed(1), f2 = n => n.toFixed(2);
const stat = (label, value, show, low = false) => ({ label, value, low, text: value === null ? '-' : value === Infinity ? 'Perfect' : show(value) });
const winRate = (wins, losses) => (wins + losses ? wins / (wins + losses) : null);
const perfect = (r, show) => (r === null ? 'Perfect' : show(r));
const kda = (k, d, a) => `${f1(k)} / ${f1(d)} / ${f1(a)}`;
const LEVELS = path.join(__dirname, '..', '..', 'assets', '티어');
const ROLES = { tank: '돌격', damage: '공격', support: '지원', open: '자유' };

const GAMES = {
  lol: {
    footer: 'Riot Games가 보증하지 않음 · 데이터: Riot API', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, rank = v.solo ?? v.flex, queue = v.solo ? '솔로랭크' : '자유랭크', top = s.champs[0]?.champ;
      return {
        name: v.name, corner: `#${v.tag}`, tier: rank ? `${tierText(rank)} · ${rank.lp ?? 0} LP` : '언랭크', detail: rank ? `${queue} ${rank.wins}승 ${rank.losses}패` : v.level ? `레벨 ${v.level}` : '',
        emblem: v.solo ? icons.solo : v.flex ? icons.flex : icons.unranked,
        hero: { key: top, file: icons.arts?.[top], opt: { size: 360, focus: [0.5, 0.36] }, big: { size: 470, focus: [0.5, 0.46] } },
        record: { title: `최근 ${s.games}판`, total: s, big: `평점 ${perfect(s.rating, f2)}`, small: kda(s.avgK, s.avgD, s.avgA), results: (v.form ?? []).map(win => (win ? 'win' : 'loss')) },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('평점', s.rating ?? Infinity, f2), stat('킬관여', s.kp, pct), stat('분당 CS', s.cspm, f1), stat('평균 데스', s.avgD, f1, true)],
        chars: s.champs.map(c => ({ key: c.champ, file: icons.arts?.[c.champ], face: icons.champs?.[c.champ], opt: { size: 150, focus: [0.5, 0.36] }, name: v.names[c.champ] ?? c.champ, sub: `${c.games}판 · 평점 ${perfect(c.rating, f2)}`, rate: c.wins / c.games })),
      };
    },
  },
  valorant: {
    footer: 'Riot Games가 보증하지 않음 · 데이터: HenrikDev API', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, prof = v.profile, [name, tag] = String(prof.name || '발로란트').split('#'), top = s.agents[0]?.id;
      return {
        name, corner: tag ? `#${tag}` : '', tier: `${tierKo(prof.tier)}${prof.rr !== null && prof.rr !== undefined ? ` · ${prof.rr} RR` : ''}`, detail: prof.peak ? `최고 ${tierKo(prof.peak)}` : '경쟁전',
        emblem: icons.tier, hero: { key: top, file: icons.agents?.[top], opt: { size: 200, focus: [0.5, 0.45] }, big: { size: 640, focus: 'head' } },
        record: { title: `최근 ${s.games}판`, total: s, big: `K/D ${perfect(s.kd, f2)}`, small: kda(s.avgK, s.avgD, s.avgA), results: v.form ?? [] },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('K/D', s.kd ?? Infinity, f2), stat('ACS', s.acs || null, num), stat('ADR', s.adr || null, num), stat('헤드샷', s.hs, pct)],
        chars: s.agents.map(a => ({ key: a.id, file: icons.agents?.[a.id], opt: { size: 126, focus: [0.5, 0.45] }, name: v.names.agents?.[a.id] ?? a.name, sub: `${a.games}판 · K/D ${perfect(a.kd, f2)}`, rate: a.wins / a.games })),
      };
    },
  },
  er: {
    footer: 'Nimble Neuron이 보증하지 않음 · 데이터: 이터널 리턴 공식 API · 그림: dak.gg', games: v => v.summary.games,
    side(v) {
      const s = v.summary, icons = v.icons, face = [0.5, 0.36];
      return {
        name: v.player.name, corner: v.player.level ? `Lv.${v.player.level}` : '', tier: v.tier.text, detail: [v.season, v.rank?.rank ? `전체 ${num(v.rank.rank)}위` : ''].filter(Boolean).join(' · '),
        emblem: icons.tier, hero: { key: v.heroArt ?? v.hero, file: icons.arts?.[v.hero], opt: { size: 270, focus: face }, big: { size: 270, focus: face } },
        record: { title: `최근 ${s.games}판`, total: s, big: `KDA ${f2(s.kda)}`, small: `평균 TK ${f1(s.avgTk)}`, results: (v.form ?? []).map(win => (win ? 'win' : 'loss')) },
        stats: [stat('승률', winRate(s.wins, s.losses), pct), stat('KDA', s.kda, f2), stat('평균 TK', s.avgTk, f1), stat('TOP 3', s.top3, pct), stat('평균 딜량', s.avgDmg, num)],
        chars: v.chars.map(c => ({ key: c.char, file: icons.arts?.[c.char], face: icons.chars?.[c.char], opt: { size: 165, focus: face }, name: v.names?.[c.char] ?? `실험체 ${c.char}`, sub: `${c.games}판 · KDA ${f2(c.kda)}`, rate: c.winRate })),
      };
    },
  },
  ow: {
    footer: '넥슨·Blizzard가 보증하지 않음 · 데이터: 넥슨 오버워치 홈페이지, OverFast', games: v => v.mode?.all.games ?? 0,
    side(v) {
      const t = v.mode.all, icons = v.icons, heroes = v.mode.heroes, face = [0.5, 0.42], top = heroes[0]?.hero;
      const ranks = Object.keys(ROLES).filter(role => v.ranks[role]).map(role => ({ role: ROLES[role], ...v.ranks[role] })).sort((a, b) => rankOrder(b) - rankOrder(a)), best = ranks[0];
      const per10 = key => (t.sec ? t[key] * 600 / t.sec : null), rate = x => (x.games ? x.wins / x.games : null), ratio = x => (x.elims + x.assists) / Math.max(1, x.deaths);
      return {
        name: v.player.name, corner: `#${v.player.tag}`, tier: best ? `${best.role} ${best.text}` : '배치 전', detail: ranks[1] ? `${ranks[1].role} ${ranks[1].text}` : best ? '다른 역할은 배치 전' : '경쟁전',
        emblem: best ? path.join(LEVELS, `ow_${best.tier}.png`) : icons.avatar, circle: !best,
        hero: { key: top, file: icons.heroes[top], opt: { size: 270, focus: face }, big: { size: 270, focus: face } },
        record: { title: '전체 기록', total: { games: t.games, wins: t.wins, losses: Math.max(0, t.games - t.wins - t.draws) }, main: `${num(t.wins)}승 ${num(Math.max(0, t.games - t.wins - t.draws))}패`, big: `KDA ${f2(ratio(t))}`, small: `${num(t.games)}판`, note: `플레이 ${num(t.sec / 3600)}시간` },
        stats: [stat('승률', rate(t), pct), stat('KDA', ratio(t), f2), stat('10분당 처치', per10('elims'), f1), stat('10분당 피해', per10('dmg'), num), stat('10분당 치유', per10('heal'), num)],
        chars: heroes.slice(0, 3).map(h => ({ key: h.hero, file: icons.heroes[h.hero], opt: { size: 140, focus: face }, name: v.names[h.hero] ?? h.hero, sub: `${num(h.games)}판 · KDA ${f2(ratio(h))}`, rate: rate(h) })),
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
  return { game, footer: g.footer, sides: views.map(g.side) };
}

// 전적 카드에는 없던 그림을 받아 채운다: 머리 판의 큰 그림, 캐릭터 칸에 빠진 그림. art(캐릭터, 큰 그림인지) → 파일 | null
async function addArt(view, art) {
  const get = (key, big) => (art && key !== undefined && key !== null ? Promise.resolve(art(key, big)).catch(() => null) : null);
  await Promise.all(view.sides.flatMap(s => [
    (async () => { const file = await get(s.hero.key, true); if (file) Object.assign(s.hero, { file, opt: s.hero.big }); })(),
    ...s.chars.filter(c => !c.file).map(async c => { c.file = await get(c.key, false); }),
  ]));
  return view;
}

module.exports = { buildCompare, addArt };
