const {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} = require('discord.js');

const { ADMIN_IDS, autoEndAt, disarmAutoEnd, clearNotifyTimer, deleteMentionMessage, announceMatchCompletionXp, getCancelledDeletions, getMatchRecoveries, MATCH_RECOVERY_LIMIT, addMatchRecovery, saveNow } = require('../매치/공용');
// 끝말잇기/틱택토/레벨/랭킹은 이 채널(놀이터)에서만 사용 가능.
const { PLAYGROUND_CHANNEL_ID, RECRUIT_CHANNEL_ID, isTestGuild, REALM_OPEN } = require('../../config');
const { card, payload, menu, footerSide, COLORS, notice: quick } = require('../공통/카드');
const { buildRealmPanelPayload } = require('../../forms/마크');
const { rememberRecruitPanel } = require('./최신화');
const { backRow: adminBackRow } = require('./홈');
const { buildCobblemonPanelPayload, rememberCobblemonPanel } = require('../../forms/코블몬');

// /패널 실행 시 뜨는 선택 메뉴에서 고를 수 있는 패널 등록표. 각 항목이 버튼 하나('form:publish:<종류>')가 된다.
// (예전엔 게임모집 패널은 /패널, 신청서 패널은 /신청서로 따로 게시했다 — 버튼 커스텀ID는 그대로 유지해
//  이미 열려 있던 /신청서 메뉴도 동작한다.) 새 신청서는 forms/ 아래에 폼 모듈을 만들고 여기 한 줄만 추가.
// - build:  현재 채널에 보낼 패널 payload를 만드는 함수 (interaction을 받는다)
// - posted: (선택) 게시된 메시지를 받아 나중에 고칠 수 있게 기억해 두는 함수
// - done:   게시 후 메뉴 자리에 남길 안내 문구
const PANELS = {
  recruit: {
    label: '게임모집',
    emoji: { name: '🎮' },
    build: (interaction) => buildSetupPanelPayload(interaction),
    posted: rememberRecruitPanel, // 봇이 켜질 때 새 디자인으로 자동 최신화되도록 위치를 기억한다
    done: '🎮 **게임모집 패널을 게시했습니다.**',
  },
  realm: {
    label: '마크',
    emoji: { id: '1544570096859742248' }, // <:MC:...>
    build: (interaction) => buildRealmPanelPayload(interaction.client),
    done: '<:MC:1544570096859742248> **마크 신청 패널을 게시했습니다.**',
  },
  cobblemon: {
    label: '코블몬',
    emoji: { id: '1562830370368528384' }, // <:cobblemon:...>
    build: (interaction) => buildCobblemonPanelPayload(interaction.client),
    posted: rememberCobblemonPanel,
    done: '<:cobblemon:1562830370368528384> **코블몬 신청 패널을 게시했습니다.**',
  },
};

function buildPanelSelectPayload({ withBack = false } = {}) {
  const row = new ActionRowBuilder().addComponents(
    ...Object.entries(PANELS).filter(([type]) => type !== 'realm' || REALM_OPEN).map(([type, panel]) =>
      new ButtonBuilder()
        .setCustomId(`form:publish:${type}`)
        .setLabel(panel.label)
        .setEmoji(panel.emoji)
        .setStyle(ButtonStyle.Success),
    ),
  );

  return menu({ header: '📌 패널 게시', note: '게시할 패널을 선택하세요. 현재 채널에 올라가요.', rows: withBack ? [row, adminBackRow()] : [row], ephemeral: true });
}

// ── 선택 메뉴 버튼('form:publish:<종류>') → 고른 패널을 현재 채널에 게시 ──
async function handlePanelSelectButton(interaction) {
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('<:Barrier:1544331503448625233> **권한이 없습니다.**', { ephemeral: true }));
    return;
  }

  const type = interaction.customId.split(':')[2];
  const panel = PANELS[type];
  if (!panel || (type === 'realm' && !REALM_OPEN)) return; // 닫힌 렐름 패널은 옛 메뉴로도 올리지 않는다

  const message = await interaction.channel.send(panel.build(interaction));
  panel.posted?.(message);
  await interaction.update(quick(panel.done, { rows: [adminBackRow()] }));
}

// 안내 패널의 "명령어 보기" 버튼(index.js)에서 재사용.
const COMMAND_LIST = [
  { name: '/내전', value: '게임 내전을 생성합니다.' },
  { name: '/모집', value: '게임 모집을 생성합니다.' },
  { name: '/불러오기', value: '진행 중인 내전/모집 게시글을 다시 불러옵니다.' },
  { name: '/티어', value: '내 롤·발로란트·오버워치·배그 티어를 확인하고 설정합니다.' },
  { name: '/전적', value: '롤·발로란트·오버워치·이터널 리턴·메이플 전적을 이미지로 보여줍니다. 채팅에서는 전적 대결도 할 수 있습니다.' },
];

// 놀이터 채널에서만 사용 가능한 명령어(PLAYGROUND_CHANNEL_ID). 위 목록과 구분선으로 구역을 나눠 표시한다.
const PLAYGROUND_COMMAND_LIST = [
  { name: '/끝말잇기', value: '끝말잇기 게임을 시작합니다.' },
  { name: '/틱택토', value: '틱택토 게임을 시작합니다.' },
  { name: '/오목', value: '오목 게임을 시작합니다.' },
  { name: '/전적', value: '다른 멤버와 전적 대결을 해서 이기면 XP를 받습니다.' },
  { name: '/레벨', value: '나 또는 다른 유저의 레벨/XP를 확인합니다.' },
  { name: '/랭킹', value: '서버 XP 랭킹을 확인합니다.' },
  { name: '/룰렛', value: 'XP를 걸고 룰렛머신을 돌립니다. (하루 1회)' },
];

