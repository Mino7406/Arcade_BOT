// 이터널 리턴 전적 집계 테스트: node tests/전적/이리집계테스트.js
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { tierOf, summarizeEr, seasonOf, characterRows, modeRows, rpSeries, duoRows, playtime, modeName } = require(path.join(root, 'handlers', '전적', '이리집계.js'));

const G = (over = {}) => ({ id: 1, mode: 3, char: 1, rank: 4, win: false, tk: 5, k: 2, a: 2, d: 2, dmg: 10000, rpGain: 0, rpAfter: 0, at: 0, sec: 1200, items: [], seasonId: 43, level: 10, team: 1, ...over });
const KST = s => Date.parse(`${s}+09:00`);

// ── 티어 경계 ──
const t = (rp, rank = 5000) => tierOf(rp, rank).text;
assert.strictEqual(t(1), '아이언 4 · 1 RP');
assert.strictEqual(t(599), '아이언 1 · 149 RP');
assert.strictEqual(t(600), '브론즈 4 · 0 RP');
assert.strictEqual(t(1400), '실버 4 · 0 RP');
assert.strictEqual(t(2400), '골드 4 · 0 RP');
assert.strictEqual(t(3599), '골드 1 · 299 RP');
assert.strictEqual(t(3600), '플래티넘 4 · 0 RP');
assert.strictEqual(t(5000), '다이아몬드 4 · 0 RP');
assert.strictEqual(t(6399), '다이아몬드 1 · 349 RP');
assert.strictEqual(t(6400), '메테오라이트 · 0 RP');
assert.strictEqual(t(6800), '미스릴 · 0 RP');
assert.strictEqual(t(7500, 1001), '미스릴 · 700 RP');
assert.strictEqual(t(7500, 1000), '데미갓 · 1,000위');
assert.strictEqual(t(8200, 300), '이터니티 · 300위');
assert.strictEqual(t(8200, 0), '미스릴 · 1,400 RP', '순위를 모르면 RP 티어');
assert.strictEqual(t(6799, 200), '메테오라이트 · 399 RP', '미스릴 아래면 순위가 높아도 상위 티어가 아니다');
assert.deepStrictEqual(tierOf(0, 0), { text: '랭크 기록 없음', emblem: null });
assert.deepStrictEqual([1, 600, 1400, 2400, 3600, 5000, 6400, 6800].map(rp => tierOf(rp, 9999).emblem), [1, 2, 3, 4, 5, 6, 63, 66]);
assert.strictEqual(tierOf(7500, 500).emblem, 7); assert.strictEqual(tierOf(7500, 5).emblem, 8);

// ── 요약 ──
const some = [G({ rank: 1, win: true, k: 6, a: 4, d: 0 }), G({ rank: 3, k: 0, a: 2, d: 2 }), G({ rank: 8, dmg: 4000, tk: 2, d: 2 }), G({ mode: 6, rank: 1, win: true, d: 6 })];
const s = summarizeEr(some);
assert.strictEqual(s.games, 4); assert.strictEqual(s.wins, 2); assert.strictEqual(s.losses, 2);
assert.strictEqual(s.top3, 2 / 3, '코발트(팀 대 팀)는 등수가 없어 TOP3·평균 순위에서 뺀다');
assert.strictEqual(s.avgRank, 4);
assert.strictEqual(s.kda, (10 + 2 + 4 + 4) / 10);
assert.deepStrictEqual([s.avgTk, s.avgK, s.avgA], [4.25, 2.5, 2.5]);
assert.strictEqual(s.avgDmg, 8500); assert.strictEqual(s.sec, 4800);
assert.strictEqual(summarizeEr([G({ k: 3, a: 4, d: 0 })]).kda, 7, '0데스면 1로 나눈다');
const none = summarizeEr([]);
assert.deepStrictEqual([none.games, none.winRate, none.top3, none.avgRank, none.kda], [0, 0, null, null, 0]);
assert.strictEqual(summarizeEr([G({ mode: 6 })]).avgRank, null);
assert.strictEqual(modeName(3), '랭크'); assert.strictEqual(modeName(13), '럼블 아웃'); assert.strictEqual(modeName(99), '모드 99');

