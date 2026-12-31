// 전적/index.js — /전적 명령의 상호작용: 나에게만 보이는 선택창([롤] [발로란트] [오버워치] [이터널 리턴] [계정 연결]) → 채널에 공개되는 전적 이미지.
// 본서버 공개 여부·쓸 수 있는 채널은 config.js 의 RECORD_SEARCH_TEST_ONLY · RECORD_SEARCH_CHANNEL_IDS 가 정한다. 외부 서비스는 createRecordHandlers 로 주입해서 테스트한다.
//
// 게임마다 다른 것(이름·색·탭·닉네임 형식)은 아래 GAMES 표에 모아 두고, 흐름은 한 벌만 둔다. 게임을 더할 때는 표에 한 칸을 더한다.
//
// customId 규칙(100자 이하):
//   record:lol:<대상>   record:val:<대상>   record:er:<대상>   record:ow:<대상>   — 대상: me | u:<디스코드 유저 id> (none 은 멤버를 고르기 전의 회색 버튼)
//   record:pick         — 다른 사람 전적의 멤버 선택 메뉴
//   record:link / record:link_modal — 계정 연결 모달 열기 / 제출
//   record:find / record:find_modal — 닉네임으로 검색 모달 열기 / 제출
//   record:vs / record:vs_pick — 전적 비교 카드 열기 / 비교할 멤버 고르기, record:vs:<게임>:<왼쪽 유저 id>:<오른쪽 유저 id> — 비교 이미지 올리기
//   record:home         — 처음 선택 카드로
//   record:q:<lol|val|er|ow>:<탭>:<조회 키> — 이미지의 탭. 조회 키는 롤 puuid, 발로란트·오버워치 이름#태그, 이터널 리턴 닉네임
const path = require('path');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, UserSelectMenuBuilder, ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, AttachmentBuilder, MessageFlags,
} = require('discord.js');
const accounts = require('./계정');
const { parseRiotId } = accounts;
const { createLimiter } = require('./요청대기열');
const { createRiotClient, RiotError, riotErrorMessage } = require('./리오트');
const { createMatchStore } = require('./경기저장');
const { createStatic } = require('./정적데이터');
const { createLolService } = require('./롤');
const { createValorantService } = require('./발로');
const { createErService, ER_TABS } = require('./이리');
const { createErClient, ErError, erErrorMessage } = require('./이리API');
const { createOwService, OW_TABS } = require('./오버');
const { createOwClient, parseBattleTag, OwError, owErrorMessage } = require('./오버API');
const { fetchValorant } = require('./헨릭');
const { recordEmoji, movingEmoji } = require('./이모지');
const { createOwnerStore } = require('./소유자');
const { buildCompare, addArt } = require('./비교');
const { playMs } = require('./비교연출');
const painter = require('../공통/그림일꾼');
const { warmLolRender } = require('./롤그림');
const { warmValorantRender } = require('./발로그림');
const { warmErRender } = require('./이리그림');
const { warmOwRender } = require('./오버그림');
const { card, payload, menu } = require('../공통/카드');
const { RECORD_SEARCH_CHANNEL_IDS, ADMIN_IDS } = require('../../config');

