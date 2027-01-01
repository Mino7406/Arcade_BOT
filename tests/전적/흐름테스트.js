// /전적 명령·버튼·모달 흐름 테스트: node tests/전적/흐름테스트.js
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { MessageFlags, ModalSubmitFields } = require('discord.js');
const { createRecordHandlers } = require(path.join(root, 'handlers', '전적', 'index.js'));
const { ensureRecordEmojis } = require(path.join(root, 'handlers', '전적', '이모지.js'));
const { RiotError } = require(path.join(root, 'handlers', '전적', '리오트.js'));
const { ErError } = require(path.join(root, 'handlers', '전적', '이리API.js'));
const { OwError, owErrorMessage } = require(path.join(root, 'handlers', '전적', '오버API.js'));
const { MapleError, mapleErrorMessage } = require(path.join(root, 'handlers', '전적', '메이플API.js'));
const { TEST_GUILD_IDS, PLAYGROUND_CHANNEL_ID } = require(path.join(root, 'config.js'));
const command = require(path.join(root, 'commands', '전적', '전적.js'));

const TEST_GUILD = TEST_GUILD_IDS[0];
const EPHEMERAL = MessageFlags.Ephemeral;
const json = c => (c.toJSON ? c.toJSON() : c);
const textOf = p => JSON.stringify((p.components ?? []).map(json)) + (p.content ?? '');
const isEph = p => (p.flags & EPHEMERAL) !== 0;
// 카드(컨테이너) 안에 있는 버튼들의 customId
const idsOf = p => {
  const ids = [];
  const walk = x => { if (x?.custom_id) ids.push(x.custom_id); (x?.components ?? []).forEach(walk); };
  (p.components ?? []).map(json).forEach(walk);
  return ids;
};

function setup({ lolLookup, linked = {}, lolResult, valResult, erResult, owResult, mapleResult, people, noList, verifyLol, verifyVal, verifyEr, verifyOw, verifyMaple } = {}) {
  const lookups = { lol: [], val: [], valTabs: [], er: [], ow: [], maple: [], lists: [] };
  const saved = { links: [], saves: 0 };
  const ownerMap = new Map();
  const handlers = createRecordHandlers({
    owners: { get: k => ownerMap.get(k), set: (k, v) => ownerMap.set(k, v), del: k => ownerMap.delete(k) },
    canUse: g => g === TEST_GUILD || g === 'PUB',
    canUseHere: (g, c) => g === TEST_GUILD || ['MAIN', 'TTS', 'TEMPVC'].includes(c),
    canCompareHere: g => g === TEST_GUILD, // 전적 대결은 대결테스트.js 에서 본다
    getLinked: id => linked[id] ?? null,
    setLinked: (id, v) => { saved.links.push([id, v]); },
    save: () => { saved.saves++; },
    lol: { lookup: lolLookup ?? (async (t, q) => { lookups.lol.push([t, q]); return lolResult ?? { ok: true, png: Buffer.from('png'), text: 't', puuid: t.puuid ?? 'PUUID-X', label: 'A bc#KR1' }; }) },
    valorant: { lookup: async (t, tab) => { lookups.val.push(t); lookups.valTabs.push(tab); return valResult ?? { ok: true, png: Buffer.from('png'), text: 't', label: 'V#KR1', id: `${t.name}#${t.tag}` }; } },
    er: { lookup: async (t, tab) => { lookups.er.push([t, tab]); return erResult ?? { ok: true, png: Buffer.from('png'), text: 't', label: t.name, id: t.name, tab }; } },
    ow: { lookup: async (t, tab) => { lookups.ow.push([t, tab]); return owResult ?? { ok: true, png: Buffer.from('png'), text: 't', label: `${t.name}#${t.tag}`, id: `${t.name}#${t.tag}`, tab }; } },
    maple: {
      lookup: async t => { lookups.maple.push(t); return mapleResult ?? { ok: true, png: Buffer.from('png'), text: 't', label: t.name, id: t.name }; },
      people: async name => people ?? [{ name }], list: async (who, owner) => { lookups.lists.push([who.map(p => p.name), owner]); return noList ? null : Buffer.from('list'); },
    },
    memberNames: async (guild, ids) => new Map(ids.map(id => [id, `별명_${id}`])),
    verifyLol: verifyLol ?? (async (name, tag) => ({ puuid: 'PUUID-' + name, name, tag })),
    verifyValorant: verifyVal ?? (async (name, tag) => ({ name, tag, region: 'kr' })),
    verifyEr: verifyEr ?? (async name => ({ name: name.toUpperCase() })),
    verifyOw: verifyOw ?? (async (name, tag) => ({ name: name.toUpperCase(), tag })),
    verifyMaple: verifyMaple ?? (async name => ({ name: name.toUpperCase() })),
  });
  return { handlers, lookups, saved, owners: ownerMap };
}

function fakeInteraction(over = {}) {
  const calls = [];
  const i = {
    calls, guildId: TEST_GUILD, user: { id: 'U1', username: 'user1', globalName: null }, member: { displayName: '닉네임1' }, customId: '',
    fields: { getTextInputValue: id => (over.fieldValues ?? {})[id] ?? '' },
    channel: { send: async p => { calls.push(['send', p]); return { id: 'MSG' }; } },
    message: { id: 'MSG' },
    reply: async p => { calls.push(['reply', p]); },
    deferReply: async p => { calls.push(['deferReply', p]); },
    deferUpdate: async () => { calls.push(['deferUpdate']); },
    editReply: async p => { calls.push(['editReply', p]); },
    update: async p => { calls.push(['update', p]); },
    deleteReply: async () => { calls.push(['deleteReply']); },
    followUp: async p => { calls.push(['followUp', p]); },
    showModal: async m => { calls.push(['showModal', m]); },
    ...over,
  };
  return i;
}
const first = (i, name) => i.calls.find(c => c[0] === name);
// 탭 버튼들의 [탭, 스타일, 잠김]
const tabButtons = (p, game) => { const out = []; (function walk(x) { if (x?.custom_id?.startsWith(`record:q:${game}:`)) out.push([x.custom_id.split(':')[3], x.style, !!x.disabled]); (x?.components ?? []).forEach(walk); })({ components: p.components.map(json) }); return out; };

