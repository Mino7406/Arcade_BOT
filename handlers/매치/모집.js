const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
} = require('discord.js');

const {
  ADMIN_IDS, buildCancelledCard, buildMatchCard, findMatchRole, buildMatchMessagePayload, buildPreviewPayload, buildManagePayload, buildMentionPayload, markClosed, markReopened, toggleAutoCloseWhileClosed, announceMatchCompletionXp,
  ROLE_NAMES, scheduleCancelledDelete, deleteMentionMessage, deleteMentionOnly, mentionCooldownLeft, mentionButtonLabel, autoEndAt, armAutoEnd, saveNow,
  addMatchRecovery, removeMatchRecovery,
  getClientMap, getMojipMatches: getMojips,
  buildModal: buildModalBase, buildLeaveButton: buildLeaveButtonBase, buildPreviewComponents: buildPreviewComponentsBase, buildCancelComponents: buildCancelComponentsBase,
  buildNotifyModal: buildNotifyModalBase, parseNotifyTime, deriveNotifyFromDatetime, syncAutoNotify, buildNotifyModeRows, notifyModeMenuText, applyNotifyMode, syncNotifyOnEdit, notifySyncNote, notifySentMessage, notifyTooFarMessage, lateJoinNote, notifyWhenText, notifyButtonLabel, formatNotifyTimeSmart, isNotify12HourInput, armNotifyReminder, clearNotifyTimer, isNotifyTooFar,
  setPublicPayloadBuilder,
} = require('./공용');
const { notice, payload, text } = require('../공통/카드');
const { displayNameFromInteraction } = require('../공통/이름');
const { logAction, logError } = require('../공통/로그');

const GAMES = {
  lol:       { name: '리그 오브 레전드', emoji: '<:Lol:1510933684750913626>',    defaultPlayers: 5,   color: 0xC89B3C },
  valorant:  { name: '발로란트',         emoji: '<:Val:1510933698349109268>',    defaultPlayers: 5,   color: 0xFF4655 },
  overwatch: { name: '오버워치',         emoji: '<:Over:1510933569554612324>',   defaultPlayers: 5,   color: 0xF99E1A },
  pubg:      { name: '배틀그라운드',     emoji: '<:PUBG:1510933567646203964>',   defaultPlayers: 4,    color: 0xC8A96E },
  er:        { name: '이터널 리턴',      emoji: '<:er:1569940070784569354>',     defaultPlayers: 3,    color: 0x2EA6E0 }, // 이모지 ID 는 카드 썸네일을 찾는 데만 쓴다
  custom:    { name: '직접 입력',        emoji: '🎮',                            defaultPlayers: null, color: 0x5865F2 },
};

// ─── 빌더 헬퍼 ────────────────────────────────────────────────
// buildModal/buildLeaveButton/buildPreviewComponents/buildCancelComponents는
// naejeon.js와 로직이 완전히 동일해 shared.js로 옮기고, 여기서는 'mojip' 타입으로
// 고정해 호출하는 얇은 래퍼만 둔다(기존 함수 시그니처는 그대로 유지).

function buildModal(game, data = {}) {
  return buildModalBase('mojip', '모집', GAMES, game, data);
}

function buildNotifyModal(msgId, notifyAt, is12h, onClose) {
  return buildNotifyModalBase('mojip', msgId, notifyAt, is12h, onClose);
}