function buildCommandListPayload() {
  const line = c => `**\`${c.name}\`**　${c.value}`;
  return payload(card({
    color: COLORS.info,
    header: '📖 명령어 목록',
    blocks: [
      COMMAND_LIST.map(line).join('\n'),
      `### 🎡 놀이터 채널 전용\n${PLAYGROUND_COMMAND_LIST.map(line).join('\n')}`,
    ],
  }), { ephemeral: true });
}

// /패널 최초 게시와 "🔄 새로고침" 버튼(index.js)에서 함께 사용.
function buildSetupPanelPayload(interaction) {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('recruit:내전').setLabel('⚔️ 내전 생성').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('recruit:모집').setLabel('📋 모집 생성').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('recruit:불러오기').setLabel('🔎 불러오기').setStyle(ButtonStyle.Primary),
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('recruit:명령어').setLabel('📖 명령어 보기').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('recruit:DM알림').setLabel('🔔 DM 알림 설정').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('recruit:티어').setLabel('🏅 내 티어 설정').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('recruit:관리').setLabel('⚙️ 관리').setStyle(ButtonStyle.Danger),
  );
  const playgroundRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('🎡 놀이터 바로가기')
      .setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${interaction.guild.id}/${PLAYGROUND_CHANNEL_ID}`),
  );

  const main = card({
    color: COLORS.info,
    header: '게임모집 채널에 오신 걸 환영합니다!',
    sub: '명령어 없이 바로 이용하세요',
    thumb: interaction.client.user.displayAvatarURL(),
    thumbAlt: interaction.client.user.username,
    blocks: [
      '아래 버튼 하나로 내전/모집 생성부터 관리까지\n최소한의 동작으로 끝낼 수 있도록 만들었어요.',
      '> **⚔️ 내전 생성**\n팀 배정까지 포함된 정식 내전 모집을 만들어요.\n\n' +
        '> **📋 모집 생성**\n팀 배정 없는 가벼운 인원 모집을 만들어요.\n\n' +
        '> **🔎 불러오기**\n채팅에 묻힌 내전/모집 게시글을 다시 끌어올려요.\n\n' +
        '> **🏅 내 티어 설정**\n롤·발로란트 등 게임 티어를 저장해 두면 내전 팀 설정에서 밸런스를 맞추기 쉬워요.\n\n' +
        '> **🔔 DM 알림 설정**\n내전/모집 시작·마감 DM 알림을 받을지 직접 정해요. (기본값은 ON)',
      '> **📖 명령어가 궁금하신가요?**\n**명령어 보기** 버튼을 누르면 전체 명령어 목록을 바로 확인할 수 있어요.',
    ],
    footer: '버튼 말고도 해당 채널에서 명령어로도 사용 가능합니다.',
    ...footerSide([row1, row2], /^recruit:관리$/), // 관리자용 ⚙️ 관리는 안내 줄 오른쪽으로
  });

  const playground = card({
    color: COLORS.ok,
    header: '🎡 놀이터 채널 안내',
    blocks: ['**끝말잇기, 틱택토, 오목, 룰렛, 레벨, 랭킹**은 놀이터 채널에서만 이용할 수 있어요.\n아래 버튼으로 바로 이동하세요.'],
    rows: [playgroundRow],
  });

  return payload([main, playground]);
}

// "⚙️ 관리" 버튼(index.js) → 관리자에게만 표시되는 패널 관리 메뉴. 새로고침 등 관리자 전용
// 조작은 패널에 바로 노출하지 않고 이 메뉴 안에 둔다. panelMessageId로 원본 패널 메시지를 지정해
// 어느 패널을 갱신할지 특정한다(채널에 패널이 여러 개 게시돼 있을 수 있으므로). 이 메뉴 내부의
// 모든 상호작용(새로고침/채널 청소/매치 삭제/봇 메시지 삭제)은 'panel:' 프리픽스로 공개 패널 버튼('recruit:')과 구분한다.
// 이 페이로드는 최초 노출(reply)뿐 아니라 update/editReply로도 재사용되는데, 뒤의 둘은 Ephemeral
// flag를 받지 않는다(이미 비공개 메시지라 붙일 필요가 없다). 그래서 flags는 여기 두지 않고 reply 호출부에서만 붙인다.
// panelMessageId 가 'admin' 이면 /관리 홈에서 연 채널 관리 화면이다(원본 패널 메시지가 없으므로 새로고침은 없고, 게시물은 자동으로 최신화된다).
const FROM_ADMIN = 'admin';
function buildAdminMenuPayload(panelMessageId, notice) {
  const fromAdmin = panelMessageId === FROM_ADMIN;
  const btn = (id, label, style) => new ButtonBuilder().setCustomId(`panel:${id}:${panelMessageId}`).setLabel(label).setStyle(style);
  // 기능마다 한 줄: 설명 + 오른쪽에 실행 버튼. 지우는 기능은 빨강, 나머지는 회색으로 구분한다.
  const blocks = [
    notice || null,
    fromAdmin ? null : { text: '### 🔄 새로고침\n-# 안내 패널과 최근 봇 카드들을 최신 코드로 다시 그려요', button: btn('refresh', '새로고침', ButtonStyle.Primary) },
    { text: '### 🧹 게임모집 채널 청소\n-# 게임모집 채널의 유저 메시지를 한꺼번에 지워요(봇 메시지는 그대로) · 어느 채널에서 눌러도 게임모집 채널만 청소해요', button: btn('purge', '청소', ButtonStyle.Danger) },
    { text: '### 🔁 모집 ↔ 내전 변환\n-# 잘못 올린 모집을 내전으로(또는 반대로) 바꿔요 · 참가자·마감 상태는 그대로 유지돼요', button: btn('match_convert', '변환', ButtonStyle.Primary) },
    { text: '### 🗑️ 내전/모집 삭제\n-# 목록에서 골라 지우거나 전부 지워요', button: btn('match_delete', '삭제', ButtonStyle.Danger) },
    { text: `### ♻️ 삭제·취소한 내전/모집 복구\n-# 최근 기록 ${MATCH_RECOVERY_LIMIT}개(자동 삭제 포함)에서 참가자 명단과 함께 되살려요`, button: btn('match_recover', '복구', ButtonStyle.Success) },
  ];
  return menu({
    header: fromAdmin ? '🧹 게임모집 관리' : '⚙️ 패널 관리',
    sub: fromAdmin ? '게임모집 채널 기준' : '새로고침 · 채널 청소 · 삭제',
    blocks,
    rows: fromAdmin ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('admin:home').setLabel('↩️ 메뉴로').setStyle(ButtonStyle.Secondary))] : [],
  });
}

