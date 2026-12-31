// 전적 대결 흐름 테스트: node tests/전적/대결테스트.js — 놀이터의 /전적 → 상대 고르기 → 신청 → 수락 → 움직이는 그림 → 결과와 XP
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { MessageFlags } = require('discord.js');
const load = name => require(path.join(root, 'handlers', '전적', name));
const { createRecordHandlers } = load('index.js');
const { createDuelRules } = load('대결규칙.js');
const { summarize } = load('집계.js');
const { playMs } = load('비교연출.js');

const json = c => (c.toJSON ? c.toJSON() : c);
const textOf = p => JSON.stringify((p.components ?? []).map(json));
const isEph = p => (p.flags & MessageFlags.Ephemeral) !== 0;
const partsOf = p => { const out = []; const walk = x => { out.push(x); (x?.components ?? []).forEach(walk); if (x?.accessory) walk(x.accessory); }; (p.components ?? []).map(json).forEach(walk); return out; };
const idsOf = p => partsOf(p).map(x => x.custom_id).filter(Boolean);
const gamesOf = p => Object.fromEntries(partsOf(p).filter(x => x.custom_id?.startsWith('record:vs:')).map(x => [x.custom_id.split(':')[2], !x.disabled]));
const titleOf = p => partsOf(p).map(x => x.content).find(s => s?.startsWith('## '));
const imageOf = p => textOf(p).match(/attachment:\/\/([\w.]+)/)?.[1];

const MINUTE = 60_000, NOON = Date.UTC(2027, 0, 4, 3);
const viewOf = (name, wins, games = 20) => ({ name, solo: null, flex: null, icons: {}, names: {}, summary: summarize(Array.from({ length: games }, (_, n) => ({ win: n < wins, champ: 'Ahri', k: 1, d: 1, a: 1, pos: '' }))) });
const views = { 'P-나': viewOf('나', 12), 'P-너': viewOf('너', 8), 'P-비김': viewOf('비김', 12), 'P-새내기': viewOf('새내기', 0, 0), 'P-입문': viewOf('입문', 1, 9) };
const acc = name => ({ lol: { name, tag: 'KR1', puuid: `P-${name}` } });

function open({ spin = Buffer.alloc(300_000), lookup, png = Buffer.from('png'), linkProblem = () => null } = {}) {
  const t = { now: NOON, given: [], waits: [], announced: [], expire: null, nextId: 100, made: 0, links: {} };
  const xp = { isMinigameXpFrozen: () => !!t.frozen, isRaidXpFrozen: () => false, isUserXpFrozen: () => false, isExcludedGuild: () => false, isLevelsLoaded: () => true, applyXp: (g, id, n) => { t.given.push([id, n]); return { leveledUp: !!t.levelUp, newLevel: 5 }; } };
  t.handlers = createRecordHandlers({
    owners: { get() {}, set() {}, del() {} }, canUse: () => true, canUseHere: (g, c) => g === 'TEST' || c === 'MAIN' || c === 'CHAT', canCompareHere: (g, c) => g === 'TEST' || c === 'PLAY' || c === 'CHAT',
    getLinked: id => t.links[id] ?? ({ U1: { ...acc('나'), er: { name: '나' } }, U2: acc('너'), U3: acc('새내기'), U4: {}, U5: acc('비김'), U6: acc('입문') })[id] ?? null, setLinked() {}, save() {},
    memberNames: async () => new Map([['U1', '하나_별'], ['U2', '둘'], ['U5', '다섯']]), // U3 · U6 은 이름을 모른다(서버를 나감)
    lol: { lookup: lookup ?? (async x => ({ ok: true, png: Buffer.from('png'), text: 't', puuid: x.puuid, view: views[x.puuid] })) },
    compare: async view => { t.view = view; return png; },
    compareSpin: async () => { t.made++; if (spin instanceof Error) throw spin; return spin; },
    wait: ms => { t.waits.push(ms); return ms === 10 * MINUTE ? new Promise(done => { t.expire = () => { done(); return new Promise(setImmediate); }; }) : Promise.resolve(); },
    rules: createDuelRules({ file: path.join(root, '없는파일.json'), xp, linkProblem, now: () => t.now }), announce: async (...a) => { t.announced.push(a.slice(1)); }, now: () => t.now,
  });
  // 상호작용 하나: calls 에 한 일이 순서대로 남는다. 채널에 올린 글은 t.posts 에 모인다
  t.posts = [];
  t.act = async (user, customId, over = {}) => {
    const calls = [], note = name => async p => { calls.push([name, p]); };
    const i = {
      calls, guildId: 'G', channelId: 'PLAY', user: { id: user }, member: { displayName: `별명${user}` }, customId, client: 'CLIENT',
      reply: note('reply'), update: note('update'), deferUpdate: note('deferUpdate'), editReply: note('editReply'), deleteReply: note('deleteReply'), showModal: note('showModal'),
      channel: { send: async p => { if (t.noSend) throw new Error('권한 없음'); calls.push(['send', p]); const m = { id: `M${t.nextId++}`, createdTimestamp: t.now, payload: p, edits: [], edit: async q => { if (t.gone) throw new Error('지워진 글'); calls.push(['edit', q]); m.edits.push(q); } }; t.posts.push(m); return m; } },
      ...over,
    };
    if (!customId) await t.handlers.startRecordCommand(i); else if (over.values) await t.handlers.handleRecordSelect(i); else await t.handlers.handleRecordButton(i);
    i.steps = calls.map(c => c[0]); i.last = calls.at(-1)?.[1]; i.get = name => calls.find(c => c[0] === name)?.[1];
    return i;
  };
  t.pick = async (values, user = 'U1') => (await t.act(user, 'record:vs_pick', { values })).last;
  // U1 이 U2 에게 신청하고 그 글을 돌려준다
  t.invite = async (code = 'lol', from = 'U1', to = 'U2') => { await t.act(from, `record:vs:${code}:${from}:${to}`); return t.posts.at(-1); };
  t.press = (user, action, m, pair = 'U1:U2') => t.act(user, `record:duel:${action}:lol:${pair}`, { message: m });
  return t;
}