function buildPublicComponents(participants, maxPlayers, closed = false) {
  const buttons = [
    new ButtonBuilder()
      .setCustomId('mojip:join')
      .setLabel(closed ? '🔒 마감됨' : '✅ 참가하기')
      .setStyle(closed ? ButtonStyle.Primary : ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('mojip:manage')
      .setLabel('⚙️ 관리')
      .setStyle(ButtonStyle.Secondary),
  ];
  return [new ActionRowBuilder().addComponents(...buttons)];
}

// 공개 게시 메시지: 카드 한 장. 버튼은 카드 안에 들어간다.
function buildMojipMessagePayload(match, opts = {}) {
  const maxPlayers = parseInt(match.data.players) || 0;
  return buildMatchMessagePayload({
    label: '모집',
    match,
    ...opts,
    rows: buildPublicComponents(match.participants, maxPlayers, match.closed),
  });
}
setPublicPayloadBuilder('모집', buildMojipMessagePayload); // 알림이 타이머로 발송되면 공용 모듈이 이걸로 카드를 다시 그려 🔔를 지운다

function buildLeaveButton(msgId) {
  return buildLeaveButtonBase('mojip', msgId);
}

function buildPreviewComponents(data = null) {
  return buildPreviewComponentsBase('mojip', data);
}

function buildCancelComponents() {
  return buildCancelComponentsBase('mojip');
}

// 마감된 상태에서 자동 삭제 예정 시각(autoEndAt: 마감·시작 시각 중 늦은 쪽 + AUTO_CLOSE_DELAY_MS)이 이미 지났는지 확인한다.
// autoClose가 꺼진 채로 마감돼 타이머가 안 걸린 매치는 시간이 아무리 지나도
// 저절로 안 없어지므로, 이 경우 ON/OFF 토글 대신 바로 "삭제" 버튼을 보여준다.
function isAutoDeleteExpired(match) {
  return !!(match.closed && match.closedAt && Date.now() >= autoEndAt(match));
}

function buildAutoCloseToggleButton(match, msgId, label) {
  if (isAutoDeleteExpired(match)) {
    return new ButtonBuilder()
      .setCustomId(`mojip:toggle_match_autoclose:${msgId}`)
      .setEmoji('🗑️')
      .setLabel(`${label} 삭제`)
      .setStyle(ButtonStyle.Danger);
  }
  return new ButtonBuilder()
    .setCustomId(`mojip:toggle_match_autoclose:${msgId}`)
    .setEmoji('🗑️')
    .setLabel(match.data.autoClose ? '자동 삭제: ON' : '자동 삭제: OFF')
    .setStyle(match.data.autoClose ? ButtonStyle.Success : ButtonStyle.Secondary);
}

// 알림은 마감 여부와 무관하게 예약 시각에 발송되므로, 마감 후에도 확인/수정 가능하게 둔다.
// 이미 발송이 끝난 뒤에만(notifySent) 더 바꿀 수 없도록 버튼을 비활성화한다.
function buildNotifyButton(match, msgId) {
  const notifyAt = match.data?.notifyAt;
  return new ButtonBuilder()
    .setCustomId(`mojip:notify_set:${msgId}`)
    .setLabel(notifyButtonLabel(match.data))
    .setStyle(notifyAt ? ButtonStyle.Success : ButtonStyle.Secondary)
    .setDisabled(!!match.notifySent);
}

function buildManageMenu(match, msgId) {
  const closed = match.closed;
  const hasParticipants = match.participants.length > 0;
  const addRemoveRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mojip:add_member:${msgId}`)
      .setLabel('➕ 참가자 추가')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`mojip:remove_member:${msgId}`)
      .setLabel('➖ 참가자 제거')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!hasParticipants),
  );
  if (closed) {
    return [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`mojip:match_mention:${msgId}`)
          .setLabel(mentionButtonLabel(match))
          .setStyle(ButtonStyle.Success)
          .setDisabled(mentionCooldownLeft(match) > 0),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`mojip:match_reopen:${msgId}`)
          .setLabel('🔓 마감 해제')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`mojip:match_edit:${msgId}`)
          .setLabel('✏️ 모집 수정')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`mojip:match_cancel:${msgId}`)
          .setLabel('❌ 모집 취소')
          .setStyle(ButtonStyle.Danger),
      ),
      new ActionRowBuilder().addComponents(buildAutoCloseToggleButton(match, msgId, '모집'), buildNotifyButton(match, msgId)),
      addRemoveRow,
    ];
  }
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`mojip:match_close:${msgId}`)
        .setLabel('🔒 마감하기')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`mojip:match_edit:${msgId}`)
        .setLabel('✏️ 모집 수정')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`mojip:match_cancel:${msgId}`)
        .setLabel('❌ 모집 취소')
        .setStyle(ButtonStyle.Danger),
    ),
    new ActionRowBuilder().addComponents(buildAutoCloseToggleButton(match, msgId, '모집'), buildNotifyButton(match, msgId)),
    addRemoveRow,
  ];
}

function getPending(client) {
  return getClientMap(client, 'pendingMojip');
}

// ─── 핸들러 ───────────────────────────────────────────────────

async function handleMojipGameSelect(interaction) {
  const game = interaction.values[0];
  await interaction.showModal(buildModal(game));
}

async function handleMojipModal(interaction) {
  const game        = interaction.customId.split(':')[2];
  const baseGameInfo = GAMES[game];
  const isCustom    = game === 'custom';
  const gameName    = isCustom ? interaction.fields.getTextInputValue('game_name') : null;
  const gameInfo    = gameName ? { ...baseGameInfo, name: gameName } : baseGameInfo;
  const title       = interaction.fields.getTextInputValue('title') || `${gameInfo.name} 모집`;
  const datetime    = interaction.fields.getTextInputValue('datetime');
  const players     = interaction.fields.getTextInputValue('players');
  const description = interaction.fields.getTextInputValue('description');

  if (isNaN(parseInt(players)) || parseInt(players) < 1) {
    await interaction.reply(notice('⚠️ **모집 인원은 1 이상의 숫자만 입력해주세요.**', { ephemeral: true }));
    return;
  }

  const data = { game, gameInfo, title, datetime, players, description, autoClose: true, mentionSteam: true, createdAt: Date.now(), organizer: { id: interaction.user.id, displayName: displayNameFromInteraction(interaction) } };
  // 알림 예약은 기본 ON: 일시를 읽을 수 있으면 자동으로 켠다(안 고친 지금 시각이면 "마감 시 발송" = 마감 때 바로, 고쳤으면 그 시각). 끄려면 🔔 알림 예약에서 비워 제출.
  const autoNotify = deriveNotifyFromDatetime(datetime, { base: data.createdAt });
  if (autoNotify) Object.assign(data, autoNotify, { notifyAuto: true, notifyAutoSrc: datetime });
  getPending(interaction.client).set(interaction.user.id, data);

  // 게임 고르기 메뉴에서 연 입력창이면 그 메뉴 메시지를 미리보기로 바꾼다(나만 보이는 메시지가 하나만 남게).
  if (interaction.isFromMessage()) await interaction.update(buildPreviewPayload('mojip', data));
  else await interaction.reply(buildPreviewPayload('mojip', data, { ephemeral: true }));
}

async function handleMojipEditModal(interaction) {
  const game        = interaction.customId.split(':')[2];
  const baseGameInfo = GAMES[game];
  const isCustom    = game === 'custom';
  const gameName    = isCustom ? interaction.fields.getTextInputValue('game_name') : null;
  const gameInfo    = gameName ? { ...baseGameInfo, name: gameName } : baseGameInfo;
  const title       = interaction.fields.getTextInputValue('title') || `${gameInfo.name} 모집`;
  const datetime    = interaction.fields.getTextInputValue('datetime');
  const players     = interaction.fields.getTextInputValue('players');
  const description = interaction.fields.getTextInputValue('description');

  if (isNaN(parseInt(players)) || parseInt(players) < 1) {
    await interaction.reply(notice('⚠️ **모집 인원은 1 이상의 숫자만 입력해주세요.**', { ephemeral: true }));
    return;
  }

  const data = getPending(interaction.client).get(interaction.user.id);
  if (!data || !interaction.isFromMessage()) {
    await interaction.reply(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`, { ephemeral: true }));
    return;
  }

  const prevDatetime = data.datetime;
  Object.assign(data, { gameInfo, title, datetime, players, description });
  const notifySync = syncAutoNotify(data, prevDatetime); // 켜 둔 알림은 새 일시(10분 전)를 따라간다
  const autoNotifyOff = notifySync === 'off';

  // 미리보기의 [수정] 버튼에서 연 모달이라 update()로 그 미리보기 메시지를 바로 고친다.
  // (예전엔 처음 미리보기를 띄운 인터랙션을 보관해 editReply했는데, 토큰이 15분이면 만료돼
  //  미리보기를 오래 띄워두고 수정하면 Invalid Webhook Token(50027)으로 실패했다.)
  await interaction.update(buildPreviewPayload('mojip', data));
  if (autoNotifyOff) await interaction.followUp(notice(notifySyncNote('off', data).trim(), { ephemeral: true })).catch(() => {});
  else if (notifySync === 'kept') await interaction.followUp(notice(notifySyncNote('kept', data).trim(), { ephemeral: true })).catch(() => {});
}