function buildBackRow(panelMessageId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`panel:menu:${panelMessageId}`).setLabel('↩️ 돌아가기').setStyle(ButtonStyle.Secondary),
  );
}

// Discord bulkDelete는 14일 넘은 메시지를 지울 수 없다(filterOld=true로 자동 스킵). 채널 전체가
// 오래된 메시지뿐인 경우 무한정 과거까지 훑지 않도록 페이지 수에도 상한을 둔다.
const BULK_DELETE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MESSAGE_PURGE_MAX_PAGES = 20; // 최대 2000개까지만 훑는다.

async function purgeUserMessages(channel) {
  const cutoff = Date.now() - BULK_DELETE_MAX_AGE_MS;
  let deleted = 0;
  let before;

  for (let page = 0; page < MESSAGE_PURGE_MAX_PAGES; page++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch || batch.size === 0) break;

    const targets = batch.filter(m => !m.author.bot && m.createdTimestamp >= cutoff);
    if (targets.size > 0) {
      const result = await channel.bulkDelete(targets, true).catch(() => null);
      if (result) deleted += result.size;
    }

    const oldest = batch.last();
    if (!oldest || oldest.createdTimestamp < cutoff) break; // 이보다 오래된 메시지는 일괄삭제 불가
    before = oldest.id;
    if (batch.size < 100) break;
  }

  return deleted;
}

// deleteAt(epoch ms) 시점까지 남은 시간을 "약 N시간 M분 후 자동삭제"로 표현한다(1시간
// 미만이면 분만 표시). 내전/모집 마감 후 자동삭제, 취소된 게시글 자동삭제 표시에서 공용으로 쓴다.
function formatTimeLeft(deleteAt) {
  const minutesLeft = Math.max(0, Math.ceil((deleteAt - Date.now()) / (60 * 1000)));
  const hours = Math.floor(minutesLeft / 60);
  const minutes = minutesLeft % 60;
  if (hours > 0 && minutes > 0) return `약 ${hours}시간 ${minutes}분 후 자동삭제`;
  if (hours > 0) return `약 ${hours}시간 후 자동삭제`;
  return `약 ${minutes}분 후 자동삭제`;
}

// 내전/모집 셀렉트 옵션의 상태 문구 — 모집 중이면 그대로, 마감됐다면 자동삭제(autoClose) 켜짐
// 여부에 따라 "🔒 마감됨"만 표시하거나 취소된 게시글과 동일하게 남은 시간까지 함께 보여준다.
function formatMatchStatus(match) {
  if (!match.closed) return '🟢 모집 중';
  if (!match.data?.autoClose || !match.closedAt) return '🔒 마감됨';
  return `🔒 마감됨 · ${formatTimeLeft(autoEndAt(match))}`;
}

