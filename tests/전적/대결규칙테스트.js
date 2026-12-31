// 전적 대결 XP 규칙 테스트: node tests/전적/대결규칙테스트.js — 이긴 사람 100 XP와 악용 방지(하루 한 번 · 같은 상대 7일 · 계정 바꿔 끼우기)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { createDuelRules, WIN_XP } = require(path.join(root, 'handlers', '전적', '대결규칙.js'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duel-')), file = path.join(dir, 'duel.json');
const DAY = 24 * 60 * 60 * 1000, NOON = Date.UTC(2027, 0, 4, 3); // 한국 시각 1월 4일 낮 12시
const LOL = { id: 'lol', name: '롤' }, VAL = { id: 'valorant', name: '발로란트' }, ENOUGH = [20, 20];
function open(over = {}) {
  const t = { now: NOON, given: [], links: {}, frozenUsers: [], ...over };
  const xp = {
    isMinigameXpFrozen: () => !!t.frozen || !!t.raid, isRaidXpFrozen: () => !!t.raid, isUserXpFrozen: (g, id) => t.frozenUsers.includes(id),
    isExcludedGuild: g => g === 'TEST', isLevelsLoaded: () => !t.unloaded,
    applyXp: (g, id, amount, reason) => { t.given.push([g, id, amount, reason]); return { leveledUp: id === 'UP', newLevel: 7 }; },
  };
  t.rules = createDuelRules({ file: t.file ?? path.join(dir, 'none.json'), xp, linkProblem: (id, game) => t.links[`${id}:${game}`] ?? null, now: () => t.now });
  return t;
}

// 이긴 사람만 100 XP
let t = open();
assert.strictEqual(WIN_XP, 100);
assert.strictEqual(t.rules.problem('G', ['A', 'B'], 'lol'), null);
assert.deepStrictEqual(t.rules.settle('G', ['A', 'B'], 1, LOL, ENOUGH), { xp: 100, leveledUp: false, newLevel: 7 });
assert.deepStrictEqual(t.given, [['G', 'B', 100, '전적 대결 승리(롤, 상대 (A))']], '진 사람은 잃지 않는다. 로그에 상대도 남는다');

// 같은 두 사람은 게임과 순서가 달라도 7일에 한 번
assert.ok(t.rules.problem('G', ['B', 'A'], 'valorant').includes('7일 뒤'));
assert.ok(t.rules.settle('G', ['B', 'A'], 1, VAL, ENOUGH).why.includes('7일 뒤'));
t.now += 6 * DAY + 1;
assert.ok(t.rules.problem('G', ['A', 'B'], 'lol').includes('1일 뒤'), '남은 날은 올려서 센다');
t.now += DAY;
assert.strictEqual(t.rules.problem('G', ['A', 'B'], 'lol'), null, '7일이 지나면 다시 된다');
assert.strictEqual(t.given.length, 1);

// 이긴 사람은 상대를 바꿔도 하루 한 번(한국 시각 자정에 새로)
t = open();
t.rules.settle('G', ['A', 'B'], 0, LOL, ENOUGH);
assert.ok(t.rules.usedToday('G', 'A') && !t.rules.usedToday('G', 'B') && !t.rules.usedToday('OTHER', 'A'));
assert.strictEqual(t.rules.problem('G', ['A', 'C'], 'lol'), null, '상대가 이기면 받을 수 있으니 막지 않는다');
assert.ok(t.rules.settle('G', ['A', 'C'], 0, LOL, ENOUGH).why.includes('오늘은 이미'));
assert.strictEqual(t.rules.settle('G', ['A', 'C'], 1, LOL, ENOUGH).xp, 100, '받지 못한 판은 같은 상대 기록에 남지 않는다');
assert.ok(t.rules.problem('G', ['A', 'C'], 'lol') && t.rules.problem('G', ['C', 'A'], 'lol'));
t.rules.settle('G', ['D', 'E'], 0, LOL, ENOUGH);
assert.ok(t.rules.problem('G', ['A', 'D'], 'lol').includes('두 사람 모두'), '둘 다 오늘 받았으면 신청할 것도 없다');
t.now = Date.UTC(2027, 0, 4, 15); // 1월 5일 0시(한국)
assert.ok(!t.rules.usedToday('G', 'A') && t.rules.problem('G', ['A', 'D'], 'lol') === null);
assert.strictEqual(t.rules.settle('G', ['A', 'D'], 0, LOL, ENOUGH).xp, 100);
assert.deepStrictEqual(t.given.map(x => x[1]), ['A', 'C', 'D', 'A']);

// 비긴 판, 기록이 적은 사람, 바꿔 끼운 계정, 남이 먼저 연결한 계정
t = open({ links: { 'B:lol': 'swapped', 'C:lol': 'shared' } });
assert.ok(t.rules.settle('G', ['A', 'B'], null, VAL, ENOUGH).why.includes('비기면'));
assert.ok(t.rules.settle('G', ['A', 'B'], 0, VAL, [20, 9]).why.includes('10판'));
assert.ok(/<@B>.*바꾼 지/.test(t.rules.problem('G', ['A', 'B'], 'lol')) && t.rules.problem('G', ['A', 'B'], 'valorant') === null, '그 게임만 막는다');
assert.ok(/<@C>.*먼저 연결/.test(t.rules.settle('G', ['A', 'C'], 0, LOL, ENOUGH).why));
assert.ok(!t.given.length);

// 관리자 정지·레이드·개인 정지·테스트 서버·레벨 기록을 못 읽음
assert.ok(open({ frozen: true }).rules.problem('G', ['A', 'B'], 'lol').includes('멈춰'));
assert.ok(open({ raid: true }).rules.problem('G', ['A', 'B'], 'lol').includes('몬스터'));
for (const [over, guild, word] of [[{ frozenUsers: ['A'] }, 'G', '멈춰'], [{}, 'TEST', '테스트 서버'], [{ unloaded: true }, 'G', '불러오는']]) {
  t = open(over);
  assert.strictEqual(t.rules.problem(guild, ['A', 'B'], 'lol'), null, '신청은 할 수 있다');
  assert.ok(t.rules.settle(guild, ['A', 'B'], 0, LOL, ENOUGH).why.includes(word) && !t.given.length && !t.rules.usedToday(guild, 'A'), word);
}

// 저장했다가 다시 켜도 이어진다. 지난 기록은 새로 줄 때 치운다
t = open({ file });
t.rules.load(); // 파일이 아직 없어도 된다
t.rules.settle('G', ['A', 'B'], 0, LOL, ENOUGH);
t.rules.save();
t = open({ file, now: NOON + 1000 });
t.rules.load();
assert.ok(t.rules.usedToday('G', 'A') && t.rules.problem('G', ['A', 'B'], 'lol'));
t.now += 8 * DAY;
t.rules.settle('G', ['C', 'D'], 0, LOL, ENOUGH);
t.rules.save();
assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).G.pair), ['C:D']);
// 파일이 깨졌으면 새로 시작한다
const { error } = console; console.error = () => {};
fs.writeFileSync(file, '{');
t = open({ file });
t.rules.load();
assert.strictEqual(t.rules.problem('G', ['C', 'D'], 'lol'), null);
console.error = error;

fs.rmSync(dir, { recursive: true });
console.log('전적 대결 XP 규칙 테스트 통과');