async function handleMojipButton(interaction) {
  const { customId } = interaction;

  // ── 공개 게시 ──────────────────────────────────────────────
  if (customId === 'mojip:publish') {
    const data = getPending(interaction.client).get(interaction.user.id);
    if (!data) {
      await interaction.reply(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`, { ephemeral: true }));
      return;
    }
    const maxPlayers = parseInt(data.players) || 0;
    const participants = [];
    const role = findMatchRole(interaction.guild, data);
    getPending(interaction.client).delete(interaction.user.id);
    const roleContent = role ? `<@&${role.id}>` : '';
    // 역할 멘션은 카드 안 맨 위 글자로 넣고, 새로 보내는 이 메시지에만 알림이 가게 allowedMentions 에 담는다.
    const publishCard = buildMatchCard({ label: '모집', data, participants, rows: buildPublicComponents(participants, maxPlayers), roleMention: roleContent, notifyOn: !!data.notifyAt }); // 미리보기에서 알림을 예약해 뒀으면 처음부터 🔔
    const msg = await interaction.channel.send(payload(publishCard, {
      allowedMentions: { roles: role ? [role.id] : [], users: [] },
    }));
    const match = { data, participants, message: msg, closed: false, closedAt: null, mentionSent: false, roleContent, guildId: interaction.guildId }; // roleContent: 카드를 고칠 때마다 역할 멘션 줄을 다시 붙이려고 보관
    getMojips(interaction.client).set(msg.id, match);
    saveNow(interaction.client);
    logAction(interaction, '매치 생성', `모집 '${data.title}'(${msg.id}) 공개 게시 — ${data.gameInfo?.name ?? data.game}`);
    // 게시 전 미리보기 단계에서 이미 알림 예약을 해뒀다면, 그때는 매치가 없어 타이머를 못 걸었으므로 지금 건다.
    if (data.notifyAt) armNotifyReminder(getMojips(interaction.client), msg.id, match, '모집');
    // 게시가 끝나면 미리보기(나만 보이는 메시지)는 지운다. 못 지우면 완료 안내로 바꾼다.
    await interaction.deferUpdate();
    await interaction.deleteReply().catch(() => interaction.editReply(notice('✅ **채널에 공개 게시되었습니다!**')).catch(() => {}));
    return;
  }

  // ── 참가하기 ───────────────────────────────────────────────
  if (customId === 'mojip:join') {
    const match = getMojips(interaction.client).get(interaction.message.id);
    if (!match) {
      await interaction.reply(notice(`⚠️ **만료된 모집입니다.**`, { ephemeral: true }));
      return;
    }
    if (match.closed) {
      const inMatch = match.participants.some(u => u.id === interaction.user.id);
      if (!inMatch) {
        await interaction.reply(notice('🔒 **이미 마감된 모집입니다.**', { ephemeral: true }));
        return;
      }
      await interaction.reply(notice('**⚠️ 마감된 모집입니다.**\n취소하려면 아래 버튼을 눌러주세요.', { rows: [buildLeaveButton(interaction.message.id)], ephemeral: true }));
      return;
    }
    const maxPlayers = parseInt(match.data.players) || 0;
    const alreadyIn = match.participants.some(u => u.id === interaction.user.id);

    if (alreadyIn) {
      await interaction.reply(notice('**⚠️ 이미 참가 중입니다.**\n취소하려면 아래 버튼을 눌러주세요.', { rows: [buildLeaveButton(interaction.message.id)], ephemeral: true }));
      return;
    }
    if (match.participants.length >= maxPlayers) {
      await interaction.reply(notice('❌ **모집 인원이 가득 찼습니다!**', { ephemeral: true }));
      return;
    }
    const lateNote = lateJoinNote(match); // 참가하기 전에 이미 나간 알림만(이 참가로 마감돼 같이 받는 알림은 제외)
    match.participants.push({ id: interaction.user.id, displayName: displayNameFromInteraction(interaction) });
    if (match.participants.length >= maxPlayers) markClosed(getMojips(interaction.client), interaction.message.id, match, '모집');
    await interaction.deferUpdate();
    await match.message.edit(buildMojipMessagePayload(match));
    if (match.closed) await announceMatchCompletionXp(match);
    await interaction.followUp(notice(`✅ **참가 완료!** 명단에 등록되었습니다.${lateNote}\n취소하려면 아래 버튼을 눌러주세요.`, { rows: [buildLeaveButton(interaction.message.id)], ephemeral: true }));
    return;
  }

  // ── 참가 취소 (에페메럴 버튼) ────────────────────────────
  if (customId.startsWith('mojip:leave:')) {
    const msgId = customId.slice('mojip:leave:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    const idx = match.participants.findIndex(u => u.id === interaction.user.id);
    if (idx === -1) {
      await interaction.update(notice('⚠️ **이미 참가 취소된 상태입니다.**'));
      return;
    }
    match.participants.splice(idx, 1);
    const maxPlayers = parseInt(match.data.players) || 0;
    const reopened = match.closed && match.participants.length < maxPlayers;
    if (reopened) markReopened(match);
    await match.message.edit(buildMojipMessagePayload(match));
    await interaction.update(notice('❌ **참가가 취소되었습니다.**'));
    return;
  }

  // ── 주최자 관리 메뉴 ──────────────────────────────────────────
  if (customId === 'mojip:manage') {
    const msgId = interaction.message.id;
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.reply(notice(`⚠️ **만료된 모집입니다.**`, { ephemeral: true }));
      return;
    }
    if (match.data.organizer.id !== interaction.user.id && !ADMIN_IDS.includes(interaction.user.id)) {
      await interaction.reply(notice('❌ **주최자만 사용할 수 있습니다.**', { ephemeral: true }));
      return;
    }
    await interaction.reply(buildManagePayload({ label: '모집', match, rows: buildManageMenu(match, msgId), ephemeral: true }));
    return;
  }

  // ── 마감하기 ──────────────────────────────────────────────────
  if (customId.startsWith('mojip:match_close:')) {
    const msgId = customId.slice('mojip:match_close:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    const maxPlayers = parseInt(match.data.players) || 0;
    if (match.participants.length < maxPlayers) {
      const confirmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`mojip:match_close_confirm:${msgId}`)
          .setLabel('✅ 마감 확정')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(`mojip:manage_back:${msgId}`)
          .setLabel('↩️ 돌아가기')
          .setStyle(ButtonStyle.Secondary),
      );
      await interaction.update(notice(`⚠️ **참가자가 미달입니다.** (${match.participants.length}/${maxPlayers}명)\n그래도 마감하시겠습니까?`, { rows: [confirmRow] }));
      return;
    }
    markClosed(getMojips(interaction.client), msgId, match, '모집', false);
    await match.message.edit(buildMojipMessagePayload(match));
    await announceMatchCompletionXp(match);
    await interaction.update(buildManagePayload({ label: '모집', match, note: '✅ **모집이 마감되었습니다.**', rows: buildManageMenu(match, msgId) }));
    return;
  }

  // ── 마감 확정 (미달 확인 후) ──────────────────────────────────
  if (customId.startsWith('mojip:match_close_confirm:')) {
    const msgId = customId.slice('mojip:match_close_confirm:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    markClosed(getMojips(interaction.client), msgId, match, '모집', false);
    await match.message.edit(buildMojipMessagePayload(match));
    await announceMatchCompletionXp(match);
    await interaction.update(buildManagePayload({ label: '모집', match, note: '✅ **모집이 마감되었습니다.**', rows: buildManageMenu(match, msgId) }));
    return;
  }

  // ── 마감 해제 ──────────────────────────────────────────────────
  if (customId.startsWith('mojip:match_reopen:')) {
    const msgId = customId.slice('mojip:match_reopen:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    markReopened(match);
    await match.message.edit(buildMojipMessagePayload(match));
    await interaction.update(buildManagePayload({ label: '모집', match, note: '🔓 **모집 마감이 해제되었습니다.**', rows: buildManageMenu(match, msgId) }));
    return;
  }

  // ── 자동 삭제 ON/OFF 토글 (마감 후 자동 삭제 시각이 지났다면 즉시 삭제) ──
  if (customId.startsWith('mojip:toggle_match_autoclose:')) {
    const msgId = customId.slice('mojip:toggle_match_autoclose:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    const enabled = isAutoDeleteExpired(match) ? true : !match.data.autoClose;
    await toggleAutoCloseWhileClosed(getMojips(interaction.client), msgId, match, '모집', enabled);
    if (!getMojips(interaction.client).has(msgId)) {
      await interaction.update(notice('✅ **자동 삭제 시간이 지나 모집이 삭제되었습니다.**'));
      return;
    }
    await interaction.update(buildManagePayload({ label: '모집', match, note: `🗑️ **자동 삭제가 ${match.data.autoClose ? 'ON' : 'OFF'}으로 변경되었습니다.**`, rows: buildManageMenu(match, msgId) }));
    return;
  }

  // ── 참가자 멘션 (주최자 전용, 30분에 1번) ──────────────────────────────
  if (customId.startsWith('mojip:match_mention:')) {
    const msgId = customId.slice('mojip:match_mention:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    if (match.data.organizer.id !== interaction.user.id && !ADMIN_IDS.includes(interaction.user.id)) {
      await interaction.reply(notice('❌ **주최자만 사용할 수 있습니다.**', { ephemeral: true }));
      return;
    }
    if (!match.closed) {
      await interaction.update(buildManagePayload({ label: '모집', match, note: '⚠️ **마감된 모집에서만 사용할 수 있습니다.**', rows: buildManageMenu(match, msgId) }));
      return;
    }
    if (mentionCooldownLeft(match) > 0) {
      await interaction.update(buildManagePayload({ label: '모집', match, note: `⚠️ **멘션은 ${Math.ceil(mentionCooldownLeft(match) / 60000)}분 뒤에 다시 보낼 수 있습니다.**`, rows: buildManageMenu(match, msgId) }));
      return;
    }
    if (match.participants.length === 0) {
      await interaction.update(buildManagePayload({ label: '모집', match, note: '⚠️ **참가자가 없습니다.**', rows: buildManageMenu(match, msgId) }));
      return;
    }
    match.mentionSent = true;
    const prevMentionAt = match.mentionAt;
    match.mentionAt = Date.now(); // await 전에 잡아 둬서 연타해도 두 번 나가지 않는다
    const mentionText = match.participants.map(u => `<@${u.id}>`).join(' ');
    // 멘션 발송(네트워크 요청)이 3초 인터랙션 응답 제한을 넘겨 Unknown interaction(10062)이
    // 나는 걸 막기 위해, 느릴 수 있는 channel.send보다 먼저 ack한다.
    await interaction.deferUpdate();
    let mentionMsg;
    try {
      mentionMsg = await interaction.channel.send(buildMentionPayload({ title: match.data.title, mentionText }));
    } catch (err) {
      match.mentionAt = prevMentionAt;
      throw err;
    }
    await deleteMentionOnly(interaction.client, match); // 이전 멘션은 지우고 새 것으로 교체
    match.mentionMessageId = mentionMsg.id;
    await interaction.editReply(buildManagePayload({ label: '모집', match, note: '📣 **참가자에게 멘션을 보냈습니다.**', rows: buildManageMenu(match, msgId) }));
    return;
  }

  // ── 관리 메뉴로 돌아가기 ──────────────────────────────────────
  if (customId.startsWith('mojip:manage_back:')) {
    const msgId = customId.slice('mojip:manage_back:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    await interaction.update(buildManagePayload({ label: '모집', match, rows: buildManageMenu(match, msgId) }));
    return;
  }

  // ── 알림 예약 (주최자 전용) ────────────────────────────────────
  if (customId.startsWith('mojip:notify_set:')) {
    const msgId = customId.slice('mojip:notify_set:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    if (match.data.organizer.id !== interaction.user.id && !ADMIN_IDS.includes(interaction.user.id)) {
      await interaction.reply(notice('❌ **주최자만 사용할 수 있습니다.**', { ephemeral: true }));
      return;
    }
    if (match.notifySent) {
      await interaction.reply(notice(notifySentMessage(match), { ephemeral: true }));
      return;
    }
    await interaction.update(notice(notifyModeMenuText(match.data), { rows: buildNotifyModeRows('mojip', msgId, match.data) }));
    return;
  }

  // ── 알림 예약 수정(이미 예약된 상태에서 확인 후 모달 열기) ──────
  if (customId.startsWith('mojip:notify_edit:')) {
    const msgId = customId.slice('mojip:notify_edit:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    if (match.data.organizer.id !== interaction.user.id && !ADMIN_IDS.includes(interaction.user.id)) {
      await interaction.reply(notice('❌ **주최자만 사용할 수 있습니다.**', { ephemeral: true }));
      return;
    }
    if (match.notifySent) {
      await interaction.reply(notice(notifySentMessage(match), { ephemeral: true }));
      return;
    }
    await interaction.showModal(buildNotifyModal(msgId, match.data.notifyAt, match.data.notify12h, match.data.notifyOnClose));
    return;
  }

  // ── 알림 방식 선택(마감 시 발송 / 자동 / 끄기) ──────────────
  if (customId.startsWith('mojip:notify_mode:')) {
    const [, , mode, msgId] = customId.split(':');
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    if (match.data.organizer.id !== interaction.user.id && !ADMIN_IDS.includes(interaction.user.id)) {
      await interaction.reply(notice('❌ **주최자만 사용할 수 있습니다.**', { ephemeral: true }));
      return;
    }
    if (match.notifySent) {
      await interaction.reply(notice(notifySentMessage(match), { ephemeral: true }));
      return;
    }
    if (!['close', 'auto', 'off'].includes(mode)) return;
    const note = applyNotifyMode(match, mode);
    match.notifySent = false;
    if (mode === 'off') clearNotifyTimer(match);
    else armNotifyReminder(getMojips(interaction.client), msgId, match, '모집');
    await match.message.edit(buildMojipMessagePayload(match)).catch(err => { logError('매치 알림', `${match.data?.title ?? '?'}(${match.message?.id}) 알림 예약 아이콘 갱신 실패`, err); });
    await interaction.update(buildManagePayload({ label: '모집', match, note, rows: buildManageMenu(match, msgId) }));
    return;
  }

  // ── 모집 수정 ────────────────────────────────────────────────
  if (customId.startsWith('mojip:match_edit:')) {
    const msgId = customId.slice('mojip:match_edit:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    const editModal = buildModal(match.data.game, match.data);
    editModal.setCustomId(`mojip:match_edit_modal:${match.data.game}:${msgId}`);
    await interaction.showModal(editModal);
    return;
  }

  // ── 모집 취소 요청 ────────────────────────────────────────────
  if (customId.startsWith('mojip:match_cancel:')) {
    const msgId = customId.slice('mojip:match_cancel:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    const confirmRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`mojip:match_cancel_confirm:${msgId}`)
        .setLabel('✅ 확인')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`mojip:manage_back:${msgId}`)
        .setLabel('↩️ 돌아가기')
        .setStyle(ButtonStyle.Secondary),
    );
    await interaction.update(notice('⚠️ **모집을 취소하시겠습니까?**\n참가자 명단이 모두 사라지고 모집이 종료됩니다.', { rows: [confirmRow] }));
    return;
  }

  // ── 모집 취소 확정 ────────────────────────────────────────────
  if (customId.startsWith('mojip:match_cancel_confirm:')) {
    const msgId = customId.slice('mojip:match_cancel_confirm:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice('⚠️ **이미 취소된 모집입니다.**'));
      return;
    }
    const cancelledByOrganizer = match.data.organizer.id === interaction.user.id;
    const cancelledAt = Date.now();
    addMatchRecovery(interaction.client, 'mojip', msgId, match.message.channelId, match, cancelledAt);
    const cancelledCard = buildCancelledCard({ label: '모집', data: match.data, byOrganizer: cancelledByOrganizer });

    logAction(interaction, '매치 취소', `모집 '${match.data.title}'(${msgId}) ${cancelledByOrganizer ? '주최자' : '관리자'}가 취소 (참가자 ${match.participants.length}명)`);
    clearNotifyTimer(match); // 취소된 매치는 알림을 보내지 않으므로 남은 예약 타이머를 취소한다.
    try {
      await match.message.edit(payload(cancelledCard, { allowedMentions: { parse: [] } }));
    } catch (err) {
      removeMatchRecovery(interaction.client, msgId);
      throw err;
    }
    getMojips(interaction.client).delete(msgId);
    await deleteMentionMessage(interaction.client, match);
    scheduleCancelledDelete(interaction.client, msgId, match.message.channelId, cancelledAt, match.data.title);
    await interaction.update(notice('✅ **모집이 취소되었습니다.**'));
    return;
  }

  // ── 참가자 추가 (주최자/관리자 전용) ─────────────────────────
  if (customId.startsWith('mojip:add_member:')) {
    const msgId = customId.slice('mojip:add_member:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    const sel = new UserSelectMenuBuilder()
      .setCustomId(`mojip:member_add_select:${msgId}`)
      .setPlaceholder('참가자 선택')
      .setMinValues(1)
      .setMaxValues(10);
    await interaction.update(notice('➕ **참가자 추가** - 추가할 멤버를 선택하세요.', { rows: [
        new ActionRowBuilder().addComponents(sel),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`mojip:manage_back:${msgId}`)
            .setLabel('↩️ 관리로')
            .setStyle(ButtonStyle.Secondary),
        ),
      ] }));
    return;
  }

  // ── 참가자 제거 (주최자/관리자 전용) ─────────────────────────
  if (customId.startsWith('mojip:remove_member:')) {
    const msgId = customId.slice('mojip:remove_member:'.length);
    const match = getMojips(interaction.client).get(msgId);
    if (!match) {
      await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
      return;
    }
    if (match.participants.length === 0) {
      await interaction.update(buildManagePayload({ label: '모집', match, note: '⚠️ **참가자가 없습니다.**', rows: buildManageMenu(match, msgId) }));
      return;
    }
    const sel = new StringSelectMenuBuilder()
      .setCustomId(`mojip:member_remove_select:${msgId}`)
      .setPlaceholder('참가자 선택')
      .setMinValues(1)
      .setMaxValues(Math.min(match.participants.length, 25))
      .addOptions(match.participants.slice(0, 25).map(u => ({ label: u.displayName, value: u.id })));
    await interaction.update(notice('➖ **참가자 제거** - 제거할 멤버를 선택하세요.', { rows: [
        new ActionRowBuilder().addComponents(sel),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`mojip:manage_back:${msgId}`)
            .setLabel('↩️ 관리로')
            .setStyle(ButtonStyle.Secondary),
        ),
      ] }));
    return;
  }

  // ── 자동 종료 토글 ───────────────────────────────
  if (customId === 'mojip:toggle_autoclose') {
    const data = getPending(interaction.client).get(interaction.user.id);
    if (!data) {
      await interaction.reply(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`, { ephemeral: true }));
      return;
    }
    data.autoClose = !data.autoClose;
    await interaction.update(buildPreviewPayload('mojip', data));
    return;
  }

  // ── 스팀 멘션 토글 (직접 입력 전용) ──────────────────────────
  if (customId === 'mojip:toggle_steam') {
    const data = getPending(interaction.client).get(interaction.user.id);
    if (!data) {
      await interaction.reply(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`, { ephemeral: true }));
      return;
    }
    data.mentionSteam = !data.mentionSteam;
    await interaction.update(buildPreviewPayload('mojip', data));
    return;
  }

  // ── 알림 예약 (게시 전 미리보기) ────────────────────────────────
  if (customId === 'mojip:notify_set_preview') {
    const data = getPending(interaction.client).get(interaction.user.id);
    if (!data) {
      await interaction.reply(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`, { ephemeral: true }));
      return;
    }
    // 일시에 적힌 시각을 알림 시각으로 바로 인식한다(읽을 수 없을 때만 직접 입력창을 연다).
    if (!data.notifyAt) {
      const auto = deriveNotifyFromDatetime(data.datetime, { base: data.createdAt });
      if (auto) {
        Object.assign(data, auto, { notifyAuto: true, notifyAutoSrc: data.datetime });
        await interaction.update(buildPreviewPayload('mojip', data));
        return;
      }
    }
    await interaction.showModal(buildNotifyModal('preview', data.notifyAt, data.notify12h, data.notifyOnClose));
    return;
  }

  // ── 수정 (미리보기) ────────────────────────────────────────────
  if (customId === 'mojip:edit') {
    const data = getPending(interaction.client).get(interaction.user.id);
    if (!data) {
      await interaction.reply(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`, { ephemeral: true }));
      return;
    }
    const editModal = buildModal(data.game, data);
    editModal.setCustomId(`mojip:modal_edit:${data.game}`);
    await interaction.showModal(editModal);
    return;
  }

  // ── 취소 → 확인 탭 ────────────────────────────────────────────
  if (customId === 'mojip:cancel') {
    await interaction.update(notice('⚠️ **모집 생성을 취소하시겠습니까?**\n입력한 내용이 모두 사라집니다.', { rows: [buildCancelComponents()] }));
    return;
  }

  // ── 취소 확인 ─────────────────────────────────────────────────
  if (customId === 'mojip:cancel_confirm') {
    getPending(interaction.client).delete(interaction.user.id);
    await interaction.update(notice('❌ **모집 생성이 취소되었습니다.**'));
    return;
  }

  // ── 돌아가기 ──────────────────────────────────────────────────
  if (customId === 'mojip:cancel_back') {
    const data = getPending(interaction.client).get(interaction.user.id);
    if (!data) {
      await interaction.update(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`));
      return;
    }
    await interaction.update(buildPreviewPayload('mojip', data));
    return;
  }
}