// 현재 서버에서 삭제 가능한 항목(진행 중/마감된 내전·모집 + 취소되어 자동삭제 대기 중인 게시글)을
// 모두 모은다. 셀렉트 목록 생성과 "전체 삭제" 양쪽에서 공유한다. 취소된 게시글은 naejeonMatches/
// mojipMatches가 아니라 client.cancelledDeletions에 채널ID·제목만 기록돼 있어(handlers/매치/공용.js 참고)
// 길드 확인을 위해 채널은 조회해야 하고, 구버전 데이터(title 없음)는 채널명으로 대체 표시한다.
async function collectGuildMatchEntries(interaction) {
  const naejeons = interaction.client.naejeonMatches || new Map();
  const mojips   = interaction.client.mojipMatches   || new Map();
  const cancelledDeletions = getCancelledDeletions(interaction.client);

  const entries = [];
  for (const [msgId, match] of naejeons) {
    if (match.guildId !== interaction.guildId) continue;
    entries.push({
      type: 'naejeon', msgId,
      label:       `[내전] ${match.data.title}`.slice(0, 100),
      description: `${match.data.organizer?.displayName ?? '?'} · ${match.data.datetime} · ${formatMatchStatus(match)}`.slice(0, 100),
      confirmText: `"${match.data.title}" 내전`,
    });
  }
  for (const [msgId, match] of mojips) {
    if (match.guildId !== interaction.guildId) continue;
    entries.push({
      type: 'mojip', msgId,
      label:       `[모집] ${match.data.title}`.slice(0, 100),
      description: `${match.data.organizer?.displayName ?? '?'} · ${match.data.datetime} · ${formatMatchStatus(match)}`.slice(0, 100),
      confirmText: `"${match.data.title}" 모집`,
    });
  }
  for (const [msgId, info] of cancelledDeletions) {
    const channel = interaction.client.channels.cache.get(info.channelId)
      || await interaction.client.channels.fetch(info.channelId).catch(() => null);
    if (!channel || channel.guildId !== interaction.guildId) continue;
    entries.push({
      type: 'cancelled', msgId,
      label:       `[취소됨] ${info.title ?? `#${channel.name}`}`.slice(0, 100),
      description: `#${channel.name} · 🔴 취소됨 · ${formatTimeLeft(info.deleteAt)}`.slice(0, 100),
      confirmText: info.title ? `"${info.title}" (취소된 게시글)` : `취소된 게시글 (#${channel.name})`,
    });
  }
  return entries;
}

// 취소 카드 하나를 즉시 삭제한다. 복구 스냅샷은 최근 기록에 그대로 남긴다.
async function deleteCancelledEntry(interaction, msgId) {
  const info = getCancelledDeletions(interaction.client).get(msgId);
  if (!info) return false;

  const channel = interaction.client.channels.cache.get(info.channelId)
    || await interaction.client.channels.fetch(info.channelId).catch(() => null);
  if (!channel || channel.guildId !== interaction.guildId) return false;

  getCancelledDeletions(interaction.client).delete(msgId);
  saveNow(interaction.client);
  const recovery = getMatchRecoveries(interaction.client).get(msgId);
  if (recovery) addMatchRecovery(interaction.client, recovery.type, msgId, info.channelId, recovery.match, Date.now(), 'deleted');
  const message = await channel.messages.fetch(msgId).catch(() => null);
  if (message) await message.delete().catch(() => {});
  return true;
}

// 활성 매치를 삭제할 때도 스냅샷을 먼저 보관해 복구 목록에서 되살릴 수 있게 한다.
async function deleteMatchEntry(interaction, type, msgId) {
  if (type === 'cancelled') return deleteCancelledEntry(interaction, msgId);

  const map   = type === 'naejeon' ? interaction.client.naejeonMatches : interaction.client.mojipMatches;
  const match = map?.get(msgId);
  if (!match || match.guildId !== interaction.guildId) return false;

  const closedAt = match.closedAt;
  disarmAutoEnd(match); // 마감된 매치라면 걸려있던 자동 삭제 타이머를 취소 — 즉시 삭제와 중복 실행되지 않도록.
  clearNotifyTimer(match); // 삭제된 매치는 알림을 보내지 않으므로 남은 예약 타이머를 취소한다.
  await announceMatchCompletionXp(match);
  match.closedAt = closedAt;
  addMatchRecovery(interaction.client, type, msgId, match.message.channelId, match, Date.now(), 'deleted');
  map.delete(msgId);
  saveNow(interaction.client);
  await deleteMentionMessage(interaction.client, match);
  await match.message.delete().catch(() => {});
  return true;
}

// "🗑️ 내전/모집 삭제" 클릭 시 보여줄 셀렉트 메뉴 — 현재 서버의 삭제 가능한 항목을 모두 표시한다.
async function buildMatchDeleteListPayload(interaction, panelMessageId) {
  const entries = await collectGuildMatchEntries(interaction);

  if (entries.length === 0) {
    return menu({ color: 'warn', header: '🗑️ 내전/모집 삭제', note: '⚠️ **삭제할 수 있는 내전/모집이 없습니다.**', rows: [buildBackRow(panelMessageId)] });
  }

  return menu({
    color: 'err',
    header: '🗑️ 내전/모집 삭제',
    note: '삭제할 내전/모집을 선택하거나, 아래에서 전체를 삭제하세요.',
    rows: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`panel:match_delete_select:${panelMessageId}`)
          .setPlaceholder('내전 / 모집 선택...')
          .addOptions(entries.slice(0, 25).map(e => ({ label: e.label, description: e.description, value: `${e.type}:${e.msgId}` }))),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`panel:match_delete_all:${panelMessageId}`).setLabel('🗑️ 전체 삭제').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`panel:menu:${panelMessageId}`).setLabel('↩️ 돌아가기').setStyle(ButtonStyle.Secondary),
      ),
    ],
  });
}

