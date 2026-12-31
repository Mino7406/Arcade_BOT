// 전적 비교 테스트: node tests/전적/비교테스트.js  (확인용 그림 저장: --save → tests/전적/out/compare-*.png)
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const load = name => require(path.join(root, 'handlers', '전적', name));
const { compareRows } = load('비교집계.js');
const { buildCompare } = load('비교.js');
const { renderCompare } = load('비교그림.js');
const { summarize } = load('집계.js');
const { summarizeValorant } = load('발로집계.js');
const { summarizeEr, characterRows } = load('이리집계.js');
const { checker, has } = require('./그림검사.js');

// ── 집계 ──
const st = (value, text, low = false) => ({ label: 'x', value, text, low });
const rows = compareRows({ stats: [st(0.6, '60%'), st(5, '5.0', true), st(Infinity, 'Perfect'), st(null, '-'), st(0.521, '52%')] }, { stats: [st(0.4, '40%'), st(3, '3.0', true), st(4, '4.00'), st(10, '10'), st(0.523, '52%')] });
assert.deepStrictEqual(rows.rows.map(r => r.best), [0, 1, 0, null, null], '낮을수록 좋은 항목·Perfect·기록 없음·보이는 숫자가 같음');
assert.deepStrictEqual(rows.score, [2, 1]);
assert.deepStrictEqual(rows.rows.map(r => +r.pull.toFixed(2)), [0.6, 0.38, 1, 0.5, 0.5], '막대에서 왼쪽 몫(낮을수록 좋은 항목은 뒤집음)');

// ── 게임마다 그림 ──
const lol = (name, d, champs, over = {}) => {
  const matches = Array.from({ length: 20 }, (_, i) => ({ ts: 0, dur: 1500, queue: 420, win: i % 3 !== d % 3, champ: champs[i % champs.length], k: 4 + (i + d) % 6, d, a: 5 + i % 7, cs: 200, pos: 'MIDDLE', teamKills: 30 }));
  return { name, tag: 'KR1', solo: { tier: 'GOLD', rank: 'II', lp: 50, wins: 1, losses: 1 }, flex: null, summary: summarize(matches), names: { Ahri: '아리', Yone: '요네', MissFortune: '미스 포츈' }, icons: {}, ...over };
};
const val = (name, k) => {
  const matches = Array.from({ length: 20 }, (_, i) => ({ hasRounds: true, agent: { id: `a${i % 4}`, name: ['제트', '레이나', '브림스톤', '킬조이'][i % 4] }, k: k + i % 5, d: 14, a: 4, score: 200 * k + i, head: k, body: 60, leg: 5, dmg: 2400, rounds: [13, 9], result: i % 2 ? 'win' : 'loss' }));
  return { profile: { name: `${name}#KR1`, tier: 'Ascendant 2', rr: 40 }, summary: summarizeValorant(matches), icons: {}, names: {} };
};
const er = (name, tk) => {
  const games = Array.from({ length: 20 }, (_, i) => ({ mode: 3, char: i % 5, rank: 1 + i % 8, win: i % 8 === 0, tk: tk + i % 3, k: 3, a: 5, d: 2, dmg: 15000 + tk * 100, sec: 1200 }));
  return { player: { name }, tier: { text: '플래티넘 2 · 312 RP', emblem: null }, hero: 0, summary: summarizeEr(games), chars: characterRows(games).slice(0, 3), names: { 0: '재키', 1: '아야', 2: '현우' }, icons: {} };
};
const ow = (name, wins) => {
  const all = { games: 1949, wins, draws: 3, sec: 990000, elims: 32000, deaths: 9100, assists: 12000, dmg: 9e6, heal: 4e6 };
  return { player: { name, tag: '1234' }, ranks: { damage: { tier: 'gold', div: 1, text: '골드 1' }, support: { tier: 'diamond', div: 4, text: '다이아몬드 4' } }, mode: { all, heroes: ['아나', '솔저: 76', '레킹볼'].map(hero => ({ hero, ...all, games: 300, wins: 160 })) }, names: {}, icons: { heroes: {} } };
};
const check = checker(renderCompare, 'compare');
const draw = (name, game, a, b, opt) => check(name, buildCompare(game, a, b), opt);
has(draw('lol', 'lol', lol('Mino', 3, ['Ahri', 'Yone', 'MissFortune']), lol('상대편', 5, ['Yone'], { solo: null })), 'Mino', '상대편', '골드 2 · 50 LP', '솔로랭크 1승 1패', '언랭크', '승률', '평점', '아리', '최근 20판');
has(draw('lol-perfect', 'lol', lol('무적', 0, ['Ahri']), lol('가나다라마바사아자차카타파하가나', 5, ['Yone'])), 'Perfect');
has(draw('valorant', 'valorant', val('Mino', 18), val('Jett', 12)), '초월자 2 · 40 RR', 'ACS', '헤드샷', '제트');
has(draw('er', 'er', er('민호', 9), er('상대', 12)), '재키', '평균 TK', '플래티넘 2 · 312 RP');
has(draw('ow', 'ow', ow('Mino', 1001), ow('Other', 900)), '지원 다이아몬드 4', '공격 골드 1', '10분당 피해', '아나');

// 기록이 없는 사람
assert.deepStrictEqual(buildCompare('lol', lol('A', 3, ['Ahri']), lol('B', 3, ['Ahri'], { summary: summarize([]) })), { empty: 1 });
assert.deepStrictEqual(buildCompare('ow', { ...ow('A', 1), mode: null }, ow('B', 1)), { empty: 0 });
console.log('전적 비교 테스트 통과');