async function handleMojipMatchEditModal(interaction) {
  // customId: mojip:match_edit_modal:{game}:{msgId}
  const parts      = interaction.customId.split(':');
  const game       = parts[2];
  const msgId      = parts[3];
  const baseGameInfo = GAMES[game];
  const isCustom   = game === 'custom';
  const gameName   = isCustom ? interaction.fields.getTextInputValue('game_name') : null;
  const gameInfo   = gameName ? { ...baseGameInfo, name: gameName } : baseGameInfo;

  const match = getMojips(interaction.client).get(msgId);
  if (!match) {
    await interaction.reply(notice(`⚠️ **만료된 모집입니다.**`, { ephemeral: true }));
    return;
  }

  const title       = interaction.fields.getTextInputValue('title') || `${gameInfo.name} 모집`;
  const datetime    = interaction.fields.getTextInputValue('datetime');
  const players     = interaction.fields.getTextInputValue('players');
  const description = interaction.fields.getTextInputValue('description');

  if (isNaN(parseInt(players)) || parseInt(players) < 1) {
    await interaction.reply(notice('⚠️ **모집 인원은 1 이상의 숫자만 입력해주세요.**', { ephemeral: true }));
    return;
  }

  const prevDatetime = match.data.datetime;
  match.data = { ...match.data, gameInfo, title, datetime, players, description };
  // 켜 둔 알림(아직 발송 전)은 새 일시를 읽을 수 있으면 일시 10분 전으로 옮긴다(자동 알림이 된다). 이미 보낸 뒤 일시를 미루면 다시 건다.
  const notifySync = syncNotifyOnEdit(match, prevDatetime);
  if (notifySync === 'changed' || notifySync === 'off' || notifySync === 'rearmed') armNotifyReminder(getMojips(interaction.client), msgId, match, '모집');
  // 마감된 상태에서 일시를 바꾸면 자동 삭제 시각(마감·시작 중 늦은 쪽 + 4시간)도 다시 계산한다.
  if (match.closed && match.data.datetime !== prevDatetime) armAutoEnd(getMojips(interaction.client), msgId, match, '모집');

  await match.message.edit(buildMojipMessagePayload(match));

  await interaction.reply(notice(`✅ **모집 정보가 수정되었습니다.**${notifySyncNote(notifySync, match.data)}`, { ephemeral: true }));
}