async function buildMatchRecoveryListPayload(interaction, panelMessageId) {
  const recoveries = getMatchRecoveries(interaction.client);
  const deletions = getCancelledDeletions(interaction.client);
  const entries = [];
  for (const [msgId, recovery] of recoveries) {
    const activeMatches = recovery.type === 'naejeon'
      ? interaction.client.naejeonMatches
      : interaction.client.mojipMatches;
    if (activeMatches?.has(msgId)) continue;
    const deletion = deletions.get(msgId);
    const channel = interaction.client.channels.cache.get(recovery.channelId)
      || await interaction.client.channels.fetch(recovery.channelId).catch(() => null);
    if (!channel || channel.guildId !== interaction.guildId) continue;
    const title = recovery.match?.data?.title ?? deletion?.title ?? '제목 없음';
    const label = recovery.type === 'naejeon' ? '내전' : '모집';
    entries.push({ msgId, title, label, channel, recovery, deletion });
  }
  if (entries.length === 0) {
    return menu({ color: 'warn', header: '♻️ 삭제·취소한 내전/모집 복구', note: '⚠️ **최근 삭제·취소 기록이 없습니다.**', rows: [buildBackRow(panelMessageId)] });
  }
  return menu({
    header: '♻️ 삭제·취소한 내전/모집 복구',
    note: `자동 삭제된 글을 포함해 최근 기록 ${MATCH_RECOVERY_LIMIT}개까지 표시됩니다. 복구할 항목을 선택하세요. 참가자 명단도 저장 당시 상태로 돌아옵니다.`,
    rows: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`panel:match_recover_select:${panelMessageId}`)
          .setPlaceholder('삭제·취소된 내전/모집 선택...')
          .addOptions(entries.slice(0, 25).map(e => ({
            label: `[${e.label}] ${e.title}`.slice(0, 100),
            description: `${String(e.recovery.match.data.datetime ?? '').slice(0, 40) || '일시 없음'} · #${e.channel.name} · ${e.recovery.reason === 'auto' ? '자동 삭제됨' : e.recovery.reason === 'deleted' ? '삭제됨' : e.deletion && Date.now() < e.deletion.deleteAt ? `취소됨 · ${formatTimeLeft(e.deletion.deleteAt)}` : '취소됨 · 기록 보관 중'}`.slice(0, 100),
            value: e.msgId,
          }))),
      ),
      buildBackRow(panelMessageId),
    ],
  });
}

// ── 모집 ↔ 내전 변환 ─────────────────────────────────────────────
const CONVERT_LABEL = { naejeon: '내전', mojip: '모집' };

// 변환 가능한 항목: 진행 중/마감된 내전·모집(취소된 게시글은 제외).
async function collectConvertEntries(interaction) {
  const entries = await collectGuildMatchEntries(interaction);
  return entries.filter(e => e.type === 'naejeon' || e.type === 'mojip');
}

function buildMatchConvertListPayload(entries, panelMessageId) {
  if (entries.length === 0) {
    return menu({ color: 'warn', header: '🔁 모집 ↔ 내전 변환', note: '⚠️ **변환할 수 있는 내전/모집이 없습니다.**', rows: [buildBackRow(panelMessageId)] });
  }
  return menu({
    header: '🔁 모집 ↔ 내전 변환',
    note: '변환할 게시글을 선택하세요. 내전은 모집으로, 모집은 내전으로 바뀌어요.',
    rows: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`panel:match_convert_select:${panelMessageId}`)
          .setPlaceholder('내전 / 모집 선택...')
          .addOptions(entries.slice(0, 25).map(e => ({ label: e.label, description: e.description, value: `${e.type}:${e.msgId}` }))),
      ),
      buildBackRow(panelMessageId),
    ],
  });
}

function buildMatchConvertConfirmPayload(panelMessageId, type, msgId, entry) {
  const to = type === 'naejeon' ? 'mojip' : 'naejeon';
  const extra = to === 'naejeon'
    ? '\n-# 이미 마감된 모집이면 내전채팅에 팀 설정 카드도 바로 올라가요.'
    : '\n-# 팀 정보는 사라지고 참가자 명단만 남아요.';
  return menu({
    color: 'warn',
    header: '⚠️ 변환 확인',
    note: `**${entry.confirmText}**을 **${CONVERT_LABEL[to]}**(으)로 변환할까요?${extra}`,
    rows: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`panel:match_convert_confirm:${panelMessageId}:${type}:${msgId}`).setLabel(`✅ ${CONVERT_LABEL[to]}(으)로 변환`).setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`panel:menu:${panelMessageId}`).setLabel('↩️ 취소').setStyle(ButtonStyle.Secondary),
      ),
    ],
  });
}