const EPHEMERAL = MessageFlags.Ephemeral;
const QUEUE_TABS = [['all', '전체'], ['solo', '솔랭'], ['flex', '자랭'], ['normal', '일반'], ['aram', '칼바람'], ['arena', '아레나']];
// 탭 버튼 줄 배치(한 줄 최대 5개): 롤은 랭크 / 모드 3+3, 발로란트는 4+3, 이터널 리턴은 모드 4 + 전용 화면 4, 오버워치는 한 줄
const QUEUE_ROWS = [['all', 'solo', 'flex'], ['normal', 'aram', 'arena']];
const VAL_ROWS = [['all', 'comp', 'unrated', 'swift'], ['spike', 'tdm', 'dm']];
const ER_ROWS = [['all', 'rank', 'normal', 'cobalt'], ['season', 'chars', 'duo', 'time']];
const OW_ROWS = [['all', 'comp', 'quick', 'season']];
const VAL_TABS = [['all', '전체'], ['comp', '경쟁전'], ['unrated', '일반전'], ['swift', '신속 플레이'], ['spike', '스파이크 돌격'], ['tdm', '팀 데스매치'], ['dm', '데스매치']];
// 탭 버튼 이모지: 발로란트는 게임 모드 로고(앱 이모지, 아직 준비 전이면 기본 이모지). 롤은 큐별 로고가 따로 없어 기본 이모지.
const VAL_TAB_EMOJI = { all: () => EMOJI.valorant, comp: () => recordEmoji('val_rank') ?? '🏆', unrated: () => recordEmoji('val_standard') ?? '🎮', swift: () => recordEmoji('val_swift') ?? '⚡', spike: () => recordEmoji('val_spike') ?? '💣', tdm: () => recordEmoji('val_tdm') ?? '🔫', dm: () => recordEmoji('val_dm') ?? '🎯' };
const QUEUE_TAB_EMOJI = { all: () => EMOJI.lol, solo: () => recordEmoji('lol_solo') ?? '👤', flex: () => recordEmoji('lol_flex') ?? '👥', arena: () => recordEmoji('lol_arena') ?? '⚔️', normal: () => recordEmoji('lol_rift') ?? '🎮', aram: () => recordEmoji('lol_aram') ?? '❄️' };
const ER_TAB_EMOJI = { all: () => recordEmoji('er') ?? '🏝️', rank: () => '🏆', normal: () => '🎮', cobalt: () => '⚔️', season: () => '📈', chars: () => '🧪', duo: () => '🤝', time: () => '⏱️' };
const OW_TAB_EMOJI = { all: () => EMOJI.overwatch, comp: () => '🏆', quick: () => '🎮', season: () => '📈' };
// 안내 메시지는 전부 카드(제목·부제·본문·버튼)로 보낸다. ephemeral 이면 나에게만 보이고, 모달 응답처럼 이미 대기 중인 메시지를 고칠 때는 false.
const info = ({ color = 'warn', header, sub, lines = [], rows, footer }, ephemeral = true) => payload(card({ color, header, sub, blocks: lines, rows, footer }), { ephemeral });
const notReadyCard = () => info({ color: 'muted', header: '🚧 준비 중이에요', sub: '전적 검색', lines: ['전적 검색은 지금 테스트 서버에서만 쓸 수 있어요.'] });
const wrongChannelCard = () => info({
  header: '📍 이 채널에서는 쓸 수 없어요', sub: '전적 검색',
  lines: ['`/전적`은 아래 채널에서 쓸 수 있어요.', `${RECORD_SEARCH_CHANNEL_IDS.map(id => `<#${id}>`).join('\n')}\n🔊 음성채널 채팅방`],
});
// 안내 카드의 문제 줄: 게임 이름(굵게)을 한 줄로 쓰고 줄을 바꿔 문구를 쓴다(긴 문구가 이름 옆에서 어색하게 꺾이지 않게)
const problemLine = (label, message) => `**${label}**
${message}`;
const ZOOM_FOOTER = '🔍 사진을 눌러 확대해서 볼 수 있어요';
const waitFooter = (game, tab) => `${movingEmoji('loading', '⏳')} ${game.tabs.find(([k]) => k === tab)?.[1] ?? game.name} 전적을 찾는 중이에요${movingEmoji('dots', '...')}`; // 탭을 누르고 새 그림을 기다리는 동안
const { escapeMarkdown } = require('discord.js');
// 결과 카드 맨 위 줄: 요청자(작은 글씨). 이 줄 밑에 구분선을 긋고 이미지를 둔다(이미지 블록의 divider: true).
const requesterLine = requester => `-# 요청자 : ${requester}`;
// 요청자 이름: 서버 별명 → 계정 표시 이름 → 아이디. 이름 속 마크다운 기호(*, _ 등)는 그대로 보이게 막는다.
const requesterOf = i => escapeMarkdown(String(i.member?.displayName ?? i.user?.globalName ?? i.user?.username ?? '알 수 없음'));
// 🔒 잠금 버튼(요청자 줄 오른쪽). 잠그면 요청자와 관리자만 탭 버튼을 누를 수 있다. 기본은 잠금이고, 푼 카드만 owners 에 기억한다.
const LOCK_ID = 'record:lock';
const lockButton = locked => new ButtonBuilder().setCustomId(LOCK_ID).setEmoji(locked ? '🔒' : '🔓').setStyle(locked ? ButtonStyle.Danger : ButtonStyle.Secondary);
// 기본은 잠금 상태다. 요청자·관리자가 풀면 owners 에 'U<메시지 id>' 가 남는다.
const unlockKey = messageId => `U${messageId}`;
const isAdmin = i => ADMIN_IDS.includes(i.user.id) || !!i.memberPermissions?.has('Administrator');
// 메시지 카드(JSON)에서 잠금 버튼만 새 모양으로 바꾼다(탭 줄·그림은 그대로 둔다).
function withLockButton(node, button) {
  if (Array.isArray(node)) return node.map(n => withLockButton(n, button));
  if (!node || typeof node !== 'object') return node;
  if (node.custom_id === LOCK_ID) return button;
  const out = {};
  for (const [k, v] of Object.entries(node)) out[k] = withLockButton(v, button);
  return out;
}
// 앱 이모지(개발자 포털에 올려 둔 롤·발로란트·오버워치 로고)
const EMOJI = { lol: { id: '1510933684750913626', name: 'Lol' }, valorant: { id: '1510933698349109268', name: 'Val' }, overwatch: { id: '1510933569554612324', name: 'Over' } };

const ER_NAME_MAX = 20;
// 이터널 리턴 닉네임: #태그가 없다. 틀리면 null.
function parseErName(text) {
  const name = String(text ?? '').trim();
  return name && name.length <= ER_NAME_MAX && !name.includes('#') ? { name } : null;
}
const riotIdText = a => `${a.name}#${a.tag}`;
const riotInput = { nameLabel: 'Riot ID', placeholder: '이름#태그 (예: Mino#KR1)', max: 30, parse: parseRiotId, hint: '이름#태그 형식으로 적어 주세요. (예: Mino#KR1)', show: riotIdText };

// 게임 표. id: 연결 정보·입력칸 이름, code: customId 에 쓰는 이름, tabs[0] 이 처음 보여 줄 탭.
// tabKey: 탭 버튼에 담을 조회 키(결과 → 글자), fromKey: 그 글자로 다시 조회할 대상, linked: 확인된 계정에서 저장할 값.
const GAMES = [
  { id: 'lol', code: 'lol', name: '롤', color: 0x3b82f6, style: ButtonStyle.Primary, emoji: () => EMOJI.lol, tabs: QUEUE_TABS, rows: QUEUE_ROWS, tabEmoji: QUEUE_TAB_EMOJI,
    ...riotInput, target: a => ({ name: a.name, tag: a.tag, puuid: a.puuid }), tabKey: res => res.puuid, fromKey: puuid => ({ puuid }), linked: a => ({ puuid: a.puuid, name: a.name, tag: a.tag }) },
  { id: 'valorant', code: 'val', name: '발로란트', color: 0xff4655, style: ButtonStyle.Danger, emoji: () => EMOJI.valorant, tabs: VAL_TABS, rows: VAL_ROWS, tabEmoji: VAL_TAB_EMOJI,
    ...riotInput, target: a => ({ name: a.name, tag: a.tag }), tabKey: res => res.id, fromKey: parseRiotId, linked: a => a },
  { id: 'ow', code: 'ow', name: '오버워치', color: 0xf99e1a, style: ButtonStyle.Success, emoji: () => EMOJI.overwatch, tabs: OW_TABS, rows: OW_ROWS, tabEmoji: OW_TAB_EMOJI,
    nameLabel: '배틀태그', placeholder: '이름#숫자 (예: Mino#31234)', max: 24, parse: parseBattleTag, hint: '배틀태그를 이름#숫자 형식으로 적어 주세요. (예: Mino#31234)', show: riotIdText,
    target: a => ({ name: a.name, tag: a.tag }), tabKey: res => res.id, fromKey: parseBattleTag, linked: a => ({ name: a.name, tag: a.tag }) },
  { id: 'er', code: 'er', name: '이터널 리턴', color: 0x2ea6e0, style: ButtonStyle.Secondary, emoji: () => recordEmoji('er') ?? { name: '🏝️' }, tabs: ER_TABS, rows: ER_ROWS, tabEmoji: ER_TAB_EMOJI,
    nameLabel: '닉네임', placeholder: '게임 안 닉네임 (#태그 없이)', max: ER_NAME_MAX, parse: parseErName, hint: '게임 안 닉네임만 #태그 없이 적어 주세요.', show: a => a.name,
    target: a => ({ name: a.name }), tabKey: res => res.id, fromKey: name => (name ? { name } : null), linked: a => ({ name: a.name }) },
];
const GAME_NAMES = GAMES.map(g => g.name).join(' · ');
const gameTag = game => { const e = game.emoji(); return e.id ? `<:${e.name}:${e.id}>` : e.name; }; // 게임 로고 이모지 글자
const verifyErrorText = err => (err instanceof RiotError ? riotErrorMessage(err) : err instanceof ErError ? erErrorMessage(err) : err instanceof OwError ? owErrorMessage(err) : '확인하지 못했어요. 잠시 후 다시 해 주세요.');

// 탭을 바꿀 때 요청자 이름: 눌러서 바꾸는 사람(관리자 등)이 아니라 처음 요청한 사람이다.
// 요청자를 기록해 뒀으면 그 사람의 현재 서버 별명(이미 다른 이름으로 바뀐 카드도 이때 바로잡힌다), 아니면 카드에 적힌 이름, 그것도 못 읽으면 누른 사람.
// 이 함수는 owners 에 접근하므로 createRecordHandlers 안에서 쓴다(아래 requesterOfCard).
function nameOnCard(i) {
  const find = node => {
    if (Array.isArray(node)) { for (const n of node) { const r = find(n); if (r) return r; } return null; }
    if (!node || typeof node !== 'object') return null;
    if (node.type === 10 && String(node.content).startsWith('-# 요청자 : ')) return String(node.content).slice('-# 요청자 : '.length);
    return find(Object.values(node));
  };
  try { return find((i.message?.components ?? []).map(c => c.toJSON())); } catch { return null; }
}

// 전적 이미지 한 장(또는 그림을 못 그릴 때 글자)을 카드 메시지로 만든다. row 는 카드 안에 들어갈 버튼 줄.
function resultPayload(res, game, row, requester, locked = true) {
  const rows = [].concat(row ?? []); // 탭 버튼 줄(여러 줄일 수 있다)
  if (!res.png) return payload(card({ color: game.color, blocks: [res.text], rows }));
  return { ...payload(card({ color: game.color, top: requesterLine(requester), topButton: lockButton(locked), blocks: [{ image: 'attachment://record.png', divider: true }], footer: ZOOM_FOOTER, rows })), files: [new AttachmentBuilder(res.png, { name: 'record.png' })] };
}

// 전적 비교의 움직이는 그림을 선명한 그림으로 바꾸는 때: 받기 시작하는 시간 + 크기에 따른 받는 시간 + 재생 시간. 마지막 장면이 그 그림과 같아서 조금 늦어도 티가 나지 않는다.
const SPIN_LOAD_MS = 1000, SPIN_BYTES_PER_MS = 1500;

function createRecordHandlers({ compare = view => painter.paint('compare', view), compareSpin = view => painter.paint('compareSpin', view), wait = ms => new Promise(done => setTimeout(done, ms)), owners, canUse, canUseHere, getLinked, setLinked, save, lol, valorant, er, ow, verifyLol, verifyValorant, verifyEr, verifyOw }) {
  const services = { lol, valorant, er, ow };
  const verifiers = { lol: verifyLol, valorant: verifyValorant, er: verifyEr, ow: verifyOw }; // 입력한 계정 → 확인된 계정(없으면 오류)
  // 쓸 수 없는 곳이면 안내 카드, 쓸 수 있으면 null(서버 한정 → 채널 제한 순서)
  const blockedCard = i => (!canUse(i.guildId) ? notReadyCard() : !canUseHere(i.guildId, i.channelId) ? wrongChannelCard() : null);
  async function requesterOfCard(i) {
    const ownerId = owners.get(i.message?.id);
    if (ownerId && ownerId !== i.user?.id) {
      try {
        const m = await i.guild?.members.fetch(ownerId);
        if (m) return escapeMarkdown(String(m.displayName ?? m.user?.globalName ?? m.user?.username));
      } catch { /* 나간 사람 등은 카드에 적힌 이름 */ }
    }
    return ownerId === i.user?.id ? requesterOf(i) : (nameOnCard(i) ?? requesterOf(i));
  }
  const button = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  // 탭 버튼들을 정해 둔 줄 배치(game.rows)대로 만든다. 조회 키(key)를 customId 에 담는다. 결과 이미지가 있을 때만 붙는다.
  const tabRow = (game, key, current, locked = false) => game.rows.map(keys => new ActionRowBuilder().addComponents(keys.map(t =>
    button(`record:q:${game.code}:${t}:${key}`, game.tabs.find(([k]) => k === t)[1], t === current ? ButtonStyle.Primary : ButtonStyle.Secondary).setEmoji(game.tabEmoji[t]()).setDisabled(locked))));
  // 탭을 누른 직후 곧바로 보여 주는 카드: 옛 그림은 그대로(attachments 를 건드리지 않음) 두고 눌린 탭만 파랗게, 버튼은 잠근다. 새 그림이 오면 교체된다.
  const pendingCard = (game, rows, requester, locked = true, footer = ZOOM_FOOTER) => payload(card({ color: game.color, top: requesterLine(requester), topButton: lockButton(locked), blocks: [{ image: 'attachment://record.png', divider: true }], footer, rows }), { keepAttachments: true });
  const firstTab = game => game.tabs[0][0];
  const tabsFor = (game, res) => (!res.ok || !res.png ? null : tabRow(game, game.tabKey(res), firstTab(game)));

  // 선택 카드 한 장: 구분선으로 "내 전적 / 다른 사람 전적"을 나눈다. pickedId 가 있으면 그 멤버용 버튼이 켜진다.
  function selectCard(pickedId, ephemeral, note) {
    const rowOf = (...items) => new ActionRowBuilder().addComponents(...items);
    const mine = rowOf(...GAMES.map(g => button(`record:${g.code}:me`, g.name, g.style).setEmoji(g.emoji())));
    const link = rowOf(button('record:link', '계정 연결').setEmoji('🔗'), button('record:vs', '전적 비교').setEmoji('⚔️'));
    const pick = new UserSelectMenuBuilder().setCustomId('record:pick').setPlaceholder('👤 멤버를 골라 주세요').setMinValues(1).setMaxValues(1);
    if (pickedId) pick.setDefaultUsers(pickedId);
    const others = rowOf(...GAMES.map(g => button(`record:${g.code}:${pickedId ? `u:${pickedId}` : 'none'}`, g.name, g.style).setEmoji(g.emoji()).setDisabled(!pickedId)));
    const find = rowOf(button('record:find', '닉네임으로 검색').setEmoji('🔍'));
    return payload(card({
      color: note ? 'warn' : 'info', header: '🔍 전적 검색', sub: GAME_NAMES,
      blocks: [note ? `### ⚠️ 조회하지 못했어요\n${note}` : null, '### 🙋 내 전적', { rows: [mine, link] }, '### 👥 다른 사람 전적', { rows: [rowOf(pick), others, find] }],
    }), { ephemeral });
  }

  // /전적 → 나에게만 보이는 선택 카드
  async function startRecordCommand(interaction) {
    const blocked = blockedCard(interaction);
    if (blocked) return interaction.reply(blocked);
    return interaction.reply(selectCard(null, true));
  }

  // 멤버 선택 메뉴: 같은 카드를 그 멤버용 버튼이 켜진 모습으로 바꾼다
  async function handleRecordSelect(interaction) {
    const blocked = blockedCard(interaction);
    if (blocked) return interaction.reply(blocked);
    if (interaction.customId === 'record:vs_pick') return interaction.update(compareCard(pairOf(interaction.values, interaction.user.id)));
    return interaction.update(selectCard(interaction.values[0], false));
  }

  // ── 전적 비교 ── 한 명을 고르면 나와, 두 명을 고르면 그 둘을 견준다.
  const pairOf = (ids, me) => (ids.length === 2 ? ids : ids[0] === me ? null : [me, ids[0]]);
  // pair: [왼쪽, 오른쪽] 유저 id. undefined 는 아직 안 고름, null 은 나 혼자를 고름
  function compareCard(pair, note) {
    const rowOf = (...items) => new ActionRowBuilder().addComponents(...items);
    const pick = new UserSelectMenuBuilder().setCustomId('record:vs_pick').setPlaceholder('👥 비교할 멤버를 골라 주세요 (최대 2명)').setMinValues(1).setMaxValues(2);
    if (pair) pick.setDefaultUsers(...pair);
    const linked = g => pair?.every(id => getLinked(id)?.[g.id]);
    const games = rowOf(...GAMES.map(g => button(`record:vs:${g.code}:${pair ? pair.join(':') : 'none'}`, g.name, g.style).setEmoji(g.emoji()).setDisabled(!linked(g))));
    const guide = pair === null ? '나 말고 다른 멤버를 골라 주세요.' : !pair ? '한 명을 고르면 **나와**, 두 명을 고르면 **그 둘을** 비교해요.'
      : `### <@${pair[0]}>  vs  <@${pair[1]}>\n${GAMES.some(linked) ? '비교할 게임을 눌러 주세요.\n두 사람 모두 연결한 게임만 켜져요.' : '두 사람이 함께 연결해 둔 게임이 없어요.\n각자 **계정 연결**을 먼저 해 주세요.'}`;
    return payload(card({
      color: note || pair === null ? 'warn' : 'info', header: '⚔️ 전적 비교', sub: GAME_NAMES,
      blocks: [note ? `### ⚠️ 비교하지 못했어요\n${note}` : null, guide, { rows: [rowOf(pick), games, rowOf(button('record:home', '돌아가기').setEmoji('↩️'))] }],
    }));
  }
  async function runCompare(interaction, game, pair) {
    const again = note => interaction.editReply(compareCard(pair, note));
    const targets = pair.map(id => getLinked(id)?.[game.id]);
    const missing = pair.filter((_, i) => !targets[i]); // 버튼을 띄워 둔 사이에 연결이 풀린 경우
    if (missing.length) return interaction.update(compareCard(pair, `<@${missing[0]}>님의 **${game.name}** 계정이 연결돼 있지 않아요.`));
    await interaction.update(payload(card({ color: 'info', header: `${gameTag(game)} 전적 비교 중...`, sub: `${game.name} · 잠시만 기다려 주세요`, blocks: [`<@${pair[0]}>  vs  <@${pair[1]}>`] })));
    const found = await Promise.all(targets.map(t => services[game.id].lookup(game.target(t), firstTab(game))));
    const bad = found.findIndex(res => !res.ok);
    if (bad >= 0) return again(`<@${pair[bad]}>님: ${found[bad].kind === 'not_found' ? renamedMessage(false) : found[bad].message}`);
    const view = buildCompare(game.id, found[0].view, found[1].view);
    if (view.empty !== undefined) return again(`<@${pair[view.empty]}>님은 비교할 **${game.name}** 기록이 없어요.`);
    await addArt(view, services[game.id].art);
    const noSpin = err => { console.error('전적 비교 연출을 못 그려 멈춘 그림만 올립니다:', err?.message ?? err); return null; };
    const [png, gif] = await Promise.all([compare(view), compareSpin(view).catch(noSpin)]);
    if (!png) return again('그림을 만들지 못했어요. 잠시 후 다시 해 주세요.');
    const shot = (file, name) => ({
      ...payload(card({ color: game.color, top: requesterLine(requesterOf(interaction)), blocks: [{ image: `attachment://${name}`, divider: true }], footer: ZOOM_FOOTER })),
      files: [new AttachmentBuilder(file, { name })],
    });
    let sent;
    try {
      sent = await interaction.channel.send(gif ? shot(gif, 'compare.gif') : shot(png, 'compare.png'));
    } catch (err) {
      console.error('전적 비교 이미지를 올리지 못함:', err);
      return again('이미지를 올리지 못했어요.\n봇이 이 채널에 파일을 올릴 수 있는지 확인해 주세요.');
    }
    await interaction.deleteReply().catch(() => {});
    if (!gif) return;
    // 다 재생되면 선명한 그림으로 바꾼다. 나중에 보는 사람은 기다리지 않고 결과를 바로 본다
    await wait(SPIN_LOAD_MS + gif.length / SPIN_BYTES_PER_MS + playMs(view));
    await sent.edit(shot(png, 'compare.png')).catch(err => console.error('전적 비교 그림을 바꾸지 못해 움직이는 그림의 마지막 장면을 남깁니다:', err?.message ?? err));
  }

  // 대상 키(me | u:<id>) → 조회할 계정. 연결이 없으면 target 이 null.
  // own("내 계정을 연결하세요" 안내를 쓸지)은 내 전적 버튼(me)일 때만 참이다. '다른 사람 전적'에서 멤버를 골랐다면 그게 나 자신이어도 "그 사람" 안내를 쓴다(고른 사람 전적을 보려던 것이라 뜬금없이 내 연결을 권하면 어색하다).
  function resolveTarget(key, userId, game) {
    const ownerId = key.startsWith('u:') ? key.slice(2) : userId;
    const acc = getLinked(ownerId)?.[game.id];
    const own = key === 'me';
    if (!acc) return { target: null, own, ownerId };
    return { target: game.target(acc), own };
  }

  // 누른 선택 카드를 바로 이 카드로 바꿔서(버튼이 없어 중복으로 누를 수 없다) 조회하는 동안 기다리게 한다.
  const searchingCard = game => payload(card({ color: 'info', header: `${gameTag(game)} 전적 검색 중...`, sub: `${game.name} · 잠시만 기다려 주세요` }));

  // 결과 이미지(또는 글자)를 채널에 올린다. 성공이면 null, 실패하면 안내 문구를 돌려준다.
  async function upload(interaction, res, game, row) {
    if (!res.ok) return res.message;
    try {
      const sent = await interaction.channel.send(resultPayload(res, game, row, requesterOf(interaction)));
      if (sent?.id) owners.set(sent.id, interaction.user.id); // 이 이미지의 잠금 버튼·탭 버튼 권한 기준(요청자)
      return null;
    } catch (err) {
      console.error('전적 이미지를 올리지 못함:', err);
      return '이미지를 올리지 못했어요.\n봇이 이 채널에 파일을 올릴 수 있는지 확인해 주세요.';
    }
  }

  // 닉네임만 저장하는 게임은 닉네임을 바꾸면 연결이 끊긴다. "다시 확인해 주세요"만으로는 알 수 없어 할 일을 알려 준다.
  const renamedMessage = own => (own ? '연결해 둔 닉네임을 찾을 수 없어요.\n닉네임을 바꿨다면 **계정 연결**로 다시 연결해 주세요.' : '이 멤버가 연결해 둔 닉네임을 찾을 수 없어요.\n닉네임을 바꿨을 수 있어요.');

  async function handleRecordButton(interaction) {
    const blocked = blockedCard(interaction);
    if (blocked) return interaction.reply(blocked);
    const parts = interaction.customId.split(':');
    const action = parts[1];

    if (action === 'link' || action === 'find') {
      const [title, skip] = action === 'link' ? ['게임 계정 연결', '연결 안 함'] : ['닉네임으로 전적 검색', '조회 안 함'];
      return interaction.showModal(new ModalBuilder().setCustomId(`record:${action}_modal`).setTitle(title)
        .addLabelComponents(GAMES.map(g => new LabelBuilder().setLabel(`${g.name} ${g.nameLabel} (비워두면 ${skip})`).setTextInputComponent(
          new TextInputBuilder().setCustomId(g.id).setStyle(TextInputStyle.Short).setPlaceholder(g.placeholder).setRequired(false).setMaxLength(g.max)))));
    }

    if (action === 'home') return interaction.update(selectCard(null, false));
    if (action === 'vs') {
      const vsGame = GAMES.find(g => g.code === parts[2]);
      return vsGame ? runCompare(interaction, vsGame, parts.slice(3)) : interaction.update(compareCard());
    }

    // 🔒 잠금 버튼: 요청자와 관리자만 켜고 끌 수 있다(주인을 모르는 옛 메시지는 관리자만). 같은 카드의 버튼 모양만 바꾼다.
    if (action === 'lock') {
      const msgId = interaction.message?.id;
      const owner = owners.get(msgId);
      if (!(owner === interaction.user.id || isAdmin(interaction))) {
        return interaction.reply(info({ header: '🙅 요청자와 관리자만 잠글 수 있어요', sub: '전적 검색', lines: [owner ? `이 전적은 <@${owner}>님이 요청했어요.` : '이 메시지는 주인을 알 수 없어요.', '내 전적은 `/전적`으로 직접 조회해 보세요.'] }));
      }
      const nowLocked = !!owners.get(unlockKey(msgId)); // 풀려 있었으면 잠그고, 잠겨 있었으면 푼다
      if (nowLocked) owners.del(unlockKey(msgId)); else owners.set(unlockKey(msgId), '1');
      const components = withLockButton(interaction.message.components.map(c => c.toJSON()), lockButton(nowLocked).toJSON());
      return interaction.update({ components });
    }

    if (action === 'q') { // 이미지의 탭 버튼: 잠겨 있으면(기본) 요청자와 관리자만 누를 수 있다(주인을 모르는 옛 메시지는 누구나)
      const owner = owners.get(interaction.message?.id);
      const locked = !owners.get(unlockKey(interaction.message?.id));
      const requester = await requesterOfCard(interaction);
      if (owner && locked && owner !== interaction.user.id && !isAdmin(interaction)) {
        return interaction.reply(info({ header: '🙅 요청자만 조작할 수 있어요', sub: '전적 검색', lines: [`이 전적은 <@${owner}>님이 요청했어요.`, '내 전적은 `/전적`으로 직접 조회해 보세요.'] }));
      }
      // 이미지의 탭 버튼: 누르는 즉시 눌린 탭을 표시하고, 새 이미지가 준비되면 같은 메시지를 교체한다
      const game = GAMES.find(g => g.code === parts[2]);
      const tab = parts[3], key = parts.slice(4).join(':'); // 닉네임에 : 가 들어 있을 수 있다
      const target = game?.fromKey(key);
      const failed = message => info({ color: 'err', header: '❌ 전적을 불러오지 못했어요', sub: `${game?.name ?? ''} 전적`.trim(), lines: [message] });
      if (!target) return interaction.reply(failed('닉네임을 읽지 못했어요.'));
      await interaction.update(pendingCard(game, tabRow(game, key, tab, true), requester, locked, waitFooter(game, tab)));
      const res = await services[game.id].lookup(target, tab);
      if (!res.ok) { // 실패하면 잠근 버튼을 풀고 오류를 안내한다
        await interaction.editReply(pendingCard(game, tabRow(game, key, null), requester, locked));
        return interaction.followUp(failed(res.message));
      }
      return interaction.editReply(resultPayload(res, game, tabRow(game, game.tabKey(res) ?? key, tab), requester, locked)); // 첨부를 비우고 새 그림으로 바꾼다
    }

    const game = GAMES.find(g => g.code === action);
    if (game) {
      const { name } = game;
      const { target, own, ownerId } = resolveTarget(parts.slice(2).join(':'), interaction.user.id, game);
      if (!target) {
        return interaction.reply(own
          ? info({ header: '🔗 계정 연결이 필요해요', sub: `${name} 전적`, lines: [`아직 **${name}** 계정이 연결되지 않았어요.`, '연결해 두면 이름을 입력하지 않아도 바로 조회할 수 있어요.'], rows: [new ActionRowBuilder().addComponents(button('record:link', '계정 연결', ButtonStyle.Primary).setEmoji('🔗'))] })
          : info({ header: '🙅 연결된 계정이 없어요', sub: `${name} 전적`, lines: [`<@${ownerId}>님은 아직 **${name}** 계정을 연결하지 않았어요.`, '닉네임을 알고 있다면 직접 찾아볼 수 있어요.'], rows: [new ActionRowBuilder().addComponents(button('record:find', '닉네임으로 검색').setEmoji('🔍'))] }));
      }
      await interaction.update(searchingCard(game));
      const res = await services[game.id].lookup(target, firstTab(game));
      const problem = res.kind === 'not_found' ? renamedMessage(own) : await upload(interaction, res, game, tabsFor(game, res));
      if (problem) return interaction.editReply(selectCard(null, false, problem)); // 선택 카드로 돌아와 다시 고를 수 있게
      return interaction.deleteReply().catch(() => {}); // 이미지가 올라갔으니 선택 카드는 지운다
    }
  }

  // 모달에 적은 것 중 채운 칸만: [{ game, id }] (형식이 틀리면 id 가 null)
  const readInputs = interaction => GAMES.map(game => ({ game, text: interaction.fields.getTextInputValue(game.id).trim() })).filter(x => x.text).map(({ game, text }) => ({ game, id: game.parse(text) }));
  const hintLines = inputs => inputs.filter(x => !x.id).map(x => problemLine(x.game.name, x.game.hint));

  // 닉네임으로 검색 모달 제출: 채운 게임의 전적을 이름으로 조회해 채널에 올린다(연결 불필요).
  async function handleFind(interaction) {
    const inputs = readInputs(interaction);
    if (!inputs.length) return interaction.editReply(info({ header: '✏️ 입력이 필요해요', sub: '닉네임으로 검색', lines: ['조회할 게임을 하나 이상 입력해 주세요.'] }, false));
    const problems = hintLines(inputs);
    if (problems.length) return interaction.editReply(info({ header: '✏️ 형식을 확인해 주세요', sub: '닉네임으로 검색', lines: problems }, false));
    await interaction.editReply(payload(card({ color: 'info', header: `${inputs.map(x => gameTag(x.game)).join(' ')} 전적 검색 중...`, sub: `${inputs.map(({ game, id }) => `${game.name} ${game.show(id)}`).join(' · ')} · 잠시만 기다려 주세요` })));
    for (const { game, id } of inputs) {
      const res = await services[game.id].lookup(id, firstTab(game));
      const problem = await upload(interaction, res, game, tabsFor(game, res));
      if (problem) problems.push(problemLine(game.name, problem));
    }
    if (problems.length) return interaction.editReply(info({ color: 'err', header: '❌ 전적을 불러오지 못했어요', sub: '닉네임으로 검색', lines: problems }, false));
    return interaction.deleteReply().catch(() => {}); // 올라갔으니 안내 메시지는 지운다
  }

  // 계정 연결 모달 제출: 입력한 계정이 실제로 있는지 확인하고, 하나라도 틀리면 아무것도 저장하지 않는다.
  async function handleRecordModal(interaction) {
    const blocked = blockedCard(interaction);
    if (blocked) return interaction.reply(blocked);
    await interaction.deferReply({ flags: EPHEMERAL });
    if (interaction.customId === 'record:find_modal') return handleFind(interaction);
    const inputs = readInputs(interaction);
    if (!inputs.length) return interaction.editReply(info({ header: '✏️ 입력이 필요해요', sub: '계정 연결', lines: ['연결할 게임을 하나 이상 입력해 주세요.'] }, false));
    const results = await Promise.all(inputs.map(async ({ game, id }) => {
      if (!id) return { game, error: problemLine(game.name, game.hint) };
      try {
        return { game, account: await verifiers[game.id](id.name, id.tag) };
      } catch (err) {
        return { game, error: problemLine(game.name, verifyErrorText(err)) };
      }
    }));
    const problems = results.map(x => x.error).filter(Boolean);
    if (problems.length) return interaction.editReply(info({ color: 'err', header: '❌ 연결하지 않았어요', sub: '계정 연결', lines: problems, footer: '입력한 계정이 모두 확인돼야 연결돼요' }, false));
    setLinked(interaction.user.id, Object.fromEntries(results.map(({ game, account }) => [game.id, game.linked(account)])));
    save();
    const lines = results.map(({ game, account }) => `${gameTag(game)} **${game.name}** · ${game.show(account)}`);
    return interaction.editReply(info({ color: 'ok', header: '✅ 계정을 연결했어요', sub: '계정 연결', lines, footer: '이제 /전적에서 이름 없이 바로 볼 수 있어요' }, false));
  }

  return { startRecordCommand, handleRecordSelect, handleRecordButton, handleRecordModal };
}

// ── 실제 연결(처음 쓸 때 만든다) ───────────────────────────────────────────
const OWNERS_PATH = path.join(__dirname, '..', '..', 'DB', 'riot-owners.json');
const MATCHES_PATH = path.join(__dirname, '..', '..', 'DB', 'riot-matches.json');
const ICON_DIR = path.join(__dirname, '..', '..', 'assets', '전적');
const FETCH_TIMEOUT_MS = 15_000;
let live = null;

function getLive() {
  if (live) return live;
  const riotKey = process.env.RIOT_API_KEY ?? '';
  const henrikKey = process.env.HENRIK_API_KEY ?? '';
  const riot = createRiotClient({ key: riotKey, limiter: createLimiter() });
  const store = createMatchStore({ file: MATCHES_PATH });
  const owners = createOwnerStore({ file: OWNERS_PATH });
  // 상대 서버가 응답하지 않으면 "검색 중"에 머물지 않게 끊는다
  const get = async url => { const r = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }); if (!r.ok) throw new Error(`${url} ${r.status}`); return r; };
  const fetchJson = async url => (await get(url)).json();
  const statics = createStatic({
    fetchJson,
    fetchBuffer: async url => Buffer.from(await (await get(url)).arrayBuffer()),
    dir: ICON_DIR,
  });
  const lol = createLolService({ riot, store, statics, render: view => painter.paint('lol', view) });
  const valorant = createValorantService({ key: henrikKey, statics, render: view => painter.paint('valorant', view) });
  // 이터널 리턴 공식 API 는 롤과 한도가 따로라 대기열도 따로 둔다(1초 5회).
  const erApi = createErClient({ key: process.env.ER_API_KEY ?? '', limiter: createLimiter({ perSecond: 5, perWindow: 600 }) });
  const er = createErService({ client: erApi, statics, fetchJson, render: view => painter.paint('er', view) });
  // 오버워치는 약속된 한도가 없는 주소라 넉넉히 띄워 부른다(1초 4회).
  const ow = createOwService({ client: createOwClient({ limiter: createLimiter({ perSecond: 4, perWindow: 120 }) }), statics, fetchJson, render: view => painter.paint('ow', view) });
  live = {
    store, owners, lol, valorant, er, ow,
    handlers: createRecordHandlers({
      owners,
      canUse: accounts.canUseRecordSearch, canUseHere: accounts.canUseRecordChannel, getLinked: accounts.getLinked, setLinked: accounts.setLinked, save: accounts.saveRecordAccounts,
      lol, valorant, er, ow,
      verifyLol: lol.verify,
      verifyEr: er.verify,
      verifyOw: ow.verify,
      verifyValorant: async (name, tag) => { await fetchValorant({ name, tag, key: henrikKey }); return { name, tag }; },
    }),
  };
  return live;
}

