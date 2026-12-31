// 주간 결산 테스트: node tests/주간결산테스트.js
const path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..');
const weekly = require(path.join(root, 'handlers/레벨/주간기록'));
// 진짜 DB/ 를 건드리지 않게 저장을 막는다(loadWeekly 를 부르지 않으면 저장하지 않는다)
const config = require(path.join(root, 'config'));
const { applyXp, getXp } = require(path.join(root, 'handlers/레벨/레벨링'));
const { postIfDue, weeklyPanel, toggleWeekly, buildWeeklyView } = require(path.join(root, 'handlers/레벨/주간결산'));
const { faceEmojis } = require(path.join(root, 'handlers/공통/얼굴이모지'));
const { encodePng } = require(path.join(root, 'handlers/전적/아이콘'));
const { decodePng } = require(path.join(root, 'handlers/공통/png'));

const kst = s => Date.parse(`${s}+09:00`);
const realNow = Date.now;
const at = (s) => { Date.now = () => kst(s); };
const NAMES = { a: '민호🎮', b: '아주아주아주아주아주긴닉네임을쓰는사람', c: 'Arcade', d: '🔥🔥', e: '다섯째', f: '여섯째', gone: '나간사람' };
let failSend = 0, failFetch = false;
const sent = [];
// 앱 이모지: 다른 이모지 하나가 이미 있다
let list, made = [], removed = [], failMake = false, hang = false;
const resetEmojis = () => { list = new Map([['5', { id: '5', name: 'rec2_er' }]]); made = []; removed = []; };
resetEmojis();
const emojis = {
  fetch: async () => new Map(list),
  create: async ({ attachment, name }) => {
    if (failMake) throw new Error('Maximum number of emojis reached');
    if (hang) await new Promise(() => {});
    const e = { id: String(1000 + made.length), name };
    made.push({ name, attachment }); list.set(e.id, e);
    return e;
  },
  delete: async id => { removed.push(id); list.delete(id); },
};
const appClient = { application: { emojis } };
const guildOf = id => ({ id, client: appClient, members: { fetch: async ({ user }) => { if (failFetch) throw new Error('x'); return new Map(user.filter(u => NAMES[u] && u !== 'gone').map(u => [u, { displayName: NAMES[u], displayAvatarURL: o => `https://example.test/${u}.${o.extension}?size=${o.size}` }])); } } });
// 프로필 사진: 한 사람은 못 받는다
const asked = [];
global.fetch = async url => {
  asked.push(url);
  if (url.includes('/b.')) throw new Error('끊김');
  return { ok: true, arrayBuffer: async () => encodePng(Buffer.from(Array.from({ length: 64 * 64 }, () => [200, 40, 60, 255]).flat()), 64, 64) };
};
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
  // 카드: 순위 세 줄과 부문 한 줄씩. 못 받은 사진은 비운다
  assert.strictEqual(made.length, 3, '사진을 받은 a · c · e 만 등록한다(b 는 못 받음, 나머지는 카드에 안 나온다)');
  const texts = sent[0].components[0].toJSON().components.filter(p => p.type === 10).map(p => p.content), lines = texts.slice(2, 5), kings = texts.slice(5);
  assert.deepStrictEqual(sent[0].files, [], '1위 사진을 못 받으면 큰 사진 없이 나간다');
  assert.match(lines[0], /^🥇 \*\*아주아주아주아…\*\*　\*\*\+1,100 XP\*\*$/u, '사진이 없으면 이름만, 긴 이름은 줄인다');
  assert.match(lines[1], /^🥈 <:face_[0-9a-f]{27}:\d+> \*\*민호🎮\*\*　\+870 XP$/u);
  assert.match(lines[2], /^🥉 <:face_[0-9a-f]{27}:\d+> \*\*Arcade\*\*　\+260 XP$/u);
  const bare = kings.map(s => s.replace(/<:face_\w+:\d+> /, ''));
  assert.deepStrictEqual(bare, ['🎙️ **통화왕**　Arcade　`2시간`', '⚔️ **내전왕**　민호🎮　`1번`', '🎮 **게임왕**　민호🎮　`2승`', '🎰 **룰렛왕**　아주아주아주아…　`+900 XP`', '❓ **퀴즈왕**　다섯째　`2문제`', '🐲 **토벌왕**　Arcade　`1번`', '-# 매주 월요일, 지난주에 받은 XP로 정해요']);
  assert.ok(kings[0].includes(lines[2].match(/<:face_\w+:\d+>/)[0]), '같은 사람은 같은 이모지');
  const round = decodePng(made[0].attachment);
  assert.deepStrictEqual([round.w, round.data[3], round.data[(64 * 128 + 64) * 4], round.data[(64 * 128 + 64) * 4 + 3]], [128, 0, 200, 255], '동그라미 바깥은 투명하다');
  assert.deepStrictEqual([...new Set(asked)].sort(), ['a.png?size=128', 'b.png?size=128', 'b.png?size=256', 'c.png?size=128', 'e.png?size=128'].map(u => `https://example.test/${u}`), '카드에 나오는 사람 사진만, 1위는 크게도 받는다');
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
  assert.ok(textOf(panel).includes('켜져 있어요') && textOf(panel).includes('admin:weekly:toggle') && textOf(panel).includes('아직 기록이 없어요') && !panel.files.length);
  assert.strictEqual(toggleWeekly('G1'), false);
  assert.ok(textOf(await weeklyPanel(guildOf('G1'))).includes('꺼져 있어요'));

  // 자료: 이름은 여덟 칸까지, 기록이 없는 부문은 빠진다
  const view = (users, names) => buildWeeklyView({ week: '2027-01-04', since: 0, users }, new Map(Object.entries(names)));
  const nameOf = s => view({ d: { xp: 1 } }, { d: s }).top[0].name;
  assert.deepStrictEqual(['가나다라마바사아', '가나다라마바사아자', 'WWWWWWWWWWWWW', 'WWWWWWWWWWWWWW', '👨‍👩‍👧‍👦'.repeat(12), ' '].map(nameOf), ['가나다라마바사아', '가나다라마바사…', 'WWWWWWWWWWWWW', 'WWWWWWWWWWW…', `${'👨‍👩‍👧‍👦'.repeat(7)}…`, '이름 없음']);
  assert.deepStrictEqual(view({ x: { xp: 30, voice: 5 } }, { x: 'Mino' }).awards.map(a => [a.title, a.text]), [['통화왕', '5분']]);
  assert.deepStrictEqual([view({}, {}).top, view({}, {}).awards], [[], []]);

  // 1위 사진은 파일로 붙고, 이름의 꾸밈 글자는 그대로 보인다
  at('2027-01-13T09:00'); resetEmojis();
  applyXp('G7', 'star', 50); NAMES.star = '**별**_빛';
  panel = await weeklyPanel(guildOf('G7'));
  assert.deepStrictEqual([panel.files.length, panel.files[0].name], [1, 'first.png']);
  const ranks = panel.components[0].toJSON().components.find(p => p.type === 9);
  assert.deepStrictEqual([ranks.accessory.media.url, ranks.components.length], ['attachment://first.png', 1], '순위 줄 오른쪽에 1위 사진');
  assert.ok(textOf(panel).includes(JSON.stringify('**\\*\\*별\\*\\*\\_빛**').slice(1, -1)));

  // 이모지: 같은 사진은 다시 등록하지 않고, 실패하거나 늦으면 사진 없이 나가고, 많이 쌓이면 오래된 것부터 지운다
  const png = encodePng(Buffer.alloc(16 * 16 * 4, 255), 16, 16), person = (id, url = id) => ({ id, url, png });
  resetEmojis();
  const [one, two] = await Promise.all([faceEmojis(appClient, [person('p'), person('q', 'p')]), faceEmojis(appClient, [person('p')])]);
  assert.strictEqual(made.length, 1); assert.ok(one.get('p') && one.get('p') === one.get('q') && one.get('p') === two.get('p'));
  assert.strictEqual((await faceEmojis(appClient, [{ id: 'p', url: 'p', png: null }])).get('p'), one.get('p'), '등록된 것은 사진을 못 받아도 쓴다');
  const quietly = async run => { console.error = () => {}; try { return await run(); } finally { console.error = error; } };
  failMake = true; assert.strictEqual((await quietly(() => faceEmojis(appClient, [person('p'), person('r')]))).size, 1, '하나가 실패해도 나머지는 나온다'); failMake = false;
  assert.strictEqual((await quietly(() => faceEmojis(appClient, [{ id: 'x', url: 'x', png: Buffer.from('깨진 그림') }]))).size, 0);
  hang = true; assert.strictEqual((await faceEmojis(appClient, [person('p'), person('s')], 30)).size, 1, '늦으면 기다리지 않는다'); hang = false;
  assert.strictEqual((await faceEmojis({}, [person('p')])).size, 0);
  resetEmojis();
  for (let i = 0; i < 303; i++) list.set(String(100 + i), { id: String(100 + i), name: `face_${i}` });
  await faceEmojis(appClient, [person('p')]);
  assert.deepStrictEqual(removed, ['100', '101', '102'], '다른 이모지는 건드리지 않는다');
  Date.now = realNow;
  console.log('주간 결산 테스트 통과');
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