// 내전 ↔ 모집 변환. 게시글(메시지)은 그대로 두고 버튼·카드만 새 종류로 고치며, 추적 맵·타이머를 옮긴다.
// 반환: 성공 시 { to }, 실패 시 null.
async function convertMatchType(interaction, fromType, msgId) {
  const { buildPublicMessagePayload } = require('../매치/내전');
  const { buildMojipMessagePayload } = require('../매치/모집');
  const { armAutoEnd, armNotifyReminder, saveNow, runCloseHook } = require('../매치/공용');
  const { logAction } = require('../공통/로그');

  const client = interaction.client;
  if (!client.naejeonMatches) client.naejeonMatches = new Map();
  if (!client.mojipMatches) client.mojipMatches = new Map();
  const toType = fromType === 'naejeon' ? 'mojip' : 'naejeon';
  const fromMap = fromType === 'naejeon' ? client.naejeonMatches : client.mojipMatches;
  const toMap = toType === 'naejeon' ? client.naejeonMatches : client.mojipMatches;
  const match = fromMap.get(msgId);
  if (!match || match.guildId !== interaction.guildId) return null;

  const fromLabel = CONVERT_LABEL[fromType];
  const toLabel = CONVERT_LABEL[toType];

  // 옛 종류에 걸린 타이머를 걷고 맵에서 옮긴다(타이머는 맵·라벨을 붙잡고 있어 새 종류로 다시 건다).
  disarmAutoEnd(match);
  clearNotifyTimer(match);
  fromMap.delete(msgId);

  // 기본 제목("롤 모집")이면 새 종류에 맞게 바꾼다. 직접 지은 제목은 그대로 둔다.
  const gameName = match.data.gameInfo?.name;
  if (gameName && match.data.title === `${gameName} ${fromLabel}`) match.data.title = `${gameName} ${toLabel}`;

  if (toType === 'naejeon') {
    match.teams = null;
  } else {
    delete match.teams;
    delete match.board;
    await require('../매치/공용').deleteBoardShortcut(client, match); // 팀 설정 카드가 사라지므로 바로가기도 지운다
  }
  toMap.set(msgId, match);

  // 게시글을 새 종류의 카드·버튼으로 다시 그린다(메시지는 그대로라 ID·위치가 유지된다).
  const build = toType === 'naejeon' ? buildPublicMessagePayload : buildMojipMessagePayload;
  await match.message.edit(build(match)).catch(err => {
    console.error('내전/모집 변환 중 게시글 수정 실패:', err);
  });

  if (match.closed && match.data?.autoClose) {
    const remaining = match.closedAt ? autoEndAt(match) - Date.now() : 0;
    armAutoEnd(toMap, msgId, match, toLabel, Math.max(0, remaining));
  }
  if (match.data?.notifyAt) armNotifyReminder(toMap, msgId, match, toLabel);
  saveNow(client);
  logAction(interaction, '매치 변환', `${fromLabel} '${match.data.title}'(${msgId})을(를) ${toLabel}(으)로 변환`);

  // 이미 마감된 모집을 내전으로 바꾼 경우: 마감 때 했어야 할 내전채팅 팀 설정 카드를 지금 올린다.
  if (toType === 'naejeon' && match.closed) await runCloseHook('내전', msgId, match);
  return { to: toLabel };
}

function buildMatchDeleteConfirmPayload(panelMessageId, type, msgId, confirmText) {
  return menu({
    color: 'warn',
    header: '⚠️ 삭제 확인',
    note: `**${confirmText}**을 삭제하시겠습니까?`,
    rows: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`panel:match_delete_confirm:${panelMessageId}:${type}:${msgId}`).setLabel('✅ 삭제').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`panel:menu:${panelMessageId}`).setLabel('↩️ 취소').setStyle(ButtonStyle.Secondary),
      ),
    ],
  });
}

function buildMatchDeleteAllConfirmPayload(panelMessageId, count) {
  return menu({
    color: 'warn',
    header: '⚠️ 전체 삭제 확인',
    note: `현재 서버의 내전/모집 **${count}건**을 전부 삭제하시겠습니까?`,
    rows: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`panel:match_delete_all_confirm:${panelMessageId}`).setLabel('✅ 전체 삭제').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`panel:menu:${panelMessageId}`).setLabel('↩️ 취소').setStyle(ButtonStyle.Secondary),
      ),
    ],
  });
}

// 메시지 ID 또는 디스코드 메시지 링크에서 { channelId, messageId }를 추출한다.
// channelId가 없으면(순수 ID만 입력) 채널을 특정할 수 없어, 아래 findBotMessage가 서버 전체를 훑는다.
function parseMessageRef(input) {
  const linkMatch = input.match(/channels\/\d+\/(\d+)\/(\d+)/);
  if (linkMatch) return { channelId: linkMatch[1], messageId: linkMatch[2] };
  if (/^\d{17,20}$/.test(input)) return { channelId: null, messageId: input };
  return null;
}

// ref로 메시지를 찾는다.
// - 링크(채널ID 포함): 그 채널에서만 조회
// - 순수 ID: 패널이 있는 현재 채널 → 없으면 이 서버에서 봇이 볼 수 있는 모든 텍스트 채널을 훑는다
//   (메시지 ID는 서버 안에서 유일하므로, 놀이터 등 다른 채널의 봇 메시지도 ID만으로 삭제 가능)
async function findBotMessage(interaction, ref) {
  if (ref.channelId) {
    const ch = await interaction.client.channels.fetch(ref.channelId).catch(() => null);
    return ch?.messages ? ch.messages.fetch(ref.messageId).catch(() => null) : null;
  }

  const here = await interaction.channel?.messages?.fetch(ref.messageId).catch(() => null);
  if (here) return here;

  const guild = interaction.guild;
  if (!guild) return null;
  const channels = await guild.channels.fetch().catch(() => null);
  if (!channels) return null;
  for (const ch of channels.values()) {
    if (!ch || ch.id === interaction.channelId) continue;
    if (typeof ch.isTextBased !== 'function' || !ch.isTextBased() || !ch.viewable) continue;
    const msg = await ch.messages.fetch(ref.messageId).catch(() => null);
    if (msg) return msg;
  }
  return null;
}

// "🤖 봇 메시지 삭제" 클릭 시 뜨는 모달 — ID/링크 하나만 입력받는다.
function buildBotMessageDeleteModal(panelMessageId) {
  return new ModalBuilder()
    .setCustomId(`panel:bot_msg_delete_modal:${panelMessageId}`)
    .setTitle('봇 메시지 삭제')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('message_ref')
          .setLabel('삭제할 메시지 ID 또는 링크')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('다른 채널이면 메시지 링크를 붙여넣으세요')
          .setRequired(true),
      ),
    );
}