(async () => {
  // 명령 정의
  assert.strictEqual(command.data.name, '전적');
  assert.deepStrictEqual(command.data.toJSON().options ?? [], [], '옵션 없이 카드 안 버튼·메뉴로 해결');

  // (a) 테스트 서버가 아니면 선택창 없이 "준비 중"(나에게만), 서비스는 불리지 않는다
  let { handlers, lookups } = setup();
  let i = fakeInteraction({ guildId: 'OTHER' });
  await handlers.startRecordCommand(i);
  let [, p] = first(i, 'reply');
  assert.ok(textOf(p).includes('준비 중'));
  assert.ok(isEph(p));
  assert.ok(!idsOf(p).length, '선택 버튼 없음');
  for (const customId of ['record:lol:me', 'record:link', 'record:q:lol:all:PUUID-1']) {
    i = fakeInteraction({ guildId: 'OTHER', customId });
    await handlers.handleRecordButton(i);
    assert.ok(textOf(first(i, 'reply')[1]).includes('준비 중'), `${customId} 도 막힘`);
  }
  i = fakeInteraction({ guildId: 'OTHER', customId: 'record:link_modal' });
  await handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'reply')[1]).includes('준비 중') || first(i, 'deferReply'), '모달도 막힘');
  assert.strictEqual(lookups.lol.length, 0);

  // 공개 서버에서는 메인·TTS·임시 음성채널 채팅에서만: 다른 채널이면 안내만(선택 카드·조회·모달 없음)
  ({ handlers, lookups } = setup());
  for (const [label, run] of [
    ['명령', i2 => handlers.startRecordCommand(i2)],
    ['버튼', i2 => handlers.handleRecordButton(i2)],
    ['메뉴', i2 => handlers.handleRecordSelect(i2)],
    ['모달', i2 => handlers.handleRecordModal(i2)],
  ]) {
    i = fakeInteraction({ guildId: 'PUB', channelId: 'ELSEWHERE', customId: 'record:lol:me', values: ['U9'] });
    await run(i);
    assert.ok(textOf(first(i, 'reply')[1]).includes('음성채널 채팅방'), `${label}: 허용 채널 안내`);
    assert.ok(isEph(first(i, 'reply')[1]), `${label}: 안내는 나에게만`);
    assert.ok(!first(i, 'deferUpdate') && !first(i, 'deferReply') && !first(i, 'showModal'), `${label}: 아무 동작도 안 함`);
  }
  assert.strictEqual(lookups.lol.length, 0);
  for (const ch of ['MAIN', 'TTS', 'TEMPVC']) {
    i = fakeInteraction({ guildId: 'PUB', channelId: ch });
    await handlers.startRecordCommand(i);
    assert.deepStrictEqual(idsOf(first(i, 'reply')[1]).slice(0, 6), ['record:lol:me', 'record:val:me', 'record:ow:me', 'record:er:me', 'record:maple:me', 'record:link'], `${ch} 에서는 선택 카드`);
  }

  // (b) 선택 카드: 내 전적 / 다른 사람 전적 구역, 나에게만 보임
  const startCard = async () => { const x = fakeInteraction(); await handlers.startRecordCommand(x); return first(x, 'reply')[1]; };
  p = await startCard();
  assert.ok(isEph(p), '선택창은 나에게만');
  assert.deepStrictEqual(idsOf(p), ['record:lol:me', 'record:val:me', 'record:ow:me', 'record:er:me', 'record:maple:me', 'record:link', 'record:vs', 'record:pick', 'record:lol:none', 'record:val:none', 'record:ow:none', 'record:er:none', 'record:maple:none', 'record:find']);
  const text = textOf(p);
  assert.ok(text.includes('🔍 전적 검색'), '카드 제목');
  assert.ok(text.includes('내 전적') && text.includes('다른 사람 전적'), '두 구역 제목');
  const comps = [];
  const collect = x => { comps.push(x); (x?.components ?? []).forEach(collect); };
  p.components.map(json).forEach(collect);
  const by = id => comps.find(c => c.custom_id === id);
  // 게임 버튼 네 개가 한 줄, 그 아랫줄은 메이플과 계정 연결(또는 닉네임으로 검색). 색: 롤 파랑·발로란트 빨강·오버워치 초록·이터널 리턴과 메이플 회색
  const buttonRows = comps.filter(c => c.type === 1 && c.components[0].type === 2).map(c => c.components);
  assert.deepStrictEqual(buttonRows.map(r => r.length), [4, 3, 4, 2]);
  assert.deepStrictEqual([buttonRows[1], buttonRows[3]].map(r => r.slice(0, 2).map(b => b.custom_id)), [['record:maple:me', 'record:link'], ['record:maple:none', 'record:find']]);
  for (const row of [buttonRows[0], buttonRows[2]]) assert.deepStrictEqual(row.map(b => b.style), [1, 4, 3, 2]);
  assert.strictEqual(by('record:lol:me').emoji.id, '1510933684750913626', '롤 로고 이모지');
  assert.strictEqual(by('record:val:me').emoji.id, '1510933698349109268', '발로란트 로고 이모지');
  assert.strictEqual(by('record:lol:none').disabled, true, '멤버를 고르기 전에는 회색');
  assert.strictEqual(by('record:val:none').disabled, true);
  assert.ok(by('record:er:none').disabled === true && by('record:er:me').emoji, '이터널 리턴도 고르기 전에는 회색');
  assert.ok(!by('record:lol:me').disabled);
  // customId 는 100자를 넘지 않는다(가장 긴 큐 탭)
  assert.ok(`record:q:lol:solo:${'x'.repeat(78)}`.length <= 100);

  // 멤버 고르기 → 같은 카드가 업데이트돼 그 멤버용 버튼이 켜진다
  i = fakeInteraction({ customId: 'record:pick', values: ['U9'] });
  await handlers.handleRecordSelect(i);
  const [, upd] = first(i, 'update');
  assert.deepStrictEqual(idsOf(upd), ['record:lol:me', 'record:val:me', 'record:ow:me', 'record:er:me', 'record:maple:me', 'record:link', 'record:vs', 'record:pick', 'record:lol:u:U9', 'record:val:u:U9', 'record:ow:u:U9', 'record:er:u:U9', 'record:maple:u:U9', 'record:find']);
  const comps2 = []; (function walk(x) { comps2.push(x); (x?.components ?? []).forEach(walk); })({ components: upd.components.map(json) });
  assert.ok(!comps2.find(c => c.custom_id === 'record:lol:u:U9').disabled, '고른 뒤엔 켜짐');
  assert.deepStrictEqual(comps2.find(c => c.custom_id === 'record:pick').default_values, [{ id: 'U9', type: 'user' }], '고른 멤버가 메뉴에 표시됨');
  i = fakeInteraction({ guildId: 'OTHER', customId: 'record:pick', values: ['U9'] });
  await handlers.handleRecordSelect(i);
  assert.ok(textOf(first(i, 'reply')[1]).includes('준비 중'), '선택 메뉴도 막힘');

  // (d) 연결 없이 [롤] → 연결 안내(채널 메시지 없음). 내 계정 / 다른 멤버 문구가 다르다
  ({ handlers, lookups } = setup());
  i = fakeInteraction({ customId: 'record:lol:me' });
  await handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'reply')[1]).includes('연결'));
  assert.ok(isEph(first(i, 'reply')[1]));
  assert.ok(!first(i, 'send'));
  const mineMsg = textOf(first(i, 'reply')[1]);
  i = fakeInteraction({ customId: 'record:lol:u:U9' });
  await handlers.handleRecordButton(i);
  assert.notStrictEqual(textOf(first(i, 'reply')[1]), mineMsg, '다른 멤버일 때 문구가 다르다');

  // 안내 카드 꾸미기: 계정 연결 안내에는 [계정 연결] 버튼, 다른 멤버 안내에는 [닉네임으로 검색] 버튼이 카드 안에 있다
  i = fakeInteraction({ customId: 'record:lol:me' });
  await handlers.handleRecordButton(i);
  const noLinkMine = first(i, 'reply')[1];
  assert.ok(textOf(noLinkMine).includes('계정 연결이 필요해요'), '제목');
  assert.deepStrictEqual(idsOf(noLinkMine), ['record:link'], '[계정 연결] 버튼');
  i = fakeInteraction({ customId: 'record:val:u:U9' });
  await handlers.handleRecordButton(i);
  const noLinkOther = first(i, 'reply')[1];
  assert.ok(textOf(noLinkOther).includes('<@U9>'), '멤버 멘션');
  assert.deepStrictEqual(idsOf(noLinkOther), ['record:find'], '[닉네임으로 검색] 버튼');
  assert.ok(textOf(noLinkOther).includes('발로란트'));
  // 다른 사람 전적에서 나 자신을 골랐는데 연결이 없어도, 내 계정 연결 안내가 아니라 그 사람(나) 안내가 나온다
  i = fakeInteraction({ customId: 'record:lol:u:U1' });
  await handlers.handleRecordButton(i);
  const pickSelf = first(i, 'reply')[1];
  assert.ok(textOf(pickSelf).includes('<@U1>') && !textOf(pickSelf).includes('계정 연결이 필요해요'), '멤버 선택에서 나를 골라도 "내 계정 연결" 안내로 바뀌지 않는다');
  assert.deepStrictEqual(idsOf(pickSelf), ['record:find'], '[닉네임으로 검색] 버튼');
  // 잘못된 채널 안내에는 쓸 수 있는 채널이 링크로 나온다
  i = fakeInteraction({ guildId: 'PUB', channelId: 'ELSEWHERE' });
  await handlers.startRecordCommand(i);
  const wrongText = textOf(first(i, 'reply')[1]);
  for (const id of ['1340523443413844048', '1374679502394884178', '1522575222589620254']) assert.ok(wrongText.includes(`<#${id}>`), `${id} 채널 링크`);
  assert.ok(wrongText.includes('음성채널 채팅방'));
  assert.ok(wrongText.includes(`전적 대결은 <#${PLAYGROUND_CHANNEL_ID}> · <#1340523443413844048>에서`), '대결할 수 있는 곳도 알려 준다');

  // 연결 있으면: 채널에 이미지 한 장 + 큐 버튼 3개
  const linked = { U1: { lol: { puuid: 'PUUID-1', name: 'Mino', tag: 'KR1' }, valorant: { name: 'Mino', tag: 'KR1', region: 'kr' } } };
  ({ handlers, lookups } = setup({ linked }));
  i = fakeInteraction({ customId: 'record:lol:me' });
  await handlers.handleRecordButton(i);
  const order = i.calls.map(c => c[0]);
  assert.deepStrictEqual(order, ['update', 'send', 'deleteReply'], '검색 중 카드로 교체 → 이미지 올림 → 선택 카드 삭제');
  const searching = first(i, 'update')[1];
  assert.ok(textOf(searching).includes('검색 중'), '검색 중 안내');
  assert.ok(textOf(searching).includes('<:Lol:1510933684750913626>'), '롤 검색 중에는 롤 로고 이모지');
  assert.deepStrictEqual(idsOf(searching), [], '검색 중에는 버튼이 없어 다시 누를 수 없다');
  const [, sent] = first(i, 'send');
  // 롤 탭 이모지: 솔랭은 랭크 엠블럼 하나, 자랭은 엠블럼 둘, 일반은 소환사의 협곡, 칼바람·아레나는 각자 로고(앱 이모지가 준비된 경우)
  await ensureRecordEmojis({ application: { emojis: { fetch: async () => [], create: async ({ name, attachment }) => ({ id: `ID_${name}`, name, animated: attachment.endsWith('.gif') }) } } });
  i = fakeInteraction({ customId: 'record:lol:me' });
  await handlers.handleRecordButton(i);
  const lolEmoji = {};
  (function walk(x) { if (x?.custom_id?.startsWith('record:q:lol:')) lolEmoji[x.custom_id.split(':')[3]] = x.emoji?.id; (x?.components ?? []).forEach(walk); })({ components: first(i, 'send')[1].components.map(json) });
  assert.deepStrictEqual(lolEmoji, { all: '1510933684750913626', solo: 'ID_rec2_lol_solo', flex: 'ID_rec2_lol_flex', normal: 'ID_rec2_lol_rift', aram: 'ID_rec2_lol_aram', arena: 'ID_rec2_lol_arena' });
  // 탭 버튼 배치: 롤은 3+3(랭크 / 모드), 발로란트는 4+3
  const rowSizes = payload => { const sizes = []; (function walk(x) { if (x?.type === 1 && (x.components ?? []).some(c => c.custom_id?.startsWith('record:q:'))) sizes.push(x.components.map(c => c.custom_id.split(':')[3])); (x?.components ?? []).forEach(walk); })({ components: payload.components.map(json) }); return sizes; };
  assert.ok(textOf(sent).includes('사진을 눌러 확대해서 볼 수 있어요'), '결과 카드 푸터(롤)');
  assert.ok(textOf(sent).includes('요청자 : 닉네임1'), '요청자 닉네임(서버 별명)');
  // 배치: 맨 위 요청자 → 구분선 → 이미지 → (확대 안내 푸터) → 탭 버튼
  const parts = json(sent.components[0]).components;
  assert.ok(parts[0].type === 9 && parts[0].components[0].content.includes('요청자 : 닉네임1'), '맨 위에 요청자');
  assert.ok(!parts[0].components[0].content.includes('👤'), '요청자 줄에는 이모지가 없다');
  assert.ok(parts[0].accessory?.custom_id === 'record:lock' && parts[0].accessory.style === 4 && !parts[0].accessory.label && parts[0].accessory.emoji.name === '🔒', '요청자 줄 오른쪽에 자물쇠 이모지만 있는 잠금 버튼(기본은 잠금)');
  assert.ok(parts[1].type === 14 && parts[1].divider === true, '그 밑에 구분선');
  assert.ok(parts[2].type === 12, '그 다음이 이미지');
  assert.ok(parts.filter(x => x.type === 10).length === 1 && parts.find((x, k) => k > 2 && x.type === 10).content.includes('사진을 눌러 확대'), '확대 안내는 이미지 아래 푸터에 그대로');
  assert.ok(!parts.find((x, k) => k > 2 && x.type === 10).content.includes('요청자'), '푸터에는 요청자가 없다');
  assert.deepStrictEqual(rowSizes(sent), [['all', 'solo', 'flex'], ['normal', 'aram', 'arena']], '롤 탭 두 줄(전체·솔로·자유 / 일반·칼바람·아레나)');
  assert.strictEqual(sent.files.length, 1);
  assert.deepStrictEqual(idsOf(sent), ['all', 'solo', 'flex', 'normal', 'aram', 'arena'].map(t => `record:q:lol:${t}:PUUID-1`), '롤 큐 탭 6개(두 줄)');
  assert.deepStrictEqual(lookups.lol[0][0], { name: 'Mino', tag: 'KR1', puuid: 'PUUID-1' });
  assert.strictEqual(lookups.lol[0][1], 'all');
  // 조회 실패는 나에게만 보이는 문구, 채널엔 아무것도 안 올린다
  ({ handlers } = setup({ linked, lolResult: { ok: false, message: '그 닉네임의 계정을 찾을 수 없어요.' } }));
  i = fakeInteraction({ customId: 'record:lol:me' });
  await handlers.handleRecordButton(i);
  assert.ok(!first(i, 'send'));
  assert.ok(!first(i, 'deleteReply'), '실패하면 카드를 지우지 않는다');
  const back = first(i, 'editReply')[1];
  assert.ok(textOf(back).includes('찾을 수 없'), '오류 문구');
  assert.ok(idsOf(back).includes('record:lol:me'), '다시 고를 수 있게 선택 카드로 돌아옴');
  // 그림이 null 이면 글자로
  ({ handlers } = setup({ linked, lolResult: { ok: true, png: null, text: '글자 전적', puuid: 'P', label: 'A' } }));
  i = fakeInteraction({ customId: 'record:lol:me' });
  await handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'send')[1]).includes('글자 전적'));
  assert.ok(first(i, 'deleteReply'));
  // 발로란트 버튼
  ({ handlers, lookups } = setup({ linked }));
  i = fakeInteraction({ customId: 'record:val:me' });
  await handlers.handleRecordButton(i);
  assert.deepStrictEqual(lookups.val[0], { name: 'Mino', tag: 'KR1' });
  assert.strictEqual(first(i, 'send')[1].files.length, 1);
  assert.deepStrictEqual(i.calls.map(c => c[0]), ['update', 'send', 'deleteReply']);
  assert.ok(textOf(first(i, 'update')[1]).includes('<:Val:1510933698349109268>'), '발로란트 검색 중에는 발로란트 로고 이모지');
  assert.ok(textOf(first(i, 'send')[1]).includes('사진을 눌러 확대해서 볼 수 있어요'), '결과 카드 푸터(발로란트)');
  assert.ok(textOf(first(i, 'send')[1]).includes('요청자 : 닉네임1'), '발로란트 푸터에도 요청자');
  assert.strictEqual(lookups.valTabs[0], 'all', '처음에는 전체 탭');
  assert.deepStrictEqual(idsOf(first(i, 'send')[1]), ['all', 'comp', 'unrated', 'swift', 'spike', 'tdm', 'dm'].map(t => `record:q:val:${t}:Mino#KR1`), '모드 탭 버튼 7개(두 줄)');

  // 채널에 이미지를 못 올리면 선택 카드로 돌아와 안내(삭제 안 함)
  ({ handlers } = setup({ linked }));
  i = fakeInteraction({ customId: 'record:lol:me', channel: { send: async () => { throw new Error('Missing Permissions'); } } });
  await handlers.handleRecordButton(i);
  assert.ok(!first(i, 'deleteReply'));
  assert.ok(textOf(first(i, 'editReply')[1]).includes('올리지 못'));
  ({ handlers, lookups } = setup({ linked }));

  // (e) 큐 탭: 같은 메시지를 새 이미지로 바꾼다
  i = fakeInteraction({ customId: 'record:q:lol:solo:PUUID-1' });
  await handlers.handleRecordButton(i);
  // 누르는 순간: 눌린 탭을 파랗게 표시하고 버튼을 잠근 같은 카드(옛 그림 유지)로 바로 바꾼 뒤, 새 그림으로 교체
  const pendingLol = first(i, 'update')[1];
  assert.strictEqual(i.calls[0][0], 'update', '맨 먼저 화면을 바꾼다');
  assert.ok(textOf(pendingLol).includes('attachment://record.png') && pendingLol.attachments === undefined, '옛 그림은 그대로 둔다');
  assert.ok(tabButtons(pendingLol, 'lol').every(([, , locked]) => locked), '기다리는 동안 버튼은 잠김');
  assert.ok(textOf(pendingLol).includes('<a:rec2_loading:ID_rec2_loading> 솔랭 전적을 찾는 중이에요<a:rec2_dots:ID_rec2_dots>') && !textOf(pendingLol).includes('사진을 눌러'), '기다리는 동안에는 확대 안내 대신 찾는 중');
  assert.strictEqual(tabButtons(pendingLol, 'lol').find(([t]) => t === 'solo')[1], 1, '누른 탭이 파랗게');
  assert.ok(tabButtons(first(i, 'editReply')[1], 'lol').every(([, , locked]) => !locked), '새 그림이 오면 버튼이 다시 켜짐');
  const [, edited] = first(i, 'editReply');
  assert.ok(textOf(edited).includes('사진을 눌러 확대') && !textOf(edited).includes('찾는 중'), '새 그림이 오면 확대 안내로 돌아옴');
  assert.strictEqual(edited.files.length, 1);
  assert.strictEqual(lookups.lol.at(-1)[1], 'solo');
  assert.strictEqual(lookups.lol.at(-1)[0].puuid, 'PUUID-1');

  // [닉네임으로 검색] → 모달(입력칸 5개 = 디스코드 한도, 모두 선택)
  i = fakeInteraction({ customId: 'record:find' });
  await handlers.handleRecordButton(i);
  const fmodal = first(i, 'showModal')[1].toJSON();
  assert.strictEqual(fmodal.custom_id, 'record:find_modal');
  const fields = fmodal.components; // 칸 5개만(로고 줄 없음)
  assert.deepStrictEqual(fields.map(f => f.component.custom_id), ['lol', 'valorant', 'ow', 'er', 'maple']);
  assert.ok(fields.every(f => f.type === 18 && f.component.required === false && !f.component.label));
  assert.deepStrictEqual(fields.map(f => f.label.split(' (')[0]), ['롤 Riot ID', '발로란트 Riot ID', '오버워치 배틀태그', '이터널 리턴 닉네임', '메이플 캐릭터 닉네임']);
  assert.ok(fields.every(f => f.label.length <= 45), '디스코드 한도 45자');
  // 제출: 채운 게임만 puuid 없이 이름으로 조회해 채널에 올린다
  ({ handlers, lookups } = setup({ linked }));
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { lol: 'Mino#KR1' } });
  await handlers.handleRecordModal(i);
  assert.deepStrictEqual(lookups.lol[0][0], { name: 'Mino', tag: 'KR1' });
  assert.strictEqual(lookups.val.length, 0);
  assert.strictEqual(first(i, 'send')[1].files.length, 1);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('검색 중'), '모달 제출 뒤에도 검색 중 안내');
  assert.ok(textOf(first(i, 'editReply')[1]).includes('<:Lol:1510933684750913626>'), '닉네임 검색 중에도 게임 이모지');
  assert.ok(first(i, 'deleteReply'), '이미지를 올린 뒤 안내 메시지는 삭제');
  // 둘 다 채우면 둘 다, 형식이 틀리거나 둘 다 비면 안내(조회 없음)
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { lol: 'Mino#KR1', valorant: 'Mino#KR1' } });
  await handlers.handleRecordModal(i);
  assert.strictEqual(lookups.lol.length, 2); assert.strictEqual(lookups.val.length >= 1, true);
  const sends = i.calls.filter(c => c[0] === 'send');
  assert.strictEqual(sends.length, 2);
  assert.ok(idsOf(sends[1][1]).every(id => id.startsWith('record:q:val:')), '발로란트 결과에도 모드 탭');
  const before = lookups.lol.length;
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: {} });
  await handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('하나 이상'));
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { lol: 'nohash' } });
  await handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('이름#태그'));
  assert.strictEqual(lookups.lol.length, before);
  // 조회 실패는 나에게만 보이는 문구
  ({ handlers } = setup({ lolResult: { ok: false, message: '그 닉네임의 계정을 찾을 수 없어요.' } }));
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { lol: 'Mino#KR1' } });
  await handlers.handleRecordModal(i);
  assert.ok(!first(i, 'send'));
  assert.ok(!first(i, 'deleteReply'));
  assert.ok(textOf(i.calls.filter(c => c[0] === 'editReply').at(-1)[1]).includes('찾을 수 없'));

  // 발로란트 모드 탭: 같은 메시지를 그 모드의 이미지로 바꾼다(customId 의 이름#태그로 조회)
  ({ handlers, lookups } = setup({ linked }));
  i = fakeInteraction({ customId: 'record:q:val:comp:Mino#KR1' });
  await handlers.handleRecordButton(i);
  const pendingVal = first(i, 'update')[1];
  assert.strictEqual(i.calls[0][0], 'update', '맨 먼저 화면을 바꾼다');
  assert.ok(tabButtons(pendingVal, 'val').length === 7 && tabButtons(pendingVal, 'val').every(([, , locked]) => locked));
  assert.strictEqual(tabButtons(pendingVal, 'val').find(([t]) => t === 'comp')[1], 1, '누른 탭이 파랗게');
  assert.deepStrictEqual(lookups.val.at(-1), { name: 'Mino', tag: 'KR1' });
  assert.strictEqual(lookups.valTabs.at(-1), 'comp');
  assert.deepStrictEqual(rowSizes(first(i, 'editReply')[1]), [['all', 'comp', 'unrated', 'swift'], ['spike', 'tdm', 'dm']], '발로란트 탭 두 줄(전체·경쟁전·일반전·신속 플레이 / 스파이크·팀 데스·데스매치)');
  const valEdited = first(i, 'editReply')[1];
  assert.strictEqual(valEdited.files.length, 1);
  const tabStyles = [];
  (function walk(x) { if (x?.custom_id?.startsWith('record:q:val:')) tabStyles.push([x.custom_id.split(':')[3], x.style]); (x?.components ?? []).forEach(walk); })({ components: valEdited.components.map(json) });
  assert.deepStrictEqual(tabStyles.map(t => t[0]), ['all', 'comp', 'unrated', 'swift', 'spike', 'tdm', 'dm']);
  assert.strictEqual(tabStyles.find(t => t[0] === 'comp')[1], 1, '현재 탭은 파란 버튼(Primary)');
  const tabEmoji = [];
  (function walk(x) { if (x?.custom_id?.startsWith('record:q:val:')) tabEmoji.push(x.emoji); (x?.components ?? []).forEach(walk); })({ components: valEdited.components.map(json) });
  assert.strictEqual(tabEmoji.length, 7); assert.ok(tabEmoji.every(e => e && (e.id || e.name)), '발로란트 탭마다 이모지');
  assert.strictEqual(tabEmoji[0].id, '1510933698349109268', '전체 탭은 발로란트 로고');
  assert.strictEqual(tabStyles.find(t => t[0] === 'all')[1], 2);
  // 조회가 실패하면 잠근 버튼을 다시 풀고 오류를 안내한다
  ({ handlers } = setup({ linked, valResult: { ok: false, message: '요청이 몰려 있어요.' } }));
  i = fakeInteraction({ customId: 'record:q:val:comp:Mino#KR1' });
  await handlers.handleRecordButton(i);
  assert.ok(tabButtons(first(i, 'editReply')[1], 'val').every(([, , locked]) => !locked), '실패하면 버튼이 다시 켜진다');
  assert.ok(textOf(first(i, 'editReply')[1]).includes('사진을 눌러') && !textOf(first(i, 'editReply')[1]).includes('찾는 중'), '실패해도 확대 안내로 돌아온다');
  assert.ok(textOf(first(i, 'followUp')[1]).includes('요청이 몰려'));
  ({ handlers, lookups } = setup({ linked }));
  // 이름에 : 가 들어 있어도 이름#태그를 그대로 읽는다
  i = fakeInteraction({ customId: 'record:q:val:dm:O:O#1116' });
  await handlers.handleRecordButton(i);
  assert.deepStrictEqual(lookups.val.at(-1), { name: 'O:O', tag: '1116' });

  // 요청자 이름: 서버 별명 → 계정 표시 이름 → 아이디 순, 마크다운 기호는 그대로 보이게 막는다
  const nameOf = async user => { const x = fakeInteraction({ customId: 'record:lol:me', ...user }); await setup({ linked }).handlers.handleRecordButton(x); return textOf(first(x, 'send')[1]); };
  assert.ok((await nameOf({ member: null, user: { id: 'U1', username: 'user1', globalName: '표시이름' } })).includes('요청자 : 표시이름'));
  assert.ok((await nameOf({ member: null, user: { id: 'U1', username: 'user1', globalName: null } })).includes('요청자 : user1'));
  const escaped = await nameOf({ member: { displayName: 'a_b*c' } });
  assert.ok(!escaped.includes('요청자 : a_b*c') && escaped.includes('a'), '마크다운 기호는 이스케이프');
  // 탭을 바꿔도 요청자 푸터는 그대로, 누르는 즉시 보이는 카드에도 있다
  i = fakeInteraction({ customId: 'record:q:lol:solo:PUUID-1' });
  await setup({ linked }).handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'update')[1]).includes('요청자 : 닉네임1') && textOf(first(i, 'editReply')[1]).includes('요청자 : 닉네임1'));

  // 전적 이미지 밑의 탭 버튼은 그 이미지를 띄운 사람만 누를 수 있다
  const own = setup({ linked });
  i = fakeInteraction({ customId: 'record:lol:me', user: { id: 'U1' } });
  await own.handlers.handleRecordButton(i);
  assert.strictEqual(own.owners.get('MSG'), 'U1', '이미지를 올릴 때 요청한 사람을 기억한다');
  i = fakeInteraction({ customId: 'record:q:lol:solo:PUUID-1', user: { id: 'U2' }, message: { id: 'MSG' } });
  await own.handlers.handleRecordButton(i);
  const denied = first(i, 'reply')[1];
  assert.ok(textOf(denied).includes('<@U1>') && isEph(denied), '다른 사람에게는 주인을 알려 주는 안내만(나에게만 보임)');
  assert.ok(!first(i, 'update') && !first(i, 'editReply') && own.lookups.lol.length === 1, '조회도 그림 교체도 하지 않는다');
  i = fakeInteraction({ customId: 'record:q:val:comp:Mino#KR1', user: { id: 'U2' }, message: { id: 'MSG' } });
  await own.handlers.handleRecordButton(i);
  assert.ok(first(i, 'reply') && !first(i, 'update') && own.lookups.val.length === 0, '발로란트 탭 버튼도 같다');
  i = fakeInteraction({ customId: 'record:q:lol:solo:PUUID-1', user: { id: 'U1' }, message: { id: 'MSG' } });
  await own.handlers.handleRecordButton(i);
  assert.ok(first(i, 'update'), '주인은 누를 수 있다');
  i = fakeInteraction({ customId: 'record:q:lol:solo:PUUID-1', user: { id: 'U9' }, message: { id: 'OLD' } });
  await own.handlers.handleRecordButton(i);
  assert.ok(first(i, 'update'), '주인을 모르는 옛 메시지는 누구나(기능 도입 전에 올라간 것)');
  // 🔒 잠금 버튼: 요청자·관리자만 켜고 끄고, 풀면 누구나 탭을 바꿀 수 있다
  const i0 = fakeInteraction({ customId: 'record:lol:me', user: { id: 'U1' } });
  await own.handlers.handleRecordButton(i0);
  const msgComponents = first(i0, 'send')[1].components;
  const lockTry = async (user, over = {}) => { const x = fakeInteraction({ customId: 'record:lock', user, message: { id: 'MSG', components: msgComponents }, ...over }); await own.handlers.handleRecordButton(x); return x; };
  i = await lockTry({ id: 'U2' });
  assert.ok(first(i, 'reply') && !first(i, 'update'), '남은 잠금을 못 바꾼다');
  i = await lockTry({ id: 'U2' }, { memberPermissions: { has: p => p === 'Administrator' } });
  const unlocked = JSON.stringify(first(i, 'update')[1].components);
  assert.ok(unlocked.includes('🔓') && !unlocked.includes('🔒') && unlocked.includes('record:q:lol:'), '관리자는 풀 수 있고 탭 줄은 그대로');
  i = fakeInteraction({ customId: 'record:q:lol:solo:PUUID-1', user: { id: 'U2' }, member: { displayName: '관리자님' }, message: { id: 'MSG', components: msgComponents } });
  await own.handlers.handleRecordButton(i);
  assert.ok(first(i, 'update'), '풀리면 누구나 탭을 바꾼다');
  assert.ok(textOf(first(i, 'update')[1]).includes('요청자 : 닉네임1') && !textOf(first(i, 'update')[1]).includes('관리자님') && textOf(first(i, 'editReply')[1]).includes('요청자 : 닉네임1'), '다른 사람(관리자)이 탭을 바꿔도 요청자는 원래 사람 그대로');
  assert.ok(JSON.stringify(first(i, 'update')[1].components).includes('🔓'), '탭을 바꿔도 풀린 상태 유지');
  i = await lockTry({ id: 'U1' });
  assert.ok(JSON.stringify(first(i, 'update')[1].components).includes('🔒'), '요청자는 다시 잠글 수 있다');
  i = fakeInteraction({ customId: 'record:q:lol:solo:PUUID-1', user: { id: 'U2' }, message: { id: 'MSG' } });
  await own.handlers.handleRecordButton(i);
  assert.ok(first(i, 'reply') && !first(i, 'update'), '다시 잠기면 남은 못 누른다');
  const ownFind = setup({ linked });
  i = fakeInteraction({ customId: 'record:find_modal', user: { id: 'U3' }, fieldValues: { lol: 'Mino#KR1' } });
  await ownFind.handlers.handleRecordModal(i);
  assert.strictEqual(ownFind.owners.get('MSG'), 'U3', '닉네임 검색으로 올린 결과도 요청한 사람 것');
  ({ handlers, lookups } = setup({ linked }));

  // [계정 연결] → 모달(입력칸 4개, 모두 선택)
  i = fakeInteraction({ customId: 'record:link' });
  await handlers.handleRecordButton(i);
  const modal = first(i, 'showModal')[1].toJSON();
  assert.strictEqual(modal.custom_id, 'record:link_modal');
  const inputs = modal.components.map(f => f.component);
  assert.ok(inputs.every(x => x.required === false));
  assert.deepStrictEqual(inputs.map(x => x.custom_id), ['lol', 'valorant', 'ow', 'er', 'maple']);

  // 모달 제출: 롤만 유효 → 저장
  let ctx = setup();
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { lol: 'Mino#KR1' } });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(ctx.saved.links, [['U1', { lol: { puuid: 'PUUID-Mino', name: 'Mino', tag: 'KR1' } }]]);
  assert.ok(ctx.saved.saves >= 1);
  assert.ok(first(i, 'deferReply')[0] && textOf(first(i, 'editReply')[1]).includes('연결'));
  const doneText = textOf(first(i, 'editReply')[1]);
  assert.ok(doneText.includes('계정을 연결했어요') && doneText.includes('Mino#KR1'), '연결 성공 카드');
  // 롤 유효 + 발로란트 없는 계정 → 롤은 저장하고 발로란트만 이유를 알린다
  ctx = setup({ verifyVal: async () => { throw new RiotError('not_found', 404); } });
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { lol: 'Mino#KR1', valorant: 'Ghost abc#KR1' } });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(ctx.saved.links, [['U1', { lol: { puuid: 'PUUID-Mino', name: 'Mino', tag: 'KR1' } }]], '하나가 틀려도 확인된 계정은 저장한다');
  assert.strictEqual(ctx.saved.saves, 1);
  const failText = textOf(first(i, 'editReply')[1]);
  assert.ok(failText.includes('일부만 연결했어요') && failText.includes('**롤** · Mino#KR1'), failText);
  assert.ok(failText.includes('발로란트') && failText.includes('찾을 수 없'), failText);
  assert.ok(failText.includes('**발로란트**' + String.fromCharCode(92) + 'n'), '게임 이름 다음에 줄바꿈(카드 JSON 에서는 줄바꿈이 백슬래시 n 으로 보인다): ' + failText);
  // [다시 입력]: 틀린 칸만, 적었던 글자가 그대로 든 모달이 열린다
  assert.deepStrictEqual(idsOf(first(i, 'editReply')[1]), ['record:link:valorant']);
  const again = async (over = {}) => { const x = fakeInteraction({ customId: 'record:link:valorant', ...over }); await ctx.handlers.handleRecordButton(x); return first(x, 'showModal')[1].toJSON(); };
  let retry = await again();
  assert.strictEqual(retry.custom_id, 'record:link_modal:again');
  assert.deepStrictEqual(retry.components.map(f => [f.component.custom_id, f.component.value]), [['valorant', 'Ghost abc#KR1']]);
  retry = await again({ user: { id: 'U2' } });
  assert.deepStrictEqual(retry.components.map(f => [f.component.custom_id, f.component.value]), [['valorant', undefined]], '남이 적은 글자는 보이지 않는다');
  // 그 모달을 내면(없는 칸은 건너뛰고) 새 메시지를 더 만들지 않고 실패 카드가 결과로 바뀐다
  const realFields = values => new ModalSubmitFields(Object.entries(values).map(([customId, value]) => ({ type: 18, component: { type: 4, customId, value } })));
  ctx.saved.links.length = 0;
  i = fakeInteraction({ customId: 'record:link_modal:again', fields: realFields({ valorant: 'Ghost abd#KR1' }) });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(i.calls.map(c => c[0]), ['update', 'editReply']);
  assert.ok(textOf(first(i, 'update')[1]).includes('확인하는 중'));
  assert.ok(textOf(first(i, 'editReply')[1]).includes('연결하지 못했어요') && !ctx.saved.links.length);
  assert.strictEqual((await again()).components[0].component.value, 'Ghost abd#KR1', '또 틀리면 마지막에 적은 글자');
  ctx = setup();
  i = fakeInteraction({ customId: 'record:link_modal:again', fields: realFields({ valorant: 'Ghost abe#KR1' }) });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(ctx.saved.links, [['U1', { valorant: { name: 'Ghost abe', tag: 'KR1', region: 'kr' } }]]);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('계정을 연결했어요') && !idsOf(first(i, 'editReply')[1]).length);
  // 둘 다 빔 / 형식 오류
  ctx = setup();
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: {} });
  await ctx.handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('하나 이상'));
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { lol: 'nohash' } });
  await ctx.handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('이름#태그'));
  assert.deepStrictEqual(ctx.saved.links, []);
  assert.strictEqual(ctx.saved.saves, 0, '저장할 것이 없으면 저장하지 않는다');
  // 다섯 칸 가운데 형식이 틀린 것·없는 계정이 섞여도 나머지는 저장한다
  ctx = setup({ verifyOw: async () => { throw new OwError('hidden'); } });
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { lol: 'nohash', valorant: 'Mino#KR1', ow: 'runner#1234', er: 'mino', maple: 'mino' } });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(Object.keys(ctx.saved.links[0][1]), ['valorant', 'er', 'maple']);
  assert.deepStrictEqual(idsOf(first(i, 'editReply')[1]), ['record:link:lol,ow']);
  i = fakeInteraction({ customId: 'record:link:lol,ow' });
  await ctx.handlers.handleRecordButton(i);
  assert.deepStrictEqual(first(i, 'showModal')[1].toJSON().components.map(f => [f.component.custom_id, f.component.value]), [['lol', 'nohash'], ['ow', 'runner#1234']]);

  // ── 오버워치: 배틀태그로 연결·조회·검색, 탭 4개 ──
  ctx = setup({ linked: { U1: { ow: { name: '아케이드', tag: '31618' } } } });
  i = fakeInteraction({ customId: 'record:ow:me' });
  await ctx.handlers.handleRecordButton(i);
  assert.deepStrictEqual(i.calls.map(c => c[0]), ['update', 'send', 'deleteReply']);
  assert.ok(textOf(first(i, 'update')[1]).includes('<:Over:1510933569554612324>') && textOf(first(i, 'update')[1]).includes('검색 중'), '오버워치 로고');
  assert.deepStrictEqual(ctx.lookups.ow, [[{ name: '아케이드', tag: '31618' }, 'all']]);
  assert.deepStrictEqual(rowSizes(first(i, 'send')[1]), [['all', 'comp', 'quick', 'season']]);
  assert.deepStrictEqual(idsOf(first(i, 'send')[1]), ['all', 'comp', 'quick', 'season'].map(t => `record:q:ow:${t}:아케이드#31618`));
  i = fakeInteraction({ customId: 'record:q:ow:season:아케이드#31618' });
  await ctx.handlers.handleRecordButton(i);
  assert.deepStrictEqual(ctx.lookups.ow.at(-1), [{ name: '아케이드', tag: '31618' }, 'season']);
  // 못 찾은 계정은 "닉네임을 바꿨다면" 이 아니라 공개 설정 안내를 그대로 보여 준다
  ctx = setup({ linked: { U1: { ow: { name: 'Hide', tag: '1234' } } }, owResult: { ok: false, kind: 'hidden', message: owErrorMessage(new OwError('hidden')) } });
  i = fakeInteraction({ customId: 'record:ow:me' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('비공개') && textOf(first(i, 'editReply')[1]).includes('소셜'));
  // 계정 연결: 실제로 적힌 배틀태그로 저장, 비공개면 저장하지 않고 이유를 알린다. 형식이 틀리면 배틀태그 안내
  ctx = setup();
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { ow: 'runner#1234' } });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(ctx.saved.links, [['U1', { ow: { name: 'RUNNER', tag: '1234' } }]]);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('RUNNER#1234'));
  ctx = setup({ verifyOw: async () => { throw new OwError('hidden'); } });
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { ow: 'runner#1234' } });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(ctx.saved.links, []); assert.ok(textOf(first(i, 'editReply')[1]).includes('비공개'));
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { ow: 'runner#KR1' } });
  await ctx.handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('배틀태그') && ctx.lookups.ow.length === 0);

  // ── 이터널 리턴: 닉네임만으로(#태그 없음) 연결·조회·검색, 탭 8개(모드 4 + 이터널 리턴 화면 4) ──
  const erLinked = { U1: { er: { name: '윤 수:팬' } } };
  ctx = setup({ linked: erLinked });
  i = fakeInteraction({ customId: 'record:er:me' });
  await ctx.handlers.handleRecordButton(i);
  assert.deepStrictEqual(i.calls.map(c => c[0]), ['update', 'send', 'deleteReply']);
  assert.ok(textOf(first(i, 'update')[1]).includes('이터널 리턴') && textOf(first(i, 'update')[1]).includes('검색 중'));
  assert.deepStrictEqual(ctx.lookups.er, [[{ name: '윤 수:팬' }, 'all']]);
  const erSent = first(i, 'send')[1];
  assert.deepStrictEqual(rowSizes(erSent), [['all', 'rank', 'normal', 'cobalt'], ['season', 'chars', 'duo', 'time']]);
  assert.deepStrictEqual(idsOf(erSent), ['all', 'rank', 'normal', 'cobalt', 'season', 'chars', 'duo', 'time'].map(t => `record:q:er:${t}:윤 수:팬`));
  assert.ok(json(erSent.components[0]).components[0].accessory.custom_id === 'record:lock', '잠금 버튼도 같다');
  assert.ok(`record:q:er:season:${'가'.repeat(20)}`.length <= 100);
  // 탭: 같은 메시지를 바꾼다. 닉네임에 : 가 있어도 그대로 읽고, 남은 잠금에 막힌다
  i = fakeInteraction({ customId: 'record:q:er:duo:윤 수:팬' });
  await ctx.handlers.handleRecordButton(i);
  assert.deepStrictEqual(ctx.lookups.er.at(-1), [{ name: '윤 수:팬' }, 'duo']);
  assert.ok(tabButtons(first(i, 'update')[1], 'er').every(([, , locked]) => locked) && tabButtons(first(i, 'editReply')[1], 'er').every(([, , locked]) => !locked));
  assert.strictEqual(tabButtons(first(i, 'editReply')[1], 'er').find(([t]) => t === 'duo')[1], 1);
  i = fakeInteraction({ customId: 'record:q:er:duo:윤 수:팬', user: { id: 'U2' } });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'reply')[1]).includes('요청자만') && ctx.lookups.er.length === 2);
  // 탭 조회 실패: 버튼을 풀고 이터널 리턴 안내
  ctx = setup({ erResult: { ok: false, message: '이터널 리턴 서버가 응답하지 않아요.' } });
  i = fakeInteraction({ customId: 'record:q:er:season:윤수' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(tabButtons(first(i, 'editReply')[1], 'er').every(([, , locked]) => !locked));
  assert.ok(textOf(first(i, 'followUp')[1]).includes('이터널 리턴 전적') && textOf(first(i, 'followUp')[1]).includes('응답하지 않아요'));
  // 연결이 없으면 안내
  i = fakeInteraction({ customId: 'record:er:me' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'reply')[1]).includes('**이터널 리턴** 계정이 연결되지 않았어요') && idsOf(first(i, 'reply')[1])[0] === 'record:link');
  i = fakeInteraction({ customId: 'record:er:u:U9' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'reply')[1]).includes('<@U9>'));
  // 연결해 둔 닉네임을 못 찾으면(닉네임을 바꿈) 다시 연결하라고 알려 준다. 롤처럼 고정 번호로 찾는 게임에는 없다
  ctx = setup({ linked: { ...erLinked, U9: erLinked.U1 }, erResult: { ok: false, kind: 'not_found', message: '그 닉네임을 찾을 수 없어요.' } });
  for (const [customId, want] of [['record:er:me', '다시 연결'], ['record:er:u:U9', '닉네임을 바꿨을 수']]) {
    i = fakeInteraction({ customId });
    await ctx.handlers.handleRecordButton(i);
    assert.ok(textOf(first(i, 'editReply')[1]).includes(want), customId);
  }
  // 계정 연결: 게임에 적힌 닉네임으로 저장하고 다른 게임 연결은 건드리지 않는다
  ctx = setup();
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { er: ' mino ' } });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(ctx.saved.links, [['U1', { er: { name: 'MINO' } }]]);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('**이터널 리턴** · MINO'));
  // 없는 닉네임이어도 같이 적은 롤은 저장한다. #태그를 붙이면 형식 안내
  ctx = setup({ verifyEr: async () => { throw new ErError('not_found', 404); } });
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { lol: 'Mino#KR1', er: 'ghost' } });
  await ctx.handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('그 닉네임을 찾을 수 없어요'));
  assert.deepStrictEqual(Object.keys(ctx.saved.links[0][1]), ['lol']);
  for (const customId of ['record:link_modal', 'record:find_modal']) {
    ctx = setup();
    i = fakeInteraction({ customId, fieldValues: { er: 'Mino#KR1' } });
    await ctx.handlers.handleRecordModal(i);
    assert.ok(textOf(first(i, 'editReply')[1]).includes('#태그 없이') && !ctx.saved.links.length && !ctx.lookups.er.length, customId);
  }
  // 닉네임으로 검색: 세 게임을 한 번에
  ctx = setup();
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { lol: 'Mino#KR1', valorant: 'Mino#KR1', er: '윤수' } });
  await ctx.handlers.handleRecordModal(i);
  assert.strictEqual(i.calls.filter(c => c[0] === 'send').length, 3);
  assert.deepStrictEqual(ctx.lookups.er, [[{ name: '윤수' }, 'all']]);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('이터널 리턴 윤수'));
  assert.ok(command.data.toJSON().description.includes('이터널 리턴'));

  // ── 메이플: 캐릭터 닉네임으로 연결·조회·검색. 탭이 없고 그래서 자물쇠도 없다 ──
  const mapleLinked = { U1: { maple: { name: '단풍잎수집가' } }, U9: { maple: { name: '부캐하나' } } };
  ctx = setup({ linked: mapleLinked });
  i = fakeInteraction({ customId: 'record:maple:me' });
  await ctx.handlers.handleRecordButton(i);
  assert.deepStrictEqual(ctx.lookups.maple, [{ name: '단풍잎수집가' }], '캐릭터가 하나면 바로');
  assert.ok(first(i, 'deleteReply') && !ctx.lookups.lists.length);
  const mapleSent = first(i, 'send')[1];
  assert.deepStrictEqual(idsOf(mapleSent), []);
  assert.ok(!textOf(mapleSent).includes('record:lock') && textOf(mapleSent).includes('요청자 : 닉네임1'));
  // 캐릭터가 여럿이면 그림과 번호 버튼으로 고른다(나에게만 보이는 카드에서)
  const people = ['단풍잎수집가', '둘', '셋', '넷', '다섯', '여섯'].map(name => ({ name, level: 260, job: '비숍' }));
  ctx = setup({ linked: mapleLinked, people });
  i = fakeInteraction({ customId: 'record:maple:u:U9' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(!first(i, 'send') && !ctx.lookups.maple.length, '고르기 전에는 올리지 않는다');
  const pick = first(i, 'editReply')[1];
  assert.deepStrictEqual(ctx.lookups.lists, [[people.map(p => p.name), '별명_U9']]);
  assert.deepStrictEqual(idsOf(pick), [...people.map(p => `record:char:${p.name}`), 'record:home']);
  assert.ok(textOf(pick).includes('"1. 단풍잎수집가"') && textOf(pick).includes('"6. 여섯"') && textOf(pick).includes('attachment://characters.png') && pick.files.length === 1);
  i = fakeInteraction({ customId: 'record:char:여섯' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'update')[1]).includes('검색 중') && !first(i, 'update')[1].attachments.length, '고르기 그림은 사라진다');
  assert.deepStrictEqual(ctx.lookups.maple, [{ name: '여섯' }]);
  assert.ok(first(i, 'send') && first(i, 'deleteReply'));
  // 고르기 그림을 못 그려도 버튼에 이름이 있어 고를 수 있다
  ctx = setup({ linked: mapleLinked, people, noList: true });
  i = fakeInteraction({ customId: 'record:maple:me' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(idsOf(first(i, 'editReply')[1]).length === 7 && !first(i, 'editReply')[1].files && !textOf(first(i, 'editReply')[1]).includes('attachment://'));
  // 닉네임을 바꿔 못 찾으면 다시 연결하라고 하고 선택 카드로 돌아온다
  ctx = setup({ linked: mapleLinked, mapleResult: { ok: false, kind: 'not_found', message: '없음' } });
  i = fakeInteraction({ customId: 'record:maple:me' });
  await ctx.handlers.handleRecordButton(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('다시 연결해 주세요') && idsOf(first(i, 'editReply')[1]).includes('record:maple:me'));
  // 연결: 게임에 적힌 대로 저장. 없는 캐릭터·빈칸이나 기호가 든 닉네임은 저장하지 않는다
  ctx = setup();
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { maple: ' mino ' } });
  await ctx.handlers.handleRecordModal(i);
  assert.deepStrictEqual(ctx.saved.links, [['U1', { maple: { name: 'MINO' } }]]);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('<:rec2_maple:ID_rec2_maple> **메이플** · MINO'), '보내 준 버섯 이모지');
  ctx = setup({ verifyMaple: async () => { throw new MapleError('not_found', 400); } });
  i = fakeInteraction({ customId: 'record:link_modal', fieldValues: { maple: 'ghost' } });
  await ctx.handlers.handleRecordModal(i);
  assert.ok(textOf(first(i, 'editReply')[1]).includes('그 캐릭터를 찾을 수 없어요') && !ctx.saved.links.length);
  for (const bad of ['Mino#KR1', '두 단어', 'abcdefghijklm']) {
    i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { maple: bad } });
    await ctx.handlers.handleRecordModal(i);
    assert.ok(textOf(first(i, 'editReply')[1]).includes('빈칸 없이') && !ctx.lookups.maple.length, bad);
  }
  i = fakeInteraction({ customId: 'record:find_modal', fieldValues: { maple: '단풍잎수집가' } });
  await ctx.handlers.handleRecordModal(i);
  assert.ok(first(i, 'send') && !ctx.lookups.lists.length, '닉네임으로 검색은 적은 캐릭터를 바로 보여 준다');
  assert.ok(command.data.toJSON().description.includes('메이플') && command.data.toJSON().description.length <= 100);

  // 실제 연결: 이터널 리턴 이름표(dak.gg)를 받는 요청에는 시간 제한이 있다(상대가 응답하지 않아도 "검색 중"에 머물지 않게)
  const { fetch: realFetch } = global, { error, warn } = console, signals = [];
  global.fetch = async (url, opt) => { if (String(url).includes('dakgg')) signals.push(opt?.signal); throw new Error('접속 안 함'); };
  console.error = () => {};
  await new Promise(done => { console.warn = done; require(path.join(root, 'handlers', '전적', 'index.js')).warmUpRecordSearch(); });
  Object.assign(console, { error, warn }); global.fetch = realFetch;
  assert.ok(signals.length === 2 && signals.every(x => x instanceof AbortSignal), `${signals.length}번 중 시간 제한 없음 ${signals.filter(x => !x).length}번`);
  // 안내 문구는 한 줄이 카드 폭을 넘지 않게 문장마다 줄을 나눈다(넘치면 단어 중간에서 끊긴다). 한글 1, 영문·공백·기호 0.5
  const lineWidth = l => [...l.replace(/\*\*|`/g, '')].reduce((n, c) => n + (/[ㄱ-힣]/.test(c) ? 1 : 0.5), 0);
  const { riotErrorMessage } = require(path.join(root, 'handlers', '전적', '리오트.js'));
  const { erErrorMessage } = require(path.join(root, 'handlers', '전적', '이리API.js'));
  const notices = ['not_found', 'denied', 'rate', 'unavailable', 'no_key', 'no_roster', 'hidden', 'no_data', 'closed', 'preparing'].flatMap(kind => [riotErrorMessage, erErrorMessage, owErrorMessage, mapleErrorMessage].map(f => f({ kind })));
  const source = ['index.js', '대결.js', '대결규칙.js'].map(f => require('fs').readFileSync(path.join(root, 'handlers', '전적', f), 'utf8')).join('\n');
  for (const m of source.matchAll(/'([^'\n]*[가-힣][^'\n]*요\.)'/g)) notices.push(m[1].replace(/\\n/g, '\n'));
  assert.ok(notices.length > 30);
  for (const line of notices.flatMap(t => t.split('\n'))) assert.ok(lineWidth(line) <= 30, `한 줄이 너무 김(${lineWidth(line)}): ${line}`);

  console.log('/전적 흐름 테스트 통과');
})().catch(err => { console.error(err); process.exit(1); });
