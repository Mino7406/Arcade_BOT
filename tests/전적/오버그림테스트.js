// 오버워치 이미지 테스트: node tests/전적/오버그림테스트.js  (확인용 그림 저장: --save → tests/전적/out/ow-*.png)
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { renderOw, createOwRenderer, warmOwRender, seasonText } = require(path.join(root, 'handlers', '전적', '오버그림.js'));
const { checker, has } = require('./그림검사.js');

const total = (over = {}) => ({ games: 49, wins: 26, draws: 1, sec: 9 * 3600 + 113, elims: 900, deaths: 310, assists: 420, dmg: 350000, heal: 210000, ...over });
const HEROES = ['아나', '위도우메이커', '제트팩 캣', '솔저: 76', '라이프위버', '토르비욘', 'D.Va'];
const heroes = n => HEROES.slice(0, n).map((hero, i) => ({ hero, ...total({ games: 20 - i, wins: 9 - i, draws: 0, sec: 12000 - i * 1700 }) }));
const RANKS = { tank: { tier: 'platinum', div: 2, text: '플래티넘 2' }, damage: { tier: 'gold', div: 1, text: '골드 1' }, support: { tier: 'grandmaster', div: 5, text: '그랜드마스터 5' } };
const view = (over = {}) => ({
  tab: 'comp', player: { name: '아케이드러너', tag: '31618', endorsement: 4 }, at: Date.parse('2026-12-30T12:04:21+09:00'), now: Date.parse('2026-12-30T15:00:00+09:00'), note: '', ranks: RANKS, rankSeason: 26,
  mode: { season: 26, all: total(), heroes: heroes(5) }, seasons: Array.from({ length: 8 }, (_, i) => ({ season: 26 - i, ...total({ games: 340 - i * 30, wins: 165 - i * 14 }), heroes: HEROES.slice(i % 5, i % 5 + 3) })),
  names: Object.fromEntries(HEROES.map(h => [h, h])), icons: { avatar: null, heroes: {} }, ...over,
});
const EMPTY = { games: 0, wins: 0, draws: 0, sec: 0, elims: 0, deaths: 0, assists: 0, dmg: 0, heal: 0 };

const check = checker(renderOw, 'ow');

// 시즌 이름: 자료의 번호는 계속 이어지지만 게임은 2026년부터 해마다 1시즌으로 다시 센다
assert.deepStrictEqual([1, 20, 21, 26, 27].map(seasonText), ['시즌 1', '시즌 20', '2026 시즌 1', '2026 시즌 6', '2027 시즌 1']);

// 경쟁전: 배틀태그·갱신일(어느 쪽 기록인지는 적지 않는다), 역할별 티어, 시즌 통계, 영웅 표
let out = check('comp', view());
has(out, '아케이드러너', '#31618', '12월 30일 갱신', '2026 시즌 6', '경쟁전', '돌격', '공격', '지원', '플래티넘 2', '골드 1', '그랜드마스터 5', '26승 22패', '49판', '플레이 9시간 2분', '54%', '10분 평균', '아나', '제트팩 캣');
assert.ok(!out.includes('자유'), '자유 티어가 없으면 칸을 만들지 않는다');
assert.ok(!out.includes('추천 레벨'), '추천 레벨은 글자 대신 게임 아이콘');
assert.ok(!/넥슨 기록|블리자드/.test(out), '어느 쪽 기록인지는 보여 주지 않는다');
// 10분당 값: 처치 900 ÷ (32,513초 ÷ 600), KDA (900+420)/310
has(out, '16.6', '4.26');
// 배치 전 역할과 자유(6대6) 티어
out = check('comp-open', view({ ranks: { damage: RANKS.damage, open: { tier: 'champion', div: 1, text: '챔피언 1' } } }));
has(out, '자유', '챔피언 1', '배치 전');
// 티어 시즌과 기록 시즌이 다르면 각각 적는다(새 시즌에 아직 안 한 사람)
has(check('comp-old', view({ mode: { season: 25, all: total(), heroes: heroes(2) } })), '돌격 · 2026 시즌 6', '2026 시즌 5');
// 티어 기록이 전혀 없는 사람, 경쟁전 기록이 없는 사람
has(check('comp-unranked', view({ ranks: {}, rankSeason: null })), '배치 전');
has(check('comp-none', view({ mode: null })), '경쟁전 기록이 없어요', '플래티넘 2');
has(check('comp-zero', view({ mode: { season: 26, all: EMPTY, heroes: [] } })), '경쟁전 기록이 없어요');

