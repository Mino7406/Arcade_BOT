// 전적 대결 테스트: node tests/전적/비교테스트.js  (확인용 그림 저장: --save → tests/전적/out/compare-*.png)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const load = name => require(path.join(root, 'handlers', '전적', name));
const { compareRows } = load('비교집계.js');
const { buildCompare, addArt } = load('비교.js');
const { renderCompare } = load('비교그림.js');
const { summarize } = load('집계.js');
const { summarizeValorant } = load('발로집계.js');
const { summarizeEr, characterRows } = load('이리집계.js');
const { encodePng } = load('아이콘.js');
const { decodePng } = require(path.join(root, 'handlers', '공통', 'png.js'));
const { checker, has } = require('./그림검사.js');

// ── 집계 ──
const st = (value, text, low = false) => ({ label: 'x', value, text, low });
const rows = compareRows({ stats: [st(0.6, '60%'), st(5, '5.0', true), st(Infinity, 'Perfect'), st(null, '-'), st(0.521, '52%')] }, { stats: [st(0.4, '40%'), st(3, '3.0', true), st(4, '4.00'), st(10, '10'), st(0.523, '52%')] });
assert.deepStrictEqual(rows.rows.map(r => r.best), [0, 1, 0, null, null], '낮을수록 좋은 항목·Perfect·기록 없음·보이는 숫자가 같음');
assert.deepStrictEqual(rows.score, [2, 1]);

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
has(draw('lol', 'lol', lol('Mino', 3, ['Ahri', 'Yone', 'MissFortune']), lol('상대편', 5, ['Yone'], { solo: null })), 'Mino', '상대편', '골드 2', '언랭크', '승률', '평점', '분당 CS', '2\n1\n:', '최근 20판');
has(draw('lol-perfect', 'lol', lol('무적', 0, ['Ahri']), lol('가나다라마바사아자차카타파하가나', 5, ['Yone'])), 'Perfect');
has(draw('valorant', 'valorant', val('Mino', 18), val('Jett', 12)), '초월자 2', 'ACS', '헤드샷');
has(draw('er', 'er', er('민호', 9), er('상대', 12)), '평균 TK', '플래티넘 2', '0\n2\n:');
has(draw('ow', 'ow', ow('Mino', 1001), ow('Other', 900)), '지원 다이아몬드 4', '전체 기록', '처치·피해·치유는 10분당');

// 캐릭터 그림: 바탕이 비어 있는 전신 그림(머리는 위쪽 가운데)을 받아 두 카드에 놓는다. 못 받은 쪽은 이름 첫 글자로 대신한다
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-')), file = path.join(dir, 'hero.png'), n = 120, body = Buffer.alloc(n * n * 4);
  for (let y = 10; y < n; y++) for (let x = 40; x < 80; x++) body.set([230, 60, 200, 255], (y * n + x) * 4);
  fs.writeFileSync(file, encodePng(body, n, n));
  const pink = (img, x, y) => { const o = (Math.round(y * 0.8) * img.w + Math.round(x * 0.8)) * 4, [r, g, b] = img.data.subarray(o, o + 3); return r > 150 && g < 110 && b > 130; };
  const pairs = { lol: [lol('A', 3, ['Ahri']), lol('B', 5, ['Yone'])], valorant: [val('A', 18), val('B', 12)], er: [er('A', 9), er('B', 12)], ow: [ow('A', 1001), ow('B', 900)] };
  for (const [game, two] of Object.entries(pairs)) {
    const asked = [], view = await addArt(buildCompare(game, ...two), async key => { asked.push(key); return file; });
    assert.ok(asked.length === 2 && asked.every(k => k !== undefined && k !== null), `${game}: 두 사람의 캐릭터 그림을 찾는다`);
    const img = decodePng(renderCompare(view));
    assert.ok(pink(img, 205, 210) && pink(img, 1120 - 205, 210), `${game}: 두 카드 가운데에 캐릭터가 보여야 한다`);
  }
  const half = await addArt(buildCompare('ow', ...pairs.ow), async () => { throw new Error('못 받음'); });
  assert.ok(renderCompare(half), '그림을 못 받아도 카드는 나온다');
  fs.rmSync(dir, { recursive: true });

  // 기록이 없는 사람
  assert.deepStrictEqual(buildCompare('lol', lol('A', 3, ['Ahri']), lol('B', 3, ['Ahri'], { summary: summarize([]) })), { empty: 1 });
  assert.deepStrictEqual(buildCompare('ow', { ...ow('A', 1), mode: null }, ow('B', 1)), { empty: 0 });
  console.log('전적 대결 테스트 통과');
})().catch(err => { console.error(err); process.exit(1); });