module.exports = {
  buildPanelSelectPayload,
  handlePanelSelectButton,
  buildSetupPanelPayload,
  buildCommandListPayload,
  buildAdminMenuPayload,
  buildMatchDeleteConfirmPayload, // 화면 모음·테스트용
};

// ── 관리 메뉴 버튼 처리 ('panel:' 프리픽스) ─────────────────────────
async function handlePanelButton(interaction) {
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('❌ **권한이 없습니다.**', { ephemeral: true }));
    return;
  }

  const [, action, panelMessageId, ...extra] = interaction.customId.split(':');

  if (action === 'menu') {
    await interaction.update(buildAdminMenuPayload(panelMessageId));
    return;
  }

  if (action === 'refresh') {
    await interaction.deferUpdate();
    await interaction.editReply(buildAdminMenuPayload(panelMessageId, '♻️ **새로고침 중이에요...**'));
    try {
      const { refreshPostedMessages } = require('./최신화');
      const result = await refreshPostedMessages(interaction.client, { includeCobblemon: true, includeRecent: true });
      await interaction.editReply(buildAdminMenuPayload(panelMessageId, `✅ **새로고침 완료**\n-# ${result.summary}`));
    } catch (err) {
      console.error('게시물 새로고침 실패:', err);
      await interaction.editReply(buildAdminMenuPayload(panelMessageId, '⚠️ **새로고침 중 오류가 발생했습니다.** 잠시 후 다시 시도해 주세요.'));
    }
    return;
  }

  if (action === 'purge') {
    // 채널 청소는 어느 채널에서 눌러도 항상 게임모집 채널을 청소한다(다른 채널의 대화를 지우지 않게).
    // 테스트 서버는 게임모집 채널이 따로 없으므로 누른 채널을 대상으로 한다.
    await interaction.deferUpdate();
    const target = isTestGuild(interaction.guildId)
      ? interaction.channel
      : await interaction.client.channels.fetch(RECRUIT_CHANNEL_ID).catch(() => null);
    if (!target?.messages) {
      await interaction.editReply(buildAdminMenuPayload(panelMessageId, `⚠️ **게임모집 채널(<#${RECRUIT_CHANNEL_ID}>)을 찾을 수 없어요.**`));
      return;
    }
    await purgeUserMessages(target);
    await interaction.editReply(buildAdminMenuPayload(panelMessageId, '🧹 **게임모집 채널의 모든 유저 메시지를 삭제하였습니다.**'));
    return;
  }

  if (action === 'match_delete') {
    await interaction.deferUpdate();
    await interaction.editReply(await buildMatchDeleteListPayload(interaction, panelMessageId));
    return;
  }

  if (action === 'match_recover') {
    await interaction.deferUpdate();
    await interaction.editReply(await buildMatchRecoveryListPayload(interaction, panelMessageId));
    return;
  }

  if (action === 'match_recover_confirm') {
    const msgId = extra[0];
    await interaction.deferUpdate();
    try {
      const { recoverCancelledMatch } = require('../매치/공용');
      const restored = await recoverCancelledMatch(interaction, msgId);
      await interaction.editReply(buildAdminMenuPayload(panelMessageId, restored ? `✅ **내전/모집을 참가자 명단과 함께 복구했습니다.**${restored.autoCloseOff ? '\n-# 자동 삭제 시각이 이미 지나서 자동 삭제는 꺼 뒀어요. 글의 ⚙️ 관리에서 다시 켤 수 있어요.' : ''}` : '⚠️ **복구 기록이 없거나, 채널에 접근할 수 없습니다.**'));
    } catch (err) {
      console.error('내전/모집 복구 실패:', err);
      await interaction.editReply(buildAdminMenuPayload(panelMessageId, '⚠️ **복구에 실패했습니다.** 잠시 후 다시 시도해 주세요.'));
    }
    return;
  }

  if (action === 'match_convert') {
    await interaction.deferUpdate();
    await interaction.editReply(buildMatchConvertListPayload(await collectConvertEntries(interaction), panelMessageId));
    return;
  }

  if (action === 'match_convert_confirm') {
    const [type, msgId] = extra;
    await interaction.deferUpdate();
    const result = await convertMatchType(interaction, type, msgId);
    await interaction.editReply(buildAdminMenuPayload(panelMessageId, result ? `✅ **${result.to}(으)로 변환했습니다.**` : '⚠️ **이미 삭제됐거나 없는 내전/모집입니다.**'));
    return;
  }

  if (action === 'match_delete_confirm') {
    const [type, msgId] = extra;
    await interaction.deferUpdate();
    const deleted = await deleteMatchEntry(interaction, type, msgId);
    await interaction.editReply(buildAdminMenuPayload(panelMessageId, deleted ? '✅ **삭제했습니다.**' : '⚠️ **이미 삭제된 내전/모집입니다.**'));
    return;
  }

  if (action === 'match_delete_all') {
    await interaction.deferUpdate();
    const entries = await collectGuildMatchEntries(interaction);
    await interaction.editReply(buildMatchDeleteAllConfirmPayload(panelMessageId, entries.length));
    return;
  }

  if (action === 'match_delete_all_confirm') {
    await interaction.deferUpdate();
    const entries = await collectGuildMatchEntries(interaction);
    let count = 0;
    for (const entry of entries) {
      if (await deleteMatchEntry(interaction, entry.type, entry.msgId)) count++;
    }
    await interaction.editReply(buildAdminMenuPayload(panelMessageId, `✅ **내전/모집 ${count}건을 삭제했습니다.**`));
    return;
  }

  if (action === 'bot_msg_delete') {
    await interaction.showModal(buildBotMessageDeleteModal(panelMessageId));
  }
}