// ── 시즌: 일반·코발트 판은 시즌 번호가 0으로 와서 시작 시각으로 가른다 ──
const season = { id: 43, startAt: 1000 };
assert.deepStrictEqual(seasonOf([G({ id: 1 }), G({ id: 2, seasonId: 0, at: 2000 }), G({ id: 3, seasonId: 0, at: 500 }), G({ id: 4, seasonId: 42, at: 2000 })], season).map(g => g.id), [1, 2]);

// ── 실험체·모드·RP 흐름 ──
const rows = characterRows([G({ char: 7 }), G({ char: 9, win: true, rank: 1 }), G({ char: 9, rank: 3 })]);
assert.deepStrictEqual(rows.map(r => [r.char, r.games, r.wins, r.avgRank]), [[9, 2, 1, 2], [7, 1, 0, 4]]);
assert.deepStrictEqual(modeRows(some).map(r => [r.name, r.games, r.wins]), [['랭크', 3, 1], ['코발트', 1, 1]]);
assert.deepStrictEqual(rpSeries([G({ rpAfter: 300 }), G({ mode: 2, rpAfter: 0 }), G({ rpAfter: 200 }), G({ rpAfter: 0 })]), [200, 300], '오래된 판부터, RP 가 없는 판은 뺀다');

// ── 듀오 ──
const mine = [G({ id: 1, team: 2, win: true, rank: 1 }), G({ id: 2, team: 5, rank: 5 }), G({ id: 3, team: 1, rank: 7 })];
const rosters = new Map([
  [1, [{ nickname: 'Me', team: 2 }, { nickname: '친구', team: 2 }, { nickname: '상대', team: 3 }]],
  [2, [{ nickname: 'me', team: 5 }, { nickname: '친구', team: 5 }, { nickname: '가', team: 5 }, { nickname: '', team: 5 }]],
]); // 3번 판 참가자는 못 받음
assert.deepStrictEqual(duoRows(mine, rosters, 'ME').map(r => [r.nickname, r.games, r.wins, r.avgRank]), [['친구', 2, 1, 3], ['가', 1, 0, 5]]);

// ── 플레이타임 ──
const now = KST('2026-12-29T15:00:00');
const p = playtime([
  G({ at: KST('2026-12-28T23:50:00'), sec: 1800 }),  // 자정을 넘긴 판
  G({ at: KST('2026-12-29T00:25:00'), sec: 1200 }),  // 5분 쉬고 이어서 → 한 자리
  G({ at: KST('2026-12-29T10:00:00'), sec: 600 }),   // 따로
  G({ at: KST('2026-12-20T10:00:00'), sec: 3600 }),  // 지난주
  G({ at: null, sec: 3600 }),
], now);
assert.strictEqual(p.days.length, 7);
assert.deepStrictEqual([p.days[0].date, p.days[0].dow, p.days[6].date, p.days[6].dow], ['12/23', '수', '12/29', '화']);
assert.strictEqual(p.days[5].hours[23], 10); assert.strictEqual(p.days[6].hours[0], 40);
assert.strictEqual(p.days[5].total, 10); assert.strictEqual(p.days[6].total, 50);
assert.strictEqual(p.total, 60); assert.strictEqual(p.games, 3); assert.strictEqual(p.prevTotal, 60);
assert.strictEqual(p.longest, 55, '23:50부터 00:45까지');
assert.strictEqual(Math.round(p.perDay * 7), 60); assert.strictEqual(p.perGame, 20);
const empty = playtime([], now);
assert.deepStrictEqual([empty.total, empty.games, empty.perGame, empty.longest], [0, 0, 0, 0]);
console.log('이리집계테스트 통과');