// 전체: 빠른 대전과 경쟁전을 더한 기록, 모드별 칸, 역할별 티어, 영웅 5명
const ALL = { all: total({ games: 3911, wins: 1981, sec: 2300000 }), quick: total({ games: 819, wins: 425, draws: 0, sec: 389178 }), comp: total({ games: 3092, wins: 1556, draws: 9, sec: 1910822 }), season: null, heroes: heroes(5) };
out = check('all', view({ tab: 'all', mode: ALL }));
has(out, '전체', '3,911판', '빠른 대전', '819판', '425승 394패', '경쟁전', '3,092판', '1,556승 1,527패', '돌격', '플래티넘 2', '그랜드마스터 5', '라이프위버');
// 이번 시즌 경쟁전만 있는 계정(스팀·해외)은 시즌을 적는다. 한쪽만 한 사람, 티어가 없는 사람, 자유 티어만 있는 사람
has(check('all-season', view({ tab: 'all', mode: { ...ALL, season: 23 } })), '2026 시즌 3');
has(check('all-quick', view({ tab: 'all', ranks: {}, mode: { ...ALL, comp: null } })), '기록이 없어요', '10분 평균');
has(check('all-open', view({ tab: 'all', mode: ALL, ranks: { open: { tier: 'champion', div: 1, text: '챔피언 1' }, damage: RANKS.damage } })), '자유', '챔피언 1', '골드 1');
has(check('all-none', view({ tab: 'all', mode: null })), '아직 기록이 없어요');

// 빠른 대전: 티어 칸 대신 영웅을 더 보여 준다
out = check('quick', view({ tab: 'quick', mode: { all: total({ games: 13947, wins: 7354, sec: 6998257, dmg: 74551264, elims: 177841, deaths: 69968, assists: 40182, heal: 31697217 }), heroes: heroes(7) } }));
has(out, '13,947판', '빠른 대전', 'D.Va', '1,943시간');
assert.ok(!out.includes('플래티넘 2'));
has(check('quick-none', view({ tab: 'quick', mode: null })), '빠른 대전 기록이 없어요');
// 한 번도 죽지 않아도 나누기 오류가 없다
check('quick-nodeath', view({ tab: 'quick', mode: { all: { ...EMPTY, games: 1, wins: 1, elims: 12, sec: 400 }, heroes: [{ hero: '아나', ...EMPTY, elims: 2, sec: 30 }] } }));

// 시즌: 최근 시즌부터. 지난 시즌을 알 수 없는 계정(스팀·해외)도 있다
has(check('season', view({ tab: 'season', mode: null })), '2026 시즌 6', '2026 시즌 1', '시즌 20', '340판', '165승 174패', '시즌별 경쟁전');
has(check('season-none', view({ tab: 'season', mode: null, seasons: [] })), '경쟁전 기록이 없어요');
has(check('season-unknown', view({ tab: 'season', mode: null, seasons: null })), '지난 시즌 기록을 볼 수 없어요');

// 알림 줄, 긴 이름, 갱신일을 모를 때
has(check('note', view({ note: '최신 기록이 아닐 수 있어요', player: { name: 'WWWWWWWWWWWW', tag: '12345678', endorsement: 0 }, at: null })), '최신 기록이 아닐');

// 플레이어 카드: 넓은 화면과 좁은 화면(기록 없음), 긴 이름
const CARD = { avatar: null, heroes: {}, card: path.join(root, 'assets', '티어', 'ow_gold.png') }; // 아무 그림이나 카드 자리에
check('card-long', view({ icons: CARD, note: '최신 기록이 아닐 수 있어요', player: { name: 'WWWWWWWWWWWW', tag: '12345678', endorsement: 4 } }));
check('card-none', view({ icons: CARD, mode: null }));

// 추천 레벨 아이콘: 1~5 는 서로 다른 그림이 들어가고, 모르는 값이면 넣지 않는다
const { decodePng } = require(path.join(root, 'handlers', '공통', 'png.js'));
const levels = [0, 1, 2, 3, 4, 5, 6].map(endorsement => renderOw(view({ player: { name: '아케이드러너', tag: '31618', endorsement } })).toString('base64'));
assert.strictEqual(new Set(levels).size, 6); assert.strictEqual(levels[0], levels[6]);
for (const n of [1, 2, 3, 4, 5]) assert.strictEqual(decodePng(require('fs').readFileSync(path.join(root, 'assets', '추천레벨', `${n}.png`))).w, 128);

has(check('last-year', view({ at: Date.parse('2025-12-31T23:59:00+09:00') })), '2025년 12월 31일 갱신');

// 폰트가 없으면 null(호출부가 글자로 대신한다)
const log = console.error; console.error = () => {};
assert.strictEqual(createOwRenderer({ fontDir: '/없는/폴더' }).render(view()), null);
console.error = log;
assert.strictEqual(warmOwRender(), true);
console.log('오버워치 그림 테스트 통과');