function loadRecordSearch() {
  accounts.loadRecordAccounts();
  getLive().store.load();
  getLive().owners.load();
}

function saveRecordSearch() {
  accounts.saveRecordAccounts();
  if (live) { live.store.save(); live.owners.save(); }
}

// 봇이 켜진 뒤 한가할 때 미리 데운다(레이드 그림과 같은 방식): 그림 엔진·글자 모양은 잘게 나눠 한 조각씩, 정적 데이터는 네트워크로.
// 첫 /전적이 느리지 않게 하는 것이 목적이라 실패해도 조용히 넘어간다.
function warmUpRecordSearch() {
  const startedAt = Date.now();
  const steps = painter.running() ? [] : [() => warmLolRender(), () => warmValorantRender(), () => warmErRender(), () => warmOwRender()];
  const next = () => {
    const step = steps.shift();
    if (!step) {
      Promise.allSettled([getLive().lol.warm(), getLive().valorant.warm(), getLive().er.warm(), getLive().ow.warm()]).then(() => console.warn(`🎨 전적 그림·정적 데이터 미리 데우기 완료 — ${Date.now() - startedAt}ms`));
      return;
    }
    try { step(); } catch (err) { console.error('전적 그림 미리 데우기 실패(첫 조회가 조금 느릴 수 있음):', err); }
    setImmediate(next);
  };
  setImmediate(next);
}

module.exports = {
  createRecordHandlers, loadRecordSearch, saveRecordSearch, warmUpRecordSearch,
  startRecordCommand: i => getLive().handlers.startRecordCommand(i),
  handleRecordButton: i => getLive().handlers.handleRecordButton(i),
  handleRecordSelect: i => getLive().handlers.handleRecordSelect(i),
  handleRecordModal: i => getLive().handlers.handleRecordModal(i),
};