// customId: mojip:notify_modal:{msgId}. 비워서 제출하면 예약을 취소한다.
async function handleMojipNotifyModal(interaction) {
  const msgId = interaction.customId.slice('mojip:notify_modal:'.length);
  const raw = interaction.fields.getTextInputValue('notify_time').trim();

  // 게시 전 미리보기 단계: msgId가 없으므로 유저 ID로 보관된 대기 데이터를 사용한다.
  if (msgId === 'preview') {
    const data = getPending(interaction.client).get(interaction.user.id);
    if (!data || !interaction.isFromMessage()) {
      await interaction.reply(notice(`⚠️ **데이터가 만료되었습니다.**\n다시 \`/모집\`을 실행해주세요.`, { ephemeral: true }));
      return;
    }
    if (raw) {
      const notifyAt = parseNotifyTime(raw);
      if (!notifyAt) {
        await interaction.reply(notice('⚠️ **알림 시각 형식이 올바르지 않습니다.** (예: `6/5 20:00` 또는 `6/5 오후 8:00`)', { ephemeral: true }));
        return;
      }
      if (isNotifyTooFar(notifyAt)) {
        await interaction.reply(notice(notifyTooFarMessage(notifyAt), { ephemeral: true }));
        return;
      }
      data.notifyAt = notifyAt;
      data.notify12h = isNotify12HourInput(raw);
      data.notifyAuto = false;
      data.notifyAutoSrc = null;
      data.notifyOnClose = false;
      data.notifyPinClose = false;
    } else {
      data.notifyAt = null;
      data.notifyDisabled = true; // 주최자가 일부러 끔 → 복원 때 자동으로 다시 켜지 않는다
      data.notify12h = false;
      data.notifyAuto = false;
      data.notifyAutoSrc = null;
      data.notifyOnClose = false;
      data.notifyPinClose = false;
    }
    await interaction.update(buildPreviewPayload('mojip', data));
    return;
  }

  const match = getMojips(interaction.client).get(msgId);
  if (!match) {
    await interaction.reply(notice(`⚠️ **만료된 모집입니다.**`, { ephemeral: true }));
    return;
  }

  if (!raw) {
    match.data.notifyAt = null;
    match.data.notifyDisabled = true; // 주최자가 일부러 끔 → 복원 때 자동으로 다시 켜지 않는다
    match.data.notify12h = false;
    match.data.notifyAuto = false;
    match.data.notifyAutoSrc = null;
    match.data.notifyOnClose = false;
    match.data.notifyPinClose = false;
    match.notifySent = false;
    clearNotifyTimer(match);
    await match.message.edit(buildMojipMessagePayload(match)).catch(err => { console.error('알림 예약 아이콘 갱신 실패:', err); logError('매치 알림', `${match.data?.title ?? '?'}(${match.message?.id}) 알림 예약 아이콘 갱신 실패`, err); });
    await interaction.reply(notice('🔕 **알림 예약이 취소되었습니다.**', { ephemeral: true }));
    return;
  }

  const notifyAt = parseNotifyTime(raw);
  if (!notifyAt) {
    await interaction.reply(notice('⚠️ **알림 시각 형식이 올바르지 않습니다.** (예: `6/5 20:00` 또는 `6/5 오후 8:00`)', { ephemeral: true }));
    return;
  }
  if (isNotifyTooFar(notifyAt)) {
    await interaction.reply(notice(notifyTooFarMessage(notifyAt), { ephemeral: true }));
    return;
  }

  match.data.notifyAt = notifyAt;
  match.data.notify12h = isNotify12HourInput(raw);
  match.data.notifyAuto = false;
  match.data.notifyAutoSrc = null;
  match.data.notifyOnClose = false;
  match.data.notifyPinClose = false;
  match.notifySent = false;
  armNotifyReminder(getMojips(interaction.client), msgId, match, '모집');
  await match.message.edit(buildMojipMessagePayload(match)).catch(err => { console.error('알림 예약 아이콘 갱신 실패:', err); logError('매치 알림', `${match.data?.title ?? '?'}(${match.message?.id}) 알림 예약 아이콘 갱신 실패`, err); });
  await interaction.reply(notice(`✅ **${formatNotifyTimeSmart(notifyAt, match.data.notify12h)}에 참가자에게 DM 알림을 보낼게요.**`, { ephemeral: true }));
}

