// 주간 결산 테스트: node tests/주간결산테스트.js  (확인용 그림 저장: --save → tests/전적/out/weekly-*.png)
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const weekly = require(path.join(root, 'handlers/레벨/주간기록'));
// 진짜 DB/ 를 건드리지 않게 저장을 막는다(loadWeekly 를 부르지 않으면 저장하지 않는다)
const config = require(path.join(root, 'config'));
const { applyXp, getXp } = require(path.join(root, 'handlers/레벨/레벨링'));
const { postIfDue, weeklyPanel, toggleWeekly, buildWeeklyView } = require(path.join(root, 'handlers/레벨/주간결산'));
const { renderWeekly } = require(path.join(root, 'handlers/레벨/주간그림'));
const { encodePng } = require(path.join(root, 'handlers/전적/아이콘'));
const { checker, has } = require('./전적/그림검사.js');

const kst = s => Date.parse(`${s}+09:00`);
const realNow = Date.now;
const at = (s) => { Date.now = () => kst(s); };
const NAMES = { a: '민호🎮', b: '아주아주아주아주아주긴닉네임을쓰는사람', c: 'Arcade', d: '🔥🔥', e: '다섯째', f: '여섯째', gone: '나간사람' };
let failSend = 0, failFetch = false;
const sent = [];
const guildOf = id => ({ id, members: { fetch: async ({ user }) => { if (failFetch) throw new Error('x'); return new Map(user.filter(u => NAMES[u] && u !== 'gone').map(u => [u, { displayName: NAMES[u], displayAvatarURL: o => `https://example.test/${u}.${o.extension}?size=${o.size}` }])); } } });
// 프로필 사진: 한 사람은 못 받는다
const asked = [];
global.fetch = async url => {
  asked.push(url);
  if (url.includes('/b.')) throw new Error('끊김');
  return { ok: true, arrayBuffer: async () => encodePng(Buffer.from(Array.from({ length: 64 * 64 }, () => [200, 40, 60, 255]).flat()), 64, 64) };
};
const leftovers = () => fs.readdirSync(os.tmpdir()).filter(f => f.startsWith('arcade-weekly-'));
const clientOf = guild => ({ channels: { fetch: async () => ({ guild, send: async p => { if (failSend-- > 0) throw new Error('Missing Access'); sent.push(p); } }) } });
const textOf = p => JSON.stringify(p.components.map(c => c.toJSON()));