// ── 관리 메뉴 모달 처리 ("🤖 봇 메시지 삭제") ────────────────────────
async function handlePanelBotMessageDeleteModal(interaction) {
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('❌ **권한이 없습니다.**', { ephemeral: true }));
    return;
  }

  const raw = interaction.fields.getTextInputValue('message_ref').trim();
  const ref = parseMessageRef(raw);
  if (!ref) {
    await interaction.reply(quick('⚠️ **올바른 메시지 ID 또는 링크가 아닙니다.**', { ephemeral: true }));
    return;
  }

  // 순수 ID면 서버 전체를 훑을 수 있어 3초를 넘길 수 있으므로 먼저 응답을 확정한다.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const message = await findBotMessage(interaction, ref);

  if (!message) {
    await interaction.editReply(quick('⚠️ **메시지를 찾을 수 없습니다.** 봇이 볼 수 있는 채널의 메시지여야 합니다 — 확실하지 않으면 메시지 **링크**를 붙여넣어 보세요.'));
    return;
  }
  if (message.author.id !== interaction.client.user.id) {
    await interaction.editReply(quick('⚠️ **봇이 보낸 메시지만 삭제할 수 있습니다.**'));
    return;
  }

  try {
    await message.delete();
  } catch (err) {
    await interaction.editReply(quick(`⚠️ **삭제에 실패했습니다.** <#${message.channelId}> 채널에서 봇에게 '메시지 관리' 권한이 있는지 확인하세요.\n-# ${err?.message ?? err}`));
    return;
  }
  await interaction.editReply(quick('✅ **메시지를 삭제했습니다.**'));
}

// ── 관리 메뉴 셀렉트 메뉴 처리 ("🗑️ 내전/모집 삭제" 목록) ────────────
async function handlePanelMatchDeleteSelect(interaction) {
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('❌ **권한이 없습니다.**', { ephemeral: true }));
    return;
  }

  const panelMessageId = interaction.customId.split(':')[2];
  const value    = interaction.values[0];
  const colonIdx = value.indexOf(':');
  const type     = value.slice(0, colonIdx);
  const msgId    = value.slice(colonIdx + 1);

  await interaction.deferUpdate();
  const entries = await collectGuildMatchEntries(interaction);
  const entry = entries.find(e => e.type === type && e.msgId === msgId);

  if (!entry) {
    await interaction.editReply(buildAdminMenuPayload(panelMessageId, '⚠️ **해당 항목을 찾을 수 없습니다.**'));
    return;
  }

  await interaction.editReply(buildMatchDeleteConfirmPayload(panelMessageId, type, msgId, entry.confirmText));
}

async function handlePanelMatchRecoverySelect(interaction) {
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('❌ **권한이 없습니다.**', { ephemeral: true }));
    return;
  }
  const panelMessageId = interaction.customId.split(':')[2];
  const msgId = interaction.values[0];
  const recovery = getMatchRecoveries(interaction.client).get(msgId);
  if (!recovery) {
    await interaction.update(buildAdminMenuPayload(panelMessageId, '⚠️ **해당 매치의 복구 기록을 찾을 수 없습니다.**'));
    return;
  }
  await interaction.update(menu({
    header: '♻️ 삭제·취소한 내전/모집 복구',
    note: `**${recovery.match.data.title}** ${recovery.type === 'naejeon' ? '내전' : '모집'}을 저장 당시 참가자 명단과 함께 복구할까요?`,
    rows: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`panel:match_recover_confirm:${panelMessageId}:${msgId}`).setLabel('✅ 복구').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`panel:match_recover:${panelMessageId}`).setLabel('↩️ 돌아가기').setStyle(ButtonStyle.Secondary),
    )],
  }));
}

// ── 관리 메뉴 셀렉트 메뉴 처리 ("🔁 모집 ↔ 내전 변환" 목록) ──────────
async function handlePanelMatchConvertSelect(interaction) {
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('❌ **권한이 없습니다.**', { ephemeral: true }));
    return;
  }
  const panelMessageId = interaction.customId.split(':')[2];
  const value = interaction.values[0];
  const colonIdx = value.indexOf(':');
  const type = value.slice(0, colonIdx);
  const msgId = value.slice(colonIdx + 1);

  await interaction.deferUpdate();
  const entry = (await collectConvertEntries(interaction)).find(e => e.type === type && e.msgId === msgId);
  if (!entry) {
    await interaction.editReply(buildAdminMenuPayload(panelMessageId, '⚠️ **해당 항목을 찾을 수 없습니다.**'));
    return;
  }
  await interaction.editReply(buildMatchConvertConfirmPayload(panelMessageId, type, msgId, entry));
}

module.exports.handlePanelMatchConvertSelect = handlePanelMatchConvertSelect;
module.exports.handlePanelButton = handlePanelButton;
module.exports.handlePanelMatchDeleteSelect = handlePanelMatchDeleteSelect;
module.exports.handlePanelMatchRecoverySelect = handlePanelMatchRecoverySelect;
module.exports.handlePanelBotMessageDeleteModal = handlePanelBotMessageDeleteModal;