async function handleMojipMemberAdd(interaction) {
  const msgId = interaction.customId.slice('mojip:member_add_select:'.length);
  const match = getMojips(interaction.client).get(msgId);
  if (!match) {
    await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
    return;
  }
  const maxPlayers = parseInt(match.data.players) || 0;
  const newUserIds = interaction.values.filter(id => !match.participants.some(u => u.id === id));
  if (match.participants.length + newUserIds.length > maxPlayers) {
    await interaction.update(buildManagePayload({ label: '모집', match, note: `⚠️ **참가자 초과로 추가할 수 없습니다.**\n(모집 수정을 통해 인원을 수정해주세요.)`, rows: buildManageMenu(match, msgId) }));
    return;
  }
  const added = [];
  const skipped = [];
  for (const userId of interaction.values) {
    if (match.participants.some(u => u.id === userId)) {
      const user = interaction.users.get(userId);
      skipped.push(user?.globalName || user?.username || userId);
      continue;
    }
    const member = interaction.members.get(userId);
    const user = interaction.users.get(userId);
    const displayName = member?.displayName || member?.nick || user?.globalName || user?.username || userId;
    match.participants.push({ id: userId, displayName });
    added.push(displayName);
  }
  const justClosed = !match.closed && match.participants.length >= maxPlayers;
  if (justClosed) markClosed(getMojips(interaction.client), msgId, match, '모집');
  await match.message.edit(buildMojipMessagePayload(match));
  if (justClosed) await announceMatchCompletionXp(match);
  const lines = [];
  if (added.length > 0)   lines.push(`✅ 추가됨: ${added.map(n => `**${n}**`).join(', ')}`);
  if (skipped.length > 0) lines.push(`⚠️ 이미 참가 중: ${skipped.map(n => `**${n}**`).join(', ')}`);
  await interaction.update(buildManagePayload({ label: '모집', match, note: lines.join('\n') || '완료', rows: buildManageMenu(match, msgId) }));
}