(async () => {
  assert.deepStrictEqual(['2026-12-28T00:00', '2027-01-03T23:59', '2027-01-04T00:00', '2026-12-27T23:59'].map(s => weekly.weekOf(kst(s))), ['2026-12-28', '2026-12-28', '2027-01-04', '2026-12-21']);

  // 무엇으로 받았는지 나눠 센다
  at('2026-12-31T15:00');
  const G = 'G1';
  applyXp(G, 'a', 700); applyXp(G, 'a', 50, "완료 보너스(주최자) '내전'"); applyXp(G, 'a', 100, '오목 내기 승리'); applyXp(G, 'a', 20, '끝말잇기 봇전 승리');
  applyXp(G, 'b', 300); applyXp(G, 'b', -100, '오목 내기 패배'); applyXp(G, 'b', 900, '룰렛 (베팅 10)'); applyXp(G, 'c', 60, "퀴즈 정답 '정답'"); applyXp(G, 'c', 200, "레이드 토벌 '슬라임' (MVP)");
  applyXp(G, 'd', -40, '룰렛 (베팅 40)'); for (const w of ['하나', '둘']) applyXp(G, 'e', 15, `퀴즈 정답 '${w}'`); applyXp(G, 'f', 10); applyXp(G, 'gone', 99999);
  for (let i = 0; i < 135; i++) weekly.recordVoice(G, 'c');
  const { users } = weekly.guildWeek(G);
  assert.deepStrictEqual(users.a, { xp: 870, levels: 4, match: 1, win: 2 });
  assert.deepStrictEqual(users.b, { xp: 1100, levels: 4, roulette: 900 }, '진 판은 승리로 세지 않는다');
  assert.deepStrictEqual([users.c.quiz, users.c.raid, users.c.voice], [1, 1, 135]);
  applyXp(config.EXCLUDED_GUILD_IDS[0], 'a', 5);
  assert.strictEqual(getXp(G, 'a'), 870);

  // 때가 아니면 올리지 않고, 월요일 낮에 한 번만 올린다
  const client = clientOf(guildOf(G));
  assert.strictEqual(await postIfDue(client), false, '목요일');
  at('2027-01-04T11:59'); assert.strictEqual(await postIfDue(client), false, '월요일 오전');
  at('2027-01-04T12:01');
  const { error } = console; console.error = () => {};
  failFetch = true; assert.strictEqual(await postIfDue(client), false, '이름을 못 가져오면 나중에 다시'); failFetch = false;
  failSend = 1; assert.strictEqual(await postIfDue(client), false, '전송 실패'); failSend = 0;
  console.error = error;
  assert.strictEqual(await postIfDue(client), true, '다시 해 보면 올라간다');
  assert.strictEqual(await postIfDue(client), false, '두 번 올리지 않는다');
  assert.strictEqual(sent.length, 1);
  const json = textOf(sent[0]);
  assert.ok(json.includes('12월 31일 ~ 1월 3일') && json.includes('6명 참여'), '중간에 시작한 첫 주는 시작한 날부터, 나간 사람은 뺀다');
  assert.deepStrictEqual(sent[0].allowedMentions, { parse: [] });
  assert.ok(sent[0].files[0].attachment.length > 10_000);
  assert.deepStrictEqual([...new Set(asked)].sort(), [['a', 512], ['b', 512], ['c', 512], ['e', 128]].map(([u, size]) => `https://example.test/${u}.png?size=${size}`), '그림에 나오는 사람 사진만, 1·2·3위는 크게 받는다');
  assert.deepStrictEqual(leftovers(), [], '받은 사진은 그린 뒤 지운다');
  assert.deepStrictEqual(weekly.guildWeek(G).users, {}, '새 주는 빈 채로');

  // 꺼 두거나, 사람이 적거나, 늦게 켜졌거나, 두 주 전 기록이면 올리지 않는다
  const quiet = async (id, people, when, setup) => {
    at('2026-12-29T10:00'); for (const u of people) applyXp(id, u, 50);
    setup?.(id); at(when);
    return postIfDue(clientOf(guildOf(id)));
  };
  assert.strictEqual(await quiet('G2', ['a', 'b'], '2027-01-04T13:00'), false, '두 명뿐');
  assert.strictEqual(await quiet('G3', ['a', 'b', 'c'], '2027-01-04T13:00', toggleWeekly), false, '꺼 둠');
  assert.strictEqual(await quiet('G4', ['a', 'b', 'c'], '2027-01-06T00:01'), false, '수요일');
  assert.strictEqual(await quiet('G5', ['a', 'b', 'c'], '2027-01-11T13:00'), false, '한 주를 통째로 쉼');
  assert.strictEqual(await quiet('G6', ['a', 'b', 'c'], '2027-01-05T23:00'), true, '화요일 밤까지는 늦게라도');

  // 관리 화면: 미리보기와 켜고 끄기, 기록이 없어도 열린다
  at('2027-01-06T09:00');
  let panel = await weeklyPanel(guildOf('G1'));
  assert.ok(textOf(panel).includes('켜져 있어요') && textOf(panel).includes('admin:weekly:toggle') && panel.files.length === 1);
  assert.strictEqual(toggleWeekly('G1'), false);
  assert.ok(textOf(await weeklyPanel(guildOf('G1'))).includes('꺼져 있어요'));

  // 그림: 글자가 겹치거나 작아지지 않는다(긴 이름, 큰 숫자, 기록 없는 칸, 아무도 없는 주)
  const check = checker(renderWeekly, 'weekly'), long = '가나다라마바사아자차카타파하';
  const view = (users, names) => buildWeeklyView({ week: '2027-01-04', since: 0, users }, new Map(Object.entries(names)));
  assert.strictEqual(view({ d: { xp: 1 } }, { d: '🔥🔥' }).top[0].name, '이름 없음');
  const busy = { xp: 1234567, levels: 12, voice: 9999, match: 120, win: 345, roulette: 1234567, quiz: 88, raid: 77 };
  has(check('long', view({ x: busy, y: { ...busy, xp: 999999 }, z: { ...busy, xp: 888888 } }, { x: long, y: 'WWWWWWWWWWWWWW', z: '이름' })), '+1,234,567 XP', '12레벨 상승', '…', '166시간 39분');
  has(check('few', view({ x: { xp: 30, voice: 5 } }, { x: 'Mino' })), 'Mino', '5분', '기록 없음');
  has(check('none', view({}, {})), '주간 결산', '기록 없음');
  Date.now = realNow;
  console.log('주간 결산 테스트 통과');
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
