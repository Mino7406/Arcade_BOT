// 이터널 리턴 이미지 테스트: node tests/전적/이리그림테스트.js  (확인용 그림 저장: --save → tests/전적/out/er-*.png)
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { renderEr, warmErRender } = require(path.join(root, 'handlers', '전적', '이리그림.js'));
const { checker } = require('./그림검사.js');
const { summarizeEr, characterRows, modeRows, rpSeries, playtime } = require(path.join(root, 'handlers', '전적', '이리집계.js'));

const NOW = Date.parse('2026-12-29T15:00:00+09:00');
const HOUR = 3600_000;
const game = (i, over = {}) => ({
  id: i, mode: [3, 3, 2, 6, 8][i % 5], char: 1 + i % 9, rank: i % 8 + 1, win: i % 4 === 0, tk: 14 - i % 10, k: 6 - i % 6, a: 9 - i % 8, d: i % 4, dmg: 31240 - i * 211, rpGain: i % 2 ? -18 : 42, rpAfter: i % 5 < 2 ? 4312 - i * 9 : 0,
  at: NOW - (i * 5 + 1) * HOUR, sec: 1100 + i * 13, items: [1, 2, 3, 4, 5].map(n => ({ id: 100 + n, grade: n })), seasonId: 43, level: 120, team: 1, ...over,
});
const many = Array.from({ length: 40 }, (_, i) => game(i));
const duo = (nickname, games, wins, avgRank) => ({ nickname, games, wins, losses: games - wins, winRate: wins / games, avgRank });
const NO_ICONS = { tier: null, chars: {}, arts: {}, items: {} };
const names = { 1: '재키', 2: '아야', 3: '피오라', 4: '매그너스', 5: '자히르', 6: '나딘', 7: '현우', 8: '데비&마를렌', 9: '리 다이린' };
// 탭마다 이리.js 가 만들어 주는 것과 같은 모양
const views = games => ({
  ...Object.fromEntries(Object.entries({ all: null, rank: 3, normal: 2, cobalt: 6 }).map(([tab, mode]) => {
    const picked = games.filter(g => mode === null || g.mode === mode).slice(0, 20);
    return [tab, { summary: summarizeEr(picked), chars: characterRows(picked).slice(0, 3), games: picked.slice(0, 5), form: picked.map(g => g.win), searched: games.length }];
  })),
  season: { summary: summarizeEr(games), chars: characterRows(games).slice(0, 3), modes: modeRows(games), series: rpSeries(games) },
  chars: { summary: summarizeEr(games), chars: characterRows(games).slice(0, 7), charCount: characterRows(games).length },
  duo: { checked: Math.min(8, games.length), duos: games.length ? [duo('같이하는친구', 6, 3, 2.5), duo('WWWWWWWWWWWWWWWW', 2, 0, 5), duo('코발트만', 1, 1, null)] : [] },
  time: { play: playtime(games, NOW) },
});
const view = (tab, games = many, over = {}) => ({
  ...views(games)[tab], tab, player: { name: '아케이드러너', level: games.length ? 120 : 0 }, rank: { rp: 4312, rank: 2210 }, tier: { text: '플래티넘 2 · 12 RP', emblem: 5 },
  season: '시즌 13', names, icons: NO_ICONS, now: NOW, ...over,
});

const check = checker(renderEr, 'er');

for (const tab of ['all', 'rank', 'normal', 'cobalt', 'season', 'chars', 'duo', 'time']) {
  const full = check(`${tab}-full`, view(tab), { minSize: tab === 'duo' ? 9 : 10 }); // 가장 넓은 글자로만 된 16자 닉네임은 줄어든다
  assert.ok(full.includes('아케이드러너') && full.includes('플래티넘 2 · 12 RP') && full.includes('Lv.120'), `${tab}: 머리 정보`);
  const zero = check(`${tab}-zero`, view(tab, [], { rank: { rp: 0, rank: 0 }, tier: { text: '랭크 기록 없음', emblem: null } }));
  assert.ok(zero.includes('기록 없음') && zero.includes('기록이 없어요'), `${tab}: 0판 안내`);
  assert.ok(!zero.includes('Lv.'), '레벨은 경기 기록에서 읽어서 0판이면 모른다');
  check(`${tab}-bare`, view(tab, many, { names: {}, season: '', rank: null, tier: { text: '랭크 확인 실패', emblem: null } }), { minSize: tab === 'duo' ? 9 : 10 });
}

// 왼쪽 목록의 얼굴은 입은 스킨 그림에서 자르고, 스킨 그림이 없으면 기본 얼굴을 쓴다
const PIC = n => path.join(root, 'assets', '티어', `ow_${n}.png`); // 아무 그림이나 얼굴 자리에
const faces = (chars, arts) => renderEr(view('all', many, { games: [], icons: { ...NO_ICONS, chars, arts } }));
const top = views(many).all.chars[1].char; // 머리 판에 나오지 않는 둘째 실험체
const [plain, skin, bare] = [faces({ [top]: PIC('gold') }, {}), faces({ [top]: PIC('gold') }, { [top]: PIC('diamond') }), faces({}, { [top]: PIC('diamond') })];
assert.ok(!plain.equals(skin) && skin.equals(bare), '스킨 그림이 있으면 기본 얼굴 대신 쓴다');

// 최근: 코발트는 등수 대신 승패, 랭크는 RP 변화
let s = check('all-modes', view('all', [game(0, { mode: 3, rank: 1, win: true, rpGain: 42 }), game(1, { mode: 6, rank: 2, win: false, rpGain: 0 }), game(2, { mode: 3, rank: 5, rpGain: -18, d: 0, k: 0, a: 0 })]));
assert.ok(s.includes('1등') && s.includes('5등') && !s.includes('2등') && s.includes('패배'), s);
assert.ok(s.includes('랭크 · 18분'), '모드와 경기 시간');
assert.ok(s.includes('+42 RP') && s.includes('-18 RP') && !s.includes('0 RP\n0'), s);
// 통계 칸 제목은 "탭 이름 최근 N판". 코발트 탭은 TOP3·평균 순위 대신 킬·어시. 없는 모드는 어디까지 찾아봤는지 적는다
assert.ok(check('label', view('rank')).includes('랭크 최근 16판'));
s = check('cobalt-stats', view('cobalt'));
assert.ok(s.includes('평균 킬') && s.includes('평균 어시') && !s.includes('TOP 3'));
assert.ok(check('cobalt-none', view('cobalt', many.filter(g => g.mode === 3))).includes('최근 16판 안에 코발트 기록이 없어요'));
// 코발트만 한 사람: 평균 순위·TOP3 는 - 로
s = check('season-cobalt', view('season', many.map(g => ({ ...g, mode: 6, rpAfter: 0 }))));
assert.ok(s.split('\n').filter(x => x === '-').length >= 2, 'TOP3·평균 순위 없음');
// RP 기록이 한 판뿐이면 선 대신 안내
check('season-one', view('season', [game(0)]));
// 플레이타임: 지난주 비교를 모르면 적지 않는다
const time = view('time');
assert.ok(check('time-prev', { ...time, play: { ...time.play, prevTotal: 60 } }).includes('지난주'));
assert.ok(!check('time-noprev', { ...time, play: { ...time.play, prevTotal: null } }).includes('지난주'));
// 듀오: 참가자는 확인했지만 같이 한 사람이 없음
assert.ok(check('duo-solo', view('duo', many, { duos: [] })).includes('없어요'));
assert.strictEqual(warmErRender(), true);
console.log('이리그림테스트 통과');