async function handleMojipMemberRemove(interaction) {
  const msgId = interaction.customId.slice('mojip:member_remove_select:'.length);
  const match = getMojips(interaction.client).get(msgId);
  if (!match) {
    await interaction.update(notice(`⚠️ **만료된 모집입니다.**`));
    return;
  }
  const removeIds = new Set(interaction.values);
  const removed = match.participants.filter(u => removeIds.has(u.id)).map(u => u.displayName);
  match.participants = match.participants.filter(u => !removeIds.has(u.id));
  const maxPlayers = parseInt(match.data.players) || 0;
  const reopened = match.closed && match.participants.length < maxPlayers;
  if (reopened) markReopened(match);
  await match.message.edit(buildMojipMessagePayload(match));
  const resultLines = [`➖ 제거됨: ${removed.map(n => `**${n}**`).join(', ')}`];
  if (reopened) resultLines.push('🔓 **참가자 미달로 마감이 자동 해제되었습니다.**');
  await interaction.update(buildManagePayload({ label: '모집', match, note: resultLines.join('\n'), rows: buildManageMenu(match, msgId) }));
}

module.exports = { handleMojipGameSelect, handleMojipModal, handleMojipEditModal, handleMojipButton, handleMojipMatchEditModal, handleMojipNotifyModal, handleMojipMemberAdd, handleMojipMemberRemove, buildMojipMessagePayload };
