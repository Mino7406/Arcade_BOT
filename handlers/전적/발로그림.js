// 발로그림.js — 발로란트 전적(유저 정보 · 최근 20판 통계 · 최근 5경기)을 PNG 한 장으로 그린다. 경기 줄 바탕은 그 판의 맵 사진.
// 공통 모양은 꾸밈.js 에 있다. 폰트·그림판을 못 쓰면 render 는 null.
const { cardRenderer, RX } = require('./꾸밈');
const { timeAgo } = require('./표시');
const { summarizeValorant } = require('./발로집계');

const TIER_KO = { iron: '아이언', bronze: '브론즈', silver: '실버', gold: '골드', platinum: '플래티넘', diamond: '다이아몬드', ascendant: '초월자', immortal: '불멸', radiant: '레디언트', unrated: '언랭크', unranked: '언랭크' };

// "Gold 2" → "골드 2", "" → "언랭크"
function tierKo(name) {
  if (!name) return '언랭크';
  const [word, ...rest] = name.trim().split(/\s+/);
  return [TIER_KO[word.toLowerCase()] ?? word, ...rest].join(' ');
}

// "e10a2" → "에피소드 10 · 액트 2" (읽을 수 없으면 그대로)
function seasonLabel(code) {
  const m = /^e(\d+)a(\d+)$/i.exec(String(code));
  return m ? `에피소드 ${m[1]} · 액트 ${m[2]}` : String(code);
}

const kdText = kd => (kd === null ? 'Perfect' : kd.toFixed(2));

const RESULT_KO = { win: '승리', loss: '패배', draw: '무승부' };
const FOOTER = 'Riot Games가 보증하지 않음 · 데이터: HenrikDev API';

function draw(k, v) {
  const { T, muted, stack, icon } = k;
  const prof = v.profile, sum = v.summary, icons = v.icons ?? {}, names = v.names ?? {}, now = v.now ?? Date.now();
  const nameOf = a => names.agents?.[a.id] ?? a.name;
  if (!sum.games) k.page(900);
  k.header({
    card: v.icons.card, cardWidth: 424,
    name: prof.name || '발로란트', line: `${tierKo(prof.tier)}${prof.rr !== null ? ` · ${prof.rr} RR` : ''}`, detail: prof.peak ? `최고 ${tierKo(prof.peak)}` : '경쟁전',
    emblem: icons.tier, art: icons.hero, artOpt: { size: 500, focus: 'head' },
  });
  if (!sum.games) return k.footer(FOOTER, k.empty(`${v.tab && v.tab !== '전체' ? `${v.tab} ` : ''}최근 경기 기록이 없어요`));
  k.record({
    title: `${v.tab ?? '경쟁전'} 최근 ${sum.games}판`, total: sum, big: `K/D ${kdText(sum.kd)}`,
    small: `${sum.avgK.toFixed(1)} / ${sum.avgD.toFixed(1)} / ${sum.avgA.toFixed(1)}`, results: v.form ?? [],
  });
  k.most(sum.agents.map(a => ({ file: icons.agents?.[a.id], name: nameOf(a), games: a.games, sub: `K/D ${kdText(a.kd)}`, rate: a.wins / a.games })));
  k.facts([['ACS', sum.acs ? Math.round(sum.acs) : '-'], ['ADR', sum.adr ? Math.round(sum.adr) : '-'], ['헤드샷', `${Math.round(100 * sum.hs)}%`]]);

  k.list(v.matches, 5, (m, y, h) => {
    const cy = y + h / 2, rounds = m.rounds[0] + m.rounds[1] || 1, shots = m.head + m.body + m.leg;
    const [tint, color] = k.resultColor(m.result), face = icons.agents?.[m.agent.id], box = [RX, y, 774, h];
    k.row(y, h, { tint, edge: tint });
    k.art(icons.maps?.[m.map.id], box, RX + 240, 534, { focus: [0.5, 0.5], fade: [0.6, 0], alpha: 0.36 });
    k.art(face, box, RX + 6, 126, { size: 126, focus: [0.5, 0.45], fade: [0, 0.4] });
    if (!face) k.face(null, RX + 62, cy, 72);
    // 승패(+스코어) / 모드 / 맵 · 시간. 개인전(데스매치)은 승패가 없어 모드 이름을 크게 쓴다.
    const label = RESULT_KO[m.result];
    T(label ?? m.modeLabel, RX + 132, cy - 29, { size: 28, bold: true, color, maxWidth: 190 });
    if (label) T(`${m.rounds[0]} : ${m.rounds[1]}`, RX + 144 + k.width(label, 28, true), cy - 29, { size: 26, bold: true, maxWidth: 100 });
    T(label ? m.modeLabel : '개인전', RX + 132, cy + 3, { maxWidth: 190 });
    muted(`${names.maps?.[m.map.id] ?? m.map.name} · ${timeAgo(m.ts, now)}`, RX + 132, cy + 32, { maxWidth: 190 });
    stack(RX + 393, cy, `${m.k} / ${m.d} / ${m.a}`, `K/D ${kdText(m.d > 0 ? m.k / m.d : null)}`, { size: 30, maxWidth: 140 });
    [['ACS', m.hasRounds ? Math.round(m.score / rounds) : '-'], ['ADR', m.hasRounds ? Math.round(m.dmg / rounds) : '-'], ['헤드샷', `${shots ? Math.round(100 * m.head / shots) : 0}%`]]
      .forEach(([name, value], i) => stack(RX + 505 + i * 77, cy, value, name, { maxWidth: 74 }));
    if (m.tier > 0) icon(icons.tiers?.[m.tier], RX + 736, cy, 58); // 일반·데스매치 등은 티어가 없다(0)
  });
  return k.footer(FOOTER);
}

// 미리 데우기용 샘플(아이콘 없이 그린다)
function sampleView() {
  const matches = [0, 1, 2, 3, 4].map(i => ({
    id: `W${i}`, ts: Date.now() - (i + 1) * 3600000, mode: 'Competitive', modeKey: 'comp', modeLabel: '경쟁전', hasRounds: true, map: { id: 'm', name: 'Bind' }, agent: { id: 'a', name: 'Jett' },
    tier: 0, k: 15, d: 12, a: 4, score: 4000, head: 10, body: 30, leg: 5, dmg: 2600, rounds: [13, 9], result: i % 2 ? 'loss' : 'win',
  }));
  return { profile: { name: '미리 데우기#KR1', tier: 'Gold 2', rr: 40, peak: 'Gold 3', seasons: [] }, summary: summarizeValorant(matches), matches, form: matches.map(m => m.result), icons: {}, names: {}, tab: '전체' };
}

const createValorantRenderer = cardRenderer({ name: '발로란트', theme: 'valorant', draw, sample: sampleView });
const defaultRenderer = createValorantRenderer();
const renderValorant = view => defaultRenderer.render(view);
const warmValorantRender = () => defaultRenderer.warm();

module.exports = { renderValorant, createValorantRenderer, seasonLabel, tierKo, warmValorantRender };