(async () => {
  const { error } = console, said = [];
  console.error = (...a) => said.push(a.join(' '));

  // ── 어디서 열리나 ──
  let t = open(), i = await t.act('U1', '');
  assert.ok(isEph(i.last) && textOf(i.last).includes('전적 대결') && textOf(i.last).includes('100 XP'), '놀이터의 /전적은 전적 대결 카드');
  assert.deepStrictEqual(idsOf(i.last).filter(id => !id.startsWith('record:vs:')), ['record:vs_pick', 'record:link'], '놀이터에는 돌아갈 전적 검색 카드가 없다');
  assert.deepStrictEqual(gamesOf(i.last), { lol: false, val: false, ow: false, er: false }, '고르기 전에는 게임을 못 누른다');
  i = await t.act('U1', '', { channelId: 'MAIN' });
  assert.ok(idsOf(i.last).includes('record:lol:me') && !idsOf(i.last).includes('record:vs') && textOf(i.last).includes('전적 대결은 <#'), '다른 채널에서는 전적 검색만, 대결은 할 수 있는 곳 안내');
  i = await t.act('U1', '', { channelId: 'CHAT' });
  assert.ok(idsOf(i.last).includes('record:lol:me') && idsOf(i.last).includes('record:vs') && !textOf(i.last).includes('전적 대결은 <#'), '메인 채팅은 전적 검색 카드에 전적 대결 버튼');
  i = await t.act('U1', 'record:vs', { channelId: 'CHAT' });
  assert.ok(i.steps[0] === 'update' && textOf(i.last).includes('100 XP') && idsOf(i.last).includes('record:home'), '누르면 그 자리에서 대결 카드로 바뀌고 돌아갈 수 있다');
  i = await t.act('U1', '', { guildId: 'TEST' });
  assert.ok(idsOf(i.last).includes('record:lol:me') && idsOf(i.last).includes('record:vs'), '테스트 서버는 둘 다');
  i = await t.act('U1', 'record:vs', { guildId: 'TEST' });
  assert.ok(i.steps[0] === 'update' && idsOf(i.last).includes('record:home'), '테스트 서버는 돌아가기가 있다');
  for (const [customId, channelId, over] of [['record:vs', 'MAIN'], ['record:vs:lol:U1:U2', 'MAIN'], ['record:duel:ok:lol:U1:U2', 'MAIN'], ['record:vs_pick', 'MAIN', { values: ['U2'] }], ['record:lol:me', 'PLAY'], ['record:find', 'PLAY'], ['record:home', 'PLAY'], ['record:link', 'ELSE']]) {
    i = await t.act('U1', customId, { channelId, message: { id: 'M', createdTimestamp: t.now }, ...over });
    assert.ok(i.steps.join() === 'reply' && isEph(i.last) && textOf(i.last).includes('이 채널에서는'), `${channelId} 에서 ${customId} 는 막힌다`);
  }
  assert.deepStrictEqual((await t.act('U1', 'record:link')).steps, ['showModal'], '계정 연결은 놀이터에서도 된다');

  // ── 상대 고르기 ──
  let card = await t.pick(['U2']);
  assert.deepStrictEqual(gamesOf(card), { lol: true, val: false, ow: false, er: false }, '둘 다 연결한 게임만 켜진다');
  assert.ok(idsOf(card).includes('record:vs:lol:U1:U2') && textOf(card).includes('신청을 보내요'), '한 명을 고르면 나와 겨룬다');
  card = await t.pick(['U3', 'U2']);
  assert.ok(idsOf(card).includes('record:vs:lol:U3:U2') && !textOf(card).includes('신청을 보내요'), '두 명을 고르면 그 둘이 바로 겨룬다');
  assert.ok(textOf(await t.pick(['U1'])).includes('나 말고'));
  assert.ok(textOf(await t.pick(['U4'])).includes('함께 연결해 둔 게임이 없어요'));

  // ── 신청 → 수락 → 결과 ──
  i = await t.act('U1', 'record:vs:lol:U1:U2');
  assert.deepStrictEqual(i.steps, ['deferUpdate', 'send', 'deleteReply'], '신청 글을 올리고 고르는 카드는 지운다');
  let m = t.posts[0];
  assert.deepStrictEqual(m.payload.allowedMentions, { users: ['U2'] }, '상대에게만 알림');
  assert.deepStrictEqual(idsOf(m.payload), ['ok', 'no', 'see'].map(a => `record:duel:${a}:lol:U1:U2`));
  assert.ok(textOf(m.payload).includes(`<t:${(NOON + 10 * MINUTE) / 1000}:t>`), '언제까지 답할지');
  assert.ok(`record:duel:see:lol:${'9'.repeat(20)}:${'9'.repeat(20)}`.length <= 100);
  for (const [user, action] of [['U1', 'ok'], ['U3', 'ok'], ['U3', 'no'], ['U2', 'see'], ['U3', 'see']]) {
    i = await t.press(user, action, m);
    assert.ok(i.steps.join() === 'reply' && isEph(i.last) && textOf(i.last).includes('누를 수 있어요'), `${user} 는 ${action} 을 못 누른다`);
  }
  assert.strictEqual(t.made, 1, '답을 기다리는 동안 움직이는 그림을 미리 만들어 둔다');
  i = await t.press('U2', 'ok', m);
  assert.strictEqual(t.made, 1, '수락하면 만들어 둔 것을 쓴다');
  assert.deepStrictEqual(i.steps, ['update', 'editReply', 'editReply'], '신청 글이 그 자리에서 진행 중 → 움직이는 그림 → 결과로 바뀐다');
  assert.ok(!idsOf(i.get('update')).length, '진행 중에는 버튼이 없다');
  assert.deepStrictEqual(t.view.sides.map(s => s.name), ['나', '너']);
  const [, [, gifPost], [, result]] = i.calls;
  assert.ok(gifPost.files[0].name === 'compare.gif' && imageOf(gifPost) === 'compare.gif' && !/승리|XP/.test(textOf(gifPost)), '재생되는 동안 결과를 미리 알리지 않는다');
  assert.strictEqual(titleOf(gifPost), '## ⚔️ 하나\\_별 vs 둘\n-# 롤 전적 대결', '멘션이 아니라 서버 별명으로, 별명 속 꾸밈 글자는 그대로 보이게');
  assert.ok(result.files[0].name === 'compare.png' && imageOf(result) === 'compare.png' && !result.attachments.length);
  assert.strictEqual(titleOf(result), '## 🏆 하나\\_별 승리!\n**+100 XP** 획득');
  assert.deepStrictEqual(t.given, [['U1', 100]], '이긴 사람만, 신청한 사람이 이겨도 받는다');
  assert.ok(t.waits.at(-1) > playMs(t.view) + 500 && !t.announced.length, '받는 시간과 재생 시간을 기다린다');
  assert.ok((await t.press('U2', 'ok', m)).steps.join() === 'deferUpdate' && t.given.length === 1, '두 번 눌려도 한 번만');

  // 같은 상대와는 신청 없이 바로 겨룬다(까닭을 적는다)
  card = await t.pick(['U2']);
  assert.ok(textOf(card).includes('7일 뒤') && !textOf(card).includes('신청을 보내요'));
  i = await t.act('U1', 'record:vs:lol:U1:U2');
  assert.deepStrictEqual(i.steps, ['update', 'send', 'deleteReply', 'edit'], '고르는 카드는 재생을 기다리지 않고 바로 지운다');
  assert.ok(/^## 🏆 하나.*승리!\n-# .*7일 뒤/.test(titleOf(i.last)) && !textOf(i.last).includes('+100') && t.given.length === 1);
  // 오늘 받은 사람에게는 미리 알린다. 상대가 이기면 받을 수 있으니 신청은 된다
  card = await t.pick(['U5']);
  assert.ok(textOf(card).includes('신청을 보내요') && textOf(card).includes('오늘은 이미'));
  m = await t.invite('lol', 'U1', 'U5');
  i = await t.press('U5', 'ok', m, 'U1:U5');
  assert.ok(textOf(i.last).includes('🤝 비겼어요') && textOf(i.last).includes('비기면') && t.given.length === 1);
  // 그 둘이 아닌 사람이 고르면 XP 도, 신청도 없다. 누가 요청했는지 적는다
  i = await t.act('U3', 'record:vs:lol:U2:U5');
  assert.ok(i.steps.includes('send') && titleOf(i.last) === '## 🏆 다섯 승리!\n-# 롤 전적 대결' && textOf(i.last).includes('요청자 : 별명U3') && t.given.length === 1);

  // ── 거절 · 취소 · 시간 초과 · XP 없이 보기 ──
  t = open();
  m = await t.invite();
  assert.ok(textOf((await t.act('U1', 'record:vs:lol:U1:U5')).last).includes('기다리는 신청') && t.posts.length === 1, '한 번에 하나만 신청한다');
  i = await t.press('U2', 'no', m);
  assert.ok(i.steps.join() === 'update' && textOf(i.last).includes('거절') && !idsOf(i.last).length);
  assert.ok(textOf((await t.act('U1', 'record:vs:lol:U1:U2')).last).includes('조금 전에') && t.posts.length === 1, '거절한 사람을 바로 또 부르지 못한다');
  m = await t.invite('lol', 'U1', 'U5');
  assert.strictEqual(t.posts.length, 2, '다른 사람에게는 바로 신청할 수 있다');
  i = await t.press('U1', 'no', m, 'U1:U5');
  assert.ok(textOf(i.last).includes('취소'));
  t.now += 11 * MINUTE;
  m = await t.invite();
  assert.strictEqual(t.posts.length, 3, '10분이 지나면 다시 신청할 수 있다');
  await t.expire();
  assert.ok(m.edits.length === 1 && textOf(m.edits[0]).includes('시간이 지나') && !idsOf(m.edits[0]).length, '답이 없으면 스스로 닫는다');
  assert.deepStrictEqual((await t.press('U2', 'ok', m)).steps, ['deferUpdate'], '닫힌 신청은 받지 않는다');
  t.now += 11 * MINUTE;
  m = await t.invite();
  i = await t.press('U1', 'see', m);
  assert.ok(/🏆 하나.*승리!/.test(titleOf(i.last)) && !textOf(i.last).includes('+100') && textOf(i.last).includes('XP는 없어요') && !t.given.length, 'XP 없이 보기');
  await t.expire();
  assert.ok(!m.edits.length, '이미 답한 신청은 나중에 닫지 않는다');
  // 기다리는 사이 연결한 계정을 바꾸면 새 계정으로 다시 만든다
  t.now += 11 * MINUTE; t.made = 0;
  m = await t.invite(); t.links.U2 = acc('비김');
  await t.press('U1', 'see', m);
  assert.deepStrictEqual([t.made, t.view.sides[1].name], [2, '비김']);
  // 봇이 다시 켜졌을 때: 기억은 없어도 글의 버튼은 이어지고, 오래된 글은 닫힌다
  const again = open();
  i = await again.press('U2', 'ok', { id: 'OLD', createdTimestamp: again.now - 5 * MINUTE });
  assert.ok(textOf(i.last).includes('+100 XP') && again.given.length === 1);
  i = await again.press('U2', 'ok', { id: 'OLDER', createdTimestamp: again.now - 11 * MINUTE });
  assert.ok(i.steps.join() === 'update' && textOf(i.last).includes('시간이 지나') && again.given.length === 1);

  // ── XP 를 걸 수 없는 계정이면 신청하지 않고 바로 겨룬다 ──
  t = open({ linkProblem: (id, game) => (id === 'U2' && game === 'lol' ? 'swapped' : null) });
  i = await t.act('U1', 'record:vs:lol:U1:U2');
  assert.ok(i.steps[0] === 'update' && textOf(i.last).includes('바꾼 지') && !t.given.length);
  // 판이 적은 사람과 겨루면 XP 는 없다
  t = open();
  i = await t.press('U6', 'ok', await t.invite('lol', 'U1', 'U6'), 'U1:U6');
  assert.ok(titleOf(i.last).startsWith('## 🏆 ') && textOf(i.last).includes('10판') && !t.given.length);
  i = await t.press('U1', 'ok', await t.invite('lol', 'U6', 'U1'), 'U6:U1');
  assert.ok(titleOf(i.get('editReply')).startsWith('## ⚔️ <@U6> vs 하나'), '이름을 모르는 사람은 멘션으로');
  // 신청하고 기다리는 사이 관리자가 XP 를 멈춤
  t = open();
  m = await t.invite(); t.frozen = true;
  i = await t.press('U2', 'ok', m);
  assert.ok(textOf(i.last).includes('멈춰') && !t.given.length);
  // 레벨이 오르면 재생이 끝난 뒤에 축하한다
  t = open(); t.levelUp = true;
  await t.press('U2', 'ok', await t.invite());
  assert.deepStrictEqual(t.announced, [['G', 'U1', 5]]);

  // ── 안 될 때 ──
  for (const [label, over, user, code, word] of [
    ['경기가 없는 사람', {}, 'U3', 'lol', '기록이 없어요'], ['조회 실패', { lookup: async () => ({ ok: false, message: '요청이 몰렸어요' }) }, 'U2', 'lol', '요청이 몰렸어요'], ['그림 실패', { png: null }, 'U2', 'lol', '그림을 만들지 못했어요'],
  ]) {
    t = open(over);
    i = await t.press(user, 'ok', await t.invite(code, 'U1', user), `U1:${user}`);
    assert.ok(i.steps.join() === 'update,editReply' && textOf(i.last).includes(word) && !idsOf(i.last).length && !t.given.length, `${label}: 신청 글에 까닭을 남긴다`);
    assert.ok(textOf((await t.act('U1', `record:vs:lol:U1:${user}`)).get('send') ?? {}).includes('신청'), `${label}: 바로 다시 신청할 수 있다`);
    i = await t.act('U5', `record:vs:lol:U1:${user}`);
    assert.ok(!i.steps.includes('send') && textOf(i.last).includes(word) && idsOf(i.last).includes('record:vs_pick'), `${label}: 바로 겨룰 때는 고르는 카드로 돌아온다`);
  }
  t = open();
  i = await t.act('U5', 'record:vs:lol:U1:U4');
  assert.ok(!i.steps.includes('send') && textOf(i.last).includes('연결돼 있지 않아요'), '그 사이 연결이 풀림');
  t = open(); t.noSend = true;
  i = await t.act('U1', 'record:vs:lol:U1:U2');
  assert.ok(i.steps.at(-1) === 'editReply' && textOf(i.last).includes('올리지 못했어요') && idsOf(i.last).includes('record:vs_pick'));
  t.noSend = false;
  assert.ok((await t.invite()) && t.posts.length === 1, '못 올린 신청은 기다리는 신청으로 치지 않는다');
  i = await t.act('U5', 'record:vs:lol:U1:U2', { channel: { send: async () => { throw new Error('권한 없음'); } } });
  assert.ok(textOf(i.last).includes('파일을 올릴 수 있는지'));
  said.length = 0;
  t = open({ spin: new Error('일꾼이 바쁨') });
  i = await t.press('U2', 'ok', await t.invite());
  assert.ok(i.calls.slice(1).every(c => c[1].files[0].name === 'compare.png') && textOf(i.last).includes('+100 XP') && t.waits.every(ms => ms === 10 * MINUTE) && said.length === 1, '움직이는 그림을 못 그리면 멈춘 그림만 올리고 기다리지 않는다');
  t = open(); t.gone = true;
  await t.act('U5', 'record:vs:lol:U1:U2');
  assert.strictEqual(said.length, 2, '재생 중에 글이 지워져도 오류로 끝나지 않는다');

  console.error = error;
  console.log('전적 대결 흐름 테스트 통과');
})().catch(err => { console.info(err); process.exit(1); });
