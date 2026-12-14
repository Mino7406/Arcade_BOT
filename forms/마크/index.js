const path = require('path');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  AttachmentBuilder,
  MessageFlags,
} = require('discord.js');

const { ADMIN_IDS } = require('../../handlers/매치/공용');
const { logSystem } = require('../../handlers/공통/로그');
const {
  addApprovedMember,
  removeApprovedMember,
  isApprovedMember,
  addPendingApplication,
  removePendingApplication,
  hasPendingApplication,
  updateApprovedMemberNickname,
  setApprovedMemberPosition,
  getApprovedRoster,
  getRosterMessageId,
  setRosterMessageId,
} = require('./명단');
const {
  REALM_REVIEW_CHANNEL_ID,
  REALM_RULES_CHANNEL_ID,
  REALM_RULES_MESSAGE_ID,
  REALM_PANEL_CHANNEL_ID,
  REALM_PANEL_MESSAGE_ID,
  REALM_OPEN,
  GUILD_ID,
} = require('../../config');

// 렐름이 닫혀 있을 때(config REALM_OPEN: false) 남아 있는 렐름 버튼·모달을 눌렀을 때의 안내.
const CLOSED_NOTICE = '<:Barrier:1544331503448625233> **마인크래프트 렐름 운영이 종료되었습니다.** 참여해주셔서 감사합니다!';
async function replyRealmClosed(interaction) {
  await interaction.reply(quick(CLOSED_NOTICE, { ephemeral: true })).catch(() => {});
}

// "신청하기"를 누르려면 이 이모지로 규칙 메시지에 반응을 남겨둔 상태여야 한다. 안내 문구엔
// ✅ 하나만 보여주지만, 생김새가 비슷한 다른 체크 이모지(✔️ 등)로 반응해도 인정한다.
const RULES_CHECK_EMOJI = '✅';
const RULES_CHECK_EMOJIS = ['✅', '✔️', '✔'];

// DM을 보낼 수 없는 정상적인 상황(수신자가 DM 차단 / 봇과 공통 서버 없음)의 디스코드 에러 코드.
// handlers/매치/공용.js의 마감·시작 알림 DM과 동일한 기준.
const DM_UNREACHABLE_CODES = new Set([50007, 50278]);

function logRealmDmFailure(err, applicant) {
  const 유저 = `${applicant?.tag ?? '알 수 없는 유저'}(${applicant?.id})`;
  if (DM_UNREACHABLE_CODES.has(err?.code)) {
    console.warn(`렐름 결과 DM 전송 생략(DM 차단 등, ${err.code}): ${유저}`);
    logSystem({ 유형: 'DM 실패', 유저, 내용: `렐름 결과 DM 미발송 — ${err.code}` });
  } else {
    console.error('렐름 결과 DM 전송 실패:', err);
    logSystem({ 유형: 'DM 실패', 유저, 내용: `렐름 결과 DM 발송 오류 — ${err?.message ?? err}` });
  }
}

const { card, payload, menu, asEphemeral, messageText, notice: quick } = require('../../handlers/공통/카드');

const REALM_COLOR = 0x57F287;
const PENDING_COLOR = 0xF0B232;
const REJECTED_COLOR = 0xED4245;
const ROSTER_DISPLAY_LIMIT = 40; // 임베드 description 한도(4096자) 안에서 넉넉하게 보여줄 상한

// 검토 임베드의 필드 이름(이모지 태그 포함) — buildRealmReviewPayload가 필드를 만들 때와
// handleRealmButton이 승인/거절 처리 시 원본 임베드에서 값을 다시 읽어올 때 둘 다 이 상수를
// 쓴다. 리터럴 문자열을 양쪽에 따로 적어두면 이모지를 바꿀 때 한쪽만 고치고 지나치기 쉬워서
// (실제로 한 번 그렇게 깨진 적 있음) 하나로 묶어둔다.
const FIELD_NICKNAME = '<:Name_Tag:1544325806803652608> 닉네임';
const FIELD_APPLIED_AT = '<:Watch:1544331505101439066> 신청 일시';

// 안내 패널 썸네일. attachment:// 방식으로 메시지에 매번 첨부해 올리므로 외부 링크(만료되는
// 디스코드 CDN 서명 URL 등)에 의존하지 않는다.
const THUMBNAIL_PATH = path.join(__dirname, '..', '..', 'assets', 'mc_realm_thumbnail.webp');
const THUMBNAIL_FILENAME = 'mc_realm_thumbnail.webp';

// 렐름 신청서를 임베드만 먼저 게시해두고 신청은 나중에 받고 싶을 때 true로 둔다.
// true면 "신청하기" 버튼이 비활성화되고, 혹시 모를 우회 클릭도 handleRealmButton에서 막는다.
// 신청을 열 때는 false로 바꾸고 /마크로 패널을 다시 게시(또는 새로고침)하면 된다.
const APPLY_DISABLED = false;

// /마크 최초 게시에서 사용. 이후 새로고침 등이 생기면 여기를 재사용한다(패널.js 패턴과 동일).
// client를 넘기면 footer 아이콘에 봇 프로필 사진을 붙인다(안 넘겨도 동작).
function buildRealmPanelPayload(client) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('realm:apply').setLabel('신청하기').setEmoji({ id: '1544331697049305098' }).setStyle(ButtonStyle.Success).setDisabled(APPLY_DISABLED),
    new ButtonBuilder()
      .setLabel('규정집 바로가기')
      .setEmoji({ id: '1544571673636773898' }) // <:Enchanted_Book:...>
      .setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${GUILD_ID}/${REALM_RULES_CHANNEL_ID}/${REALM_RULES_MESSAGE_ID}`),
  );

  return payload(card({
    color: REALM_COLOR,
    header: '마인크래프트 렐름 참가 신청',
    sub: '09/05 ~ 10/04 OPEN',
    thumb: `attachment://${THUMBNAIL_FILENAME}`,
    thumbAlt: '마인크래프트 렐름',
    blocks: [
      '> **<:apple:1544507302948634704> 신청 방법**\n**<:Book:1544331697049305098>신청하기** 버튼을 눌러 **마인크래프트 닉네임**을 제출해주세요.\n검토 후 결과를 DM으로 안내드려요.',
      '> **<:flag:1544635910757425183> 주의사항**\n**최신 릴리스**로 접속하셔야 렐름에 입장이 가능합니다.\n서버에 접속할 때는 반드시 **Java Edition**으로 접속해주세요. Bedrock Edition은 지원하지 않습니다.',
    ],
    footer: '@마크 역할이 있어야 규정집에 접근 가능합니다.',
    rows: [row],
  }), { files: [new AttachmentBuilder(THUMBNAIL_PATH, { name: THUMBNAIL_FILENAME })] });
}

// 규정집 메시지에 ✅류 반응을 남긴 유저 ID 캐시 — "신청하기" 클릭마다 채널/메시지/반응자
// 목록을 순차로 fetch(최대 3번의 API 호출)하던 예전 방식은, 그게 느려지면 상호작용 3초
// 응답 제한을 넘겨 showModal()이 "Unknown interaction"으로 실패하는 문제가 있었다. 이제는
// 봇 시작 시(initRulesAgreementCache) 한 번만 실제 반응자 목록을 읽어 채워두고, 이후엔
// messageReactionAdd/Remove 이벤트로만 갱신해 클릭 시점엔 API 호출 없이 동기로 확인한다.
const rulesAgreedUserIds = new Set();

// 봇 시작(onReady) 시 한 번 호출 — 규정집 메시지의 현재 반응자 목록으로 캐시를 채운다.
async function initRulesAgreementCache(client) {
  if (!REALM_OPEN) return; // 닫힌 동안엔 규정집 반응을 읽지 않는다
  if (!REALM_RULES_CHANNEL_ID || !REALM_RULES_MESSAGE_ID) return;

  const channel = await client.channels.fetch(REALM_RULES_CHANNEL_ID).catch(err => {
    console.error('렐름 규정집 채널 조회 실패(REALM_RULES_CHANNEL_ID 확인 필요):', err);
    return null;
  });
  if (!channel) return;

  const message = await channel.messages.fetch({ message: REALM_RULES_MESSAGE_ID, force: true }).catch(err => {
    console.error('렐름 규정집 메시지 조회 실패(REALM_RULES_MESSAGE_ID 확인 필요):', err);
    return null;
  });
  if (!message) return;

  const reactions = message.reactions.cache.filter(r => RULES_CHECK_EMOJIS.includes(r.emoji.name));
  for (const reaction of reactions.values()) {
    const users = await reaction.users.fetch().catch(err => {
      console.error('렐름 규정집 반응자 목록 조회 실패:', err);
      return null;
    });
    users?.forEach(u => rulesAgreedUserIds.add(u.id));
  }
}

// message/reaction이 partial일 수 있으므로(캐시에서 밀려난 메시지) 필요할 때만 fetch로 채운다.
function isRulesReaction(reaction) {
  return reaction.message.id === REALM_RULES_MESSAGE_ID
    && RULES_CHECK_EMOJIS.includes(reaction.emoji.name);
}

async function handleRealmRulesReactionAdd(reaction, user) {
  if (!REALM_OPEN || user.bot) return;
  if (!isRulesReaction(reaction)) return; // 규정집 ✅ 반응이 아니면 가져오지도 않는다(partial 이어도 메시지 id·이모지는 들어 있다)
  if (reaction.partial) {
    reaction = await reaction.fetch().catch(() => null);
    if (!reaction) return;
  }
  if (!isRulesReaction(reaction)) return;
  rulesAgreedUserIds.add(user.id);
}

async function handleRealmRulesReactionRemove(reaction, user) {
  if (!REALM_OPEN || user.bot) return;
  if (!isRulesReaction(reaction)) return; // 규정집 ✅ 반응이 아니면 가져오지도 않는다(partial 이어도 메시지 id·이모지는 들어 있다)
  if (reaction.partial) {
    reaction = await reaction.fetch().catch(() => null);
    if (!reaction) return;
  }
  if (!isRulesReaction(reaction)) return;
  rulesAgreedUserIds.delete(user.id);
}

// "신청하기" 클릭 시 뜨는 신청서 모달. 규칙 동의는 이제 반응 캐시(rulesAgreedUserIds)로 이미
// 확인했으므로 모달엔 닉네임만 받는다. 마인크래프트 닉네임은 자바 에디션 기준 최대 16자로 제한.
function buildRealmApplyModal() {
  return new ModalBuilder()
    .setCustomId('realm:modal')
    .setTitle('렐름 참가 신청서')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('mc_nickname')
          .setLabel('마인크래프트 닉네임 (Java Edition)')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('예: Notch')
          .setRequired(true)
          .setMaxLength(16),
      ),
    );
}

// 관리자 검토 채널에 올라가는 임베드. status에 따라 색/제목/버튼이 바뀐다.
// - pending: 승인/거절 버튼 표시
// - approved/rejected: 버튼 제거, 처리자 기록
// displayName/processedByName은 계정 태그가 아니라 서버 별명(GuildMember.displayName)을 넘긴다.
function buildRealmReviewPayload({ applicant, displayName, nickname, appliedAt, status = 'pending', processedByName = null }) {
  const statusMeta = {
    pending:  { title: '<:Compass:1544331496238882907> 검토 대기중', color: PENDING_COLOR },
    approved: { title: '<:Emerald:1544331499976007810> 승인됨', color: REALM_COLOR },
    rejected: { title: '<:Barrier:1544331503448625233> 거절됨', color: REJECTED_COLOR },
  }[status];

  const ts = Math.floor(appliedAt / 1000);

  // 닉네임·신청 일시는 아래 두 줄 그대로 다시 읽어 쓴다(readRealmReview) — 별도 저장소 없이 메시지가 상태를 들고 있다.
  const rows = status === 'pending'
    ? [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`realm:approve:${applicant.id}`).setLabel('승인').setEmoji({ id: '1544331499976007810' }).setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`realm:reject:${applicant.id}`).setLabel('거절').setEmoji({ id: '1544331503448625233' }).setStyle(ButtonStyle.Danger),
        ),
      ]
    : [];

  return payload(card({
    color: statusMeta.color,
    header: statusMeta.title,
    sub: `${displayName} 님의 렐름 신청서`,
    thumb: applicant.displayAvatarURL(),
    thumbAlt: displayName,
    blocks: [
      `${FIELD_NICKNAME}　**${nickname}**\n${FIELD_APPLIED_AT}　<t:${ts}:f>`,
    ],
    footer: processedByName ? `처리자: ${processedByName}` : undefined,
    rows,
  }));
}

// 검토 메시지에서 닉네임/신청 일시를 읽는다. 카드(현재 형식)와 예전 임베드(필드) 둘 다 읽는다.
function readRealmReview(message) {
  const legacy = message.embeds?.[0];
  if (legacy?.fields?.length) {
    return {
      nickname: legacy.fields.find(f => f.name === FIELD_NICKNAME)?.value ?? '알 수 없음',
      appliedAtText: legacy.fields.find(f => f.name === FIELD_APPLIED_AT)?.value ?? '',
    };
  }
  const lines = messageText(message).split('\n');
  const valueOf = (name) => {
    const line = lines.find(l => l.startsWith(name));
    return line ? line.slice(name.length).replace(/^[\s\u3000]+/, '') : '';
  };
  const nickname = valueOf(FIELD_NICKNAME).replace(/^\*\*(.*)\*\*$/, '$1');
  return { nickname: nickname || '알 수 없음', appliedAtText: valueOf(FIELD_APPLIED_AT) };
}

// 명단 메시지에는 패널.js의 "⚙️ 관리" 버튼과 같은 방식으로 진입 버튼 하나만 둔다.
// 실제 조작 버튼들은 이 버튼을 눌렀을 때 뜨는 ephemeral 관리 메뉴(buildRealmRosterAdminMenuPayload) 안에 있다.
function buildRealmRosterButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('realm:roster:menu').setLabel('관리').setEmoji({ id: '1544340150585262180' }).setStyle(ButtonStyle.Secondary),
  );
}

// "⚙️ 관리" 클릭 시 뜨는 ephemeral 메뉴 — 순서 변경/명단 새로고침은 두 번째 줄, 세 번째 줄엔
// 본서버 모집글에 게시된 신청서 패널을 그 자리에서 다시 그리는 버튼(APPLY_DISABLED 등 반영).
function buildRealmRosterAdminMenuPayload(notice) {
  return menu({
    color: REALM_COLOR,
    header: '<:OP:1544340150585262180> 명단 관리',
    sub: '편집 · 추가 · 제외 · 순서 변경',
    note: notice,
    rows: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('realm:roster:edit').setLabel('편집').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('realm:roster:add').setLabel('추가').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('realm:roster:kick').setLabel('제외').setStyle(ButtonStyle.Danger),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('realm:roster:move').setLabel('순서 변경').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('realm:roster:refresh').setLabel('새로고침').setStyle(ButtonStyle.Secondary),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('realm:roster:panelrefresh').setLabel('신청서 패널 새로고침').setStyle(ButtonStyle.Primary),
      ),
    ],
  });
}

// 검토 채널에 항상 하나만 유지되는 명단 메시지. 승인/거절이 있을 때마다 refreshRealmRosterMessage가
// 이 payload로 기존 메시지를 지우고 새로 올린다(ephemeral 아님 — 관리자 전원이 볼 수 있는 채널 메시지).
// 표(코드블록) 형태는 한글이 섞이면 디스코드 고정폭 폰트가 한글 글리프에서 폰트 대체가 일어나
// 열이 어긋나 보여서, 정렬에 기대지 않는 번호 목록으로 표시한다.
function buildRealmRosterMessagePayload(entries) {
  if (entries.length === 0) {
    return payload(card({
      color: REALM_COLOR,
      header: '<:flag2:1544677209426624552> 멤버 목록 (0명)',
      blocks: ['아직 승인된 멤버가 없습니다.'],
      rows: [buildRealmRosterButtons()],
    }));
  }

  const display = entries.slice(0, ROSTER_DISPLAY_LIMIT);
  const lines = display.map((e, i) => `**${i + 1}.** ${e.discordName ?? '알 수 없음'} — \`${e.nickname}\``);
  if (entries.length > ROSTER_DISPLAY_LIMIT) {
    lines.push(`\n_...외 ${entries.length - ROSTER_DISPLAY_LIMIT}명 더 있음_`);
  }

  return payload(card({
    color: REALM_COLOR,
    header: `<:flag2:1544677209426624552> 멤버 목록 (총 ${entries.length}명)`,
    blocks: [lines.join('\n')],
    rows: [buildRealmRosterButtons()],
  }));
}

// 유저 ID 입력칸 하나는 세 모달(추가/편집/제외)이 공통으로 쓰므로 빌더로 뽑아둔다.
function buildUserIdInput() {
  return new TextInputBuilder()
    .setCustomId('user_id')
    .setLabel('디스코드 유저 ID')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('예: 457437911869161472')
    .setRequired(true);
}

// "추가" 클릭 시 뜨는 모달 — 신청 절차 없이 관리자가 직접 명단에 유저를 등록한다.
function buildAddMemberModal() {
  return new ModalBuilder()
    .setCustomId('realm:roster:add_modal')
    .setTitle('멤버 수동 추가')
    .addComponents(
      new ActionRowBuilder().addComponents(buildUserIdInput()),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('nickname')
          .setLabel('마인크래프트 닉네임 (Java Edition)')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('예: Notch')
          .setRequired(true)
          .setMaxLength(16),
      ),
    );
}

// "편집" 클릭 시 뜨는 모달 — 유저 ID로 대상을 지정하고 새 닉네임을 입력한다.
function buildEditNicknameModal() {
  return new ModalBuilder()
    .setCustomId('realm:roster:edit_modal')
    .setTitle('닉네임 수정')
    .addComponents(
      new ActionRowBuilder().addComponents(buildUserIdInput()),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('nickname')
          .setLabel('새 마인크래프트 닉네임 (Java Edition)')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('예: Notch')
          .setRequired(true)
          .setMaxLength(16),
      ),
    );
}

// "제외" 클릭 시 뜨는 모달 — 유저 ID만 입력하면 명단에서 뺀다.
function buildKickModal() {
  return new ModalBuilder()
    .setCustomId('realm:roster:kick_modal')
    .setTitle('멤버 제외')
    .addComponents(new ActionRowBuilder().addComponents(buildUserIdInput()));
}

// "순서 변경" 클릭 시 뜨는 모달 — 유저 ID와 옮길 순번(1부터)을 입력한다.
function buildMoveModal() {
  return new ModalBuilder()
    .setCustomId('realm:roster:move_modal')
    .setTitle('순서 변경')
    .addComponents(
      new ActionRowBuilder().addComponents(buildUserIdInput()),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('position')
          .setLabel('옮길 순번 (1부터, 예: 1은 맨 앞)')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('예: 1')
          .setRequired(true),
      ),
    );
}

// config의 REALM_PANEL_CHANNEL_ID/REALM_PANEL_MESSAGE_ID가 가리키는, 이미 게시된 렐름 신청서
// 패널 메시지를 그 자리에서 최신 buildRealmPanelPayload()로 다시 그린다. APPLY_DISABLED를 바꾼 뒤
// 패널을 새로 게시하지 않고 갱신하는 용도(명단 관리 메뉴의 "신청서 패널 새로고침" 버튼에서 호출).
// 성공/실패 사유를 문자열로 돌려줘 호출부가 그대로 안내에 쓴다.
async function refreshRealmPanelMessage(client) {
  if (!REALM_PANEL_CHANNEL_ID || !REALM_PANEL_MESSAGE_ID) {
    return '패널 메시지가 config에 설정되지 않았습니다 (REALM_PANEL_CHANNEL_ID / REALM_PANEL_MESSAGE_ID).';
  }
  const channel = await client.channels.fetch(REALM_PANEL_CHANNEL_ID).catch(() => null);
  if (!channel) return '패널 채널을 찾을 수 없습니다 (REALM_PANEL_CHANNEL_ID 확인).';

  const message = await channel.messages.fetch(REALM_PANEL_MESSAGE_ID).catch(() => null);
  if (!message) return '패널 메시지를 찾을 수 없습니다 (REALM_PANEL_MESSAGE_ID 확인).';

  // buildRealmPanelPayload는 attachment:// 썸네일을 새로 첨부하므로, 기존 첨부는 비워 중복을 막는다.
  const payload = buildRealmPanelPayload(client);
  const edited = await message.edit({ ...payload, attachments: [] }).catch(err => {
    console.error('렐름 패널 메시지 갱신 실패:', err);
    return null;
  });
  return edited ? null : '패널 메시지 수정 중 오류가 발생했습니다 (봇 권한 확인).';
}

// 검토 채널(REALM_REVIEW_CHANNEL_ID)의 명단 메시지를 최신 상태로 갱신한다. 기존 메시지가 있으면
// 지우고 새로 올려서(맨 아래로) 채널에는 항상 명단 메시지가 하나만 존재하게 한다.
async function refreshRealmRosterMessage(client, guildId) {
  if (!REALM_REVIEW_CHANNEL_ID) return;
  const channel = await client.channels.fetch(REALM_REVIEW_CHANNEL_ID).catch(() => null);
  if (!channel) return;

  const oldId = getRosterMessageId(guildId);
  // ID만으로 바로 삭제한다(fetch 생략). 이미 지워졌거나 없으면 조용히 무시.
  if (oldId) await channel.messages.delete(oldId).catch(() => {});

  const entries = getApprovedRoster(guildId);
  const newMessage = await channel.send(buildRealmRosterMessagePayload(entries)).catch(err => {
    console.error('렐름 명단 메시지 게시 실패:', err);
    return null;
  });
  if (newMessage) setRosterMessageId(guildId, newMessage.id);
}

// 명단 메시지를 지우고 다시 올리지 않고 그 자리에서 최신 디자인으로 고쳐 쓴다(봇이 켜질 때·수동 최신화용).
// 기억해 둔 메시지가 없거나 지워졌으면 새로 한 번 올린다. 고친(올린) 개수를 돌려준다.
async function updateRealmRosterInPlace(client) {
  if (!REALM_REVIEW_CHANNEL_ID) return 0;
  const channel = await client.channels.fetch(REALM_REVIEW_CHANNEL_ID).catch(() => null);
  if (!channel) return 0;
  const guildId = channel.guildId;
  const oldId = getRosterMessageId(guildId);
  const message = oldId && await channel.messages.fetch(oldId).catch(() => null);
  if (message) {
    const ok = await message.edit(buildRealmRosterMessagePayload(getApprovedRoster(guildId))).then(() => true).catch(() => false);
    if (ok) return 1;
  }
  await refreshRealmRosterMessage(client, guildId);
  return 1;
}

// 렐름이 닫혔을 때 봇 시작 시 한 번 — 검토 채널의 명단 메시지와 본서버의 신청서 패널 메시지를 지운다.
// 명단 메시지 ID는 지운 뒤 비워서 다음 시작 때 다시 시도하지 않는다. 승인 명단 데이터 자체는 남긴다.
// 이미 지워진 메시지는 조용히 넘어간다. 지운 개수를 돌려준다.
async function removeClosedRealmPosts(client) {
  let removed = 0;
  if (REALM_REVIEW_CHANNEL_ID) {
    const channel = await client.channels.fetch(REALM_REVIEW_CHANNEL_ID).catch(() => null);
    const oldId = channel && getRosterMessageId(channel.guildId);
    if (oldId) {
      const ok = await channel.messages.delete(oldId).then(() => true).catch(err => err?.code === 10008); // 10008: 이미 없음
      if (ok) {
        setRosterMessageId(channel.guildId, null);
        removed++;
      }
    }
  }
  if (REALM_PANEL_CHANNEL_ID && REALM_PANEL_MESSAGE_ID) {
    const channel = await client.channels.fetch(REALM_PANEL_CHANNEL_ID).catch(() => null);
    if (channel && await channel.messages.delete(REALM_PANEL_MESSAGE_ID).then(() => true).catch(() => false)) removed++;
  }
  return removed;
}

// 승인/거절 결과 DM. 다른 알림 카드와 같은 모양(색 띠 → 제목 → 본문 → 안내 문구).
function buildRealmResultDm(status, nickname, processedByName) {
  const approved = status === 'approved';
  return payload(card({
    color: approved ? REALM_COLOR : REJECTED_COLOR,
    header: approved ? '<:MC:1544570096859742248> 렐름 신청 승인' : '<:MC:1544570096859742248> 렐름 신청 거절',
    blocks: [
      approved
        ? '<:Emerald:1544331499976007810> 렐름 참가 신청이 **승인**되었습니다!\n이제 렐름에 접속 가능합니다!'
        : '<:Barrier:1544331503448625233> 렐름 참가 신청이 **거절**되었습니다.',
      `<:Name_Tag:1544325806803652608> **닉네임**　\`${nickname}\`\n<:OP:1544340150585262180> **${approved ? '승인자' : '거절자'}**　\`${processedByName}\``,
    ],
    footer: approved ? '<:Book:1544331697049305098> 관리자가 승인 처리하여 자동으로 전송되었습니다.' : '<:Book:1544331697049305098> 관리자가 거절 처리하여 자동으로 전송되었습니다.',
  }));
}

// "마크" 신청서 모듈 — /관리 → 패널 게시(handlers/관리/패널.js)의 선택 메뉴에서 이 폼을 고르면
// buildRealmPanelPayload로 패널을 게시하고, 이후 버튼/모달 상호작용은 아래 핸들러들이 처리한다.
module.exports = {
  buildRealmPanelPayload,
  buildRealmApplyModal,
  buildRealmReviewPayload,
  buildRealmRosterMessagePayload, buildRealmRosterAdminMenuPayload, // 화면 모음·테스트용
  refreshRealmRosterMessage,
  refreshRealmPanelMessage,
  updateRealmRosterInPlace,
  removeClosedRealmPosts,
  buildRealmResultDm, // 화면 모음·테스트용
  readRealmReview,
};

// ── "🏰 신청하기" 버튼 → 신청서 모달 / "<:Emerald:1544331499976007810> 승인"·"❌ 거절" 처리 ('realm:' 프리픽스) ──
async function handleRealmButton(interaction) {
  if (!REALM_OPEN) return replyRealmClosed(interaction);
  if (interaction.customId === 'realm:apply') {
    if (APPLY_DISABLED) {
      await interaction.reply(quick('<:Barrier:1544331503448625233> **아직 신청을 받고 있지 않습니다.** 신청 시작일에 다시 시도해주세요.', { ephemeral: true }));
      return;
    }
    if (isApprovedMember(interaction.guildId, interaction.user.id)) {
      await interaction.reply(quick('<:Barrier:1544331503448625233> **이미 렐름 참가가 승인된 멤버입니다.**', { ephemeral: true }));
      return;
    }
    if (hasPendingApplication(interaction.guildId, interaction.user.id)) {
      await interaction.reply(quick('⚠️ **이미 제출한 신청서가 검토 대기중입니다.** 처리될 때까지 기다려주세요.', { ephemeral: true }));
      return;
    }
    if (!rulesAgreedUserIds.has(interaction.user.id)) {
      await interaction.reply(quick(`⚠️ **먼저 규정집 메시지에 ${RULES_CHECK_EMOJI} 이모지로 동의 표시를 해주세요.**`, { ephemeral: true }));
      return;
    }
    await interaction.showModal(buildRealmApplyModal());
    return;
  }

  if (interaction.customId.startsWith('realm:roster:')) {
    await handleRosterAdminButton(interaction);
    return;
  }

  const [, action, applicantId] = interaction.customId.split(':');
  if (action !== 'approve' && action !== 'reject') return;

  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('<:Barrier:1544331503448625233> **권한이 없습니다.**', { ephemeral: true }));
    return;
  }

  await interaction.deferUpdate();

  // 서버 별명(닉네임)을 쓰기 위해 GuildMember를 먼저 가져온다 — 성공하면 그 안의 .user를 그대로
  // 재사용해 users.fetch를 한 번 아낀다. 탈퇴 등으로 멤버가 없을 때만 계정을 따로 조회한다.
  const applicantMember = await interaction.guild.members.fetch(applicantId).catch(() => null);
  const applicant = applicantMember?.user
    ?? await interaction.client.users.fetch(applicantId).catch(() => null);
  if (!applicant) {
    await interaction.followUp(quick('⚠️ **신청자 정보를 찾을 수 없습니다.**', { ephemeral: true }));
    return;
  }
  const displayName = applicantMember?.displayName ?? applicant.username;
  const processedByName = interaction.member?.displayName ?? interaction.user.username;

  // 원본 임베드에서 닉네임/신청 일시를 그대로 읽어와 재사용한다(별도 저장소 없이 메시지 자체가 상태를 들고 있음).
  const { nickname, appliedAtText: appliedAtField } = readRealmReview(interaction.message);
  const appliedAt = (appliedAtField.match(/^<t:(\d+):f>$/)?.[1] ?? Math.floor(Date.now() / 1000)) * 1000;

  removePendingApplication(interaction.guildId, applicantId); // 처리 완료 — 승인이면 명단으로, 거절이면 재신청 가능하게

  if (action === 'approve') {
    addApprovedMember(interaction.guildId, applicantId, {
      nickname,
      discordName: displayName,
      approvedAt: Date.now(),
      approvedById: interaction.user.id,
    });
    await applicant.send(buildRealmResultDm('approved', nickname, processedByName)).catch(err => logRealmDmFailure(err, applicant));
  } else {
    removeApprovedMember(interaction.guildId, applicantId); // 승인 후 재처리로 거절된 경우 명단에서 제거
    await applicant.send(buildRealmResultDm('rejected', nickname, processedByName)).catch(err => logRealmDmFailure(err, applicant));
  }

  await interaction.editReply(
    buildRealmReviewPayload({
      applicant,
      displayName,
      nickname,
      appliedAt,
      status: action === 'approve' ? 'approved' : 'rejected',
      processedByName,
    }),
  );

  // 명단이 바뀌었으니(승인 추가/재거절로 제거) 검토 채널의 명단 메시지도 항상 최신 하나로 유지한다.
  await refreshRealmRosterMessage(interaction.client, interaction.guildId).catch(err => console.error('렐름 명단 메시지 갱신 실패:', err));
}

// ── 신청서 모달 제출 → 관리자 검토 채널에 임베드 전송 ────────────────────
async function handleRealmModal(interaction) {
  if (!REALM_OPEN) return replyRealmClosed(interaction);
  const nickname = interaction.fields.getTextInputValue('mc_nickname').trim();

  if (!REALM_REVIEW_CHANNEL_ID) {
    await interaction.reply(quick('⚠️ **검토 채널이 아직 설정되지 않았습니다.** 관리자에게 문의해주세요.', { ephemeral: true }));
    return;
  }

  const reviewChannel = await interaction.client.channels.fetch(REALM_REVIEW_CHANNEL_ID).catch(() => null);
  if (!reviewChannel) {
    await interaction.reply(quick('⚠️ **검토 채널을 찾을 수 없습니다.** 관리자에게 문의해주세요.', { ephemeral: true }));
    return;
  }

  const appliedAt = Date.now();
  const displayName = interaction.member?.displayName ?? interaction.user.username;
  await reviewChannel.send(buildRealmReviewPayload({ applicant: interaction.user, displayName, nickname, appliedAt, status: 'pending' }));
  addPendingApplication(interaction.guildId, interaction.user.id, { nickname, appliedAt });

  await interaction.reply(quick(`<:Emerald:1544331499976007810> **신청이 접수되었습니다.** (닉네임: \`${nickname}\`)\n검토 후 결과를 DM으로 안내드릴게요.`, { ephemeral: true }));
}

// ── 명단 메시지 관리 버튼("⚙️ 관리" 진입 버튼 + 메뉴 안의 "편집"·"추가"·"제외"·"순서 변경"·"새로고침"·"신청서 패널 새로고침", 'realm:roster:' 프리픽스) ──
async function handleRosterAdminButton(interaction) {
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('<:Barrier:1544331503448625233> **권한이 없습니다.**', { ephemeral: true }));
    return;
  }

  const sub = interaction.customId.split(':')[2];

  if (sub === 'menu') {
    await interaction.reply(asEphemeral(buildRealmRosterAdminMenuPayload()));
    return;
  }

  if (sub === 'refresh') {
    // refreshRealmRosterMessage는 API 호출 여러 번(채널/메시지 조회 → 삭제 → 재전송)이 걸려
    // 3초 응답 제한을 넘길 수 있으므로, 느린 작업 전에 먼저 defer로 상호작용을 확정해둔다.
    await interaction.deferUpdate();
    await refreshRealmRosterMessage(interaction.client, interaction.guildId).catch(err => console.error('렐름 명단 메시지 갱신 실패:', err));
    await interaction.editReply(buildRealmRosterAdminMenuPayload('<:Emerald:1544331499976007810> **명단을 새로고침했습니다.**'));
    return;
  }

  if (sub === 'panelrefresh') {
    // config의 REALM_PANEL_*이 가리키는 본서버 모집글의 신청서 패널 메시지를 그 자리에서 다시 그린다.
    // 채널/메시지 조회 + edit까지 API가 여러 번 이어지므로 먼저 defer.
    await interaction.deferUpdate();
    const error = await refreshRealmPanelMessage(interaction.client);
    await interaction.editReply(buildRealmRosterAdminMenuPayload(
      error
        ? `<:Barrier:1544331503448625233> **신청서 패널 새로고침 실패:** ${error}`
        : '<:Emerald:1544331499976007810> **신청서 패널을 새로고침했습니다.**',
    ));
    return;
  }

  // 편집/추가/제외/순서 변경 전부 셀렉트 메뉴 없이 모달 하나로 처리한다 — 유저 ID를 직접 입력.
  const modalBySub = { add: buildAddMemberModal, edit: buildEditNicknameModal, kick: buildKickModal, move: buildMoveModal };
  if (modalBySub[sub]) {
    await interaction.showModal(modalBySub[sub]());
  }
}

// 명단 관리 모달들이 공통으로 쓰는 "유저 ID로 대상 찾기" — 멘션(<@id>)을 붙여넣어도 숫자만 남긴다.
// 대상이 없거나(오탈자 등) 명단에 없으면 ephemeral 안내만 보내고 null을 반환한다.
// 호출부(handleRealmRosterModal)가 이미 deferReply를 끝낸 상태라 editReply로 응답한다.
async function resolveRosterTarget(interaction, { requireInRoster }) {
  const userId = interaction.fields.getTextInputValue('user_id').trim().replace(/\D/g, '');
  const user = await interaction.client.users.fetch(userId).catch(() => null);
  if (!user) {
    await interaction.editReply(quick('⚠️ **해당 ID의 유저를 찾을 수 없습니다.**'));
    return null;
  }
  if (requireInRoster && !isApprovedMember(interaction.guildId, userId)) {
    await interaction.editReply(quick('⚠️ **명단에서 해당 유저를 찾을 수 없습니다.**'));
    return null;
  }
  return { userId, user };
}

// ── 명단 관리 모달 제출("추가"·"편집"·"제외"·"순서 변경", 'realm:roster:' 프리픽스) ──
// 넷 다 유저/멤버 조회 + refreshRealmRosterMessage(채널·메시지 조회/삭제/재전송)까지
// API 호출이 여러 번 이어져 3초 응답 제한을 넘기기 쉬우므로, 맨 앞에서 먼저 deferReply로 확정해둔다.
async function handleRealmRosterModal(interaction) {
  if (!REALM_OPEN) return replyRealmClosed(interaction);
  if (!ADMIN_IDS.includes(interaction.user.id)) {
    await interaction.reply(quick('<:Barrier:1544331503448625233> **권한이 없습니다.**', { ephemeral: true }));
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  if (interaction.customId === 'realm:roster:add_modal') {
    const target = await resolveRosterTarget(interaction, { requireInRoster: false });
    if (!target) return;
    const nickname = interaction.fields.getTextInputValue('nickname').trim();

    const member = await interaction.guild.members.fetch(target.userId).catch(() => null);
    const discordName = member?.displayName ?? target.user.username;

    addApprovedMember(interaction.guildId, target.userId, {
      nickname,
      discordName,
      approvedAt: Date.now(),
      approvedById: interaction.user.id,
    });

    await refreshRealmRosterMessage(interaction.client, interaction.guildId).catch(err => console.error('렐름 명단 메시지 갱신 실패:', err));
    await interaction.editReply(quick(`<:Emerald:1544331499976007810> **${discordName}**님을 명단에 추가했습니다.`));
    return;
  }

  if (interaction.customId === 'realm:roster:edit_modal') {
    const target = await resolveRosterTarget(interaction, { requireInRoster: true });
    if (!target) return;
    const nickname = interaction.fields.getTextInputValue('nickname').trim();

    updateApprovedMemberNickname(interaction.guildId, target.userId, nickname);
    await refreshRealmRosterMessage(interaction.client, interaction.guildId).catch(err => console.error('렐름 명단 메시지 갱신 실패:', err));
    await interaction.editReply(quick('<:Emerald:1544331499976007810> **닉네임을 수정했습니다.**'));
    return;
  }

  if (interaction.customId === 'realm:roster:kick_modal') {
    const target = await resolveRosterTarget(interaction, { requireInRoster: true });
    if (!target) return;

    removeApprovedMember(interaction.guildId, target.userId);
    await refreshRealmRosterMessage(interaction.client, interaction.guildId).catch(err => console.error('렐름 명단 메시지 갱신 실패:', err));
    await interaction.editReply(quick('<:Barrier:1544331503448625233> **명단에서 제외했습니다.**'));
    return;
  }

  if (interaction.customId === 'realm:roster:move_modal') {
    const target = await resolveRosterTarget(interaction, { requireInRoster: true });
    if (!target) return;
    const position = parseInt(interaction.fields.getTextInputValue('position').trim(), 10);
    if (!Number.isInteger(position) || position < 1) {
      await interaction.editReply(quick('⚠️ **순번은 1 이상의 숫자로 입력해주세요.**'));
      return;
    }

    setApprovedMemberPosition(interaction.guildId, target.userId, position);
    await refreshRealmRosterMessage(interaction.client, interaction.guildId).catch(err => console.error('렐름 명단 메시지 갱신 실패:', err));
    await interaction.editReply(quick(`<:Emerald:1544331499976007810> **${position}번째로 순서를 옮겼습니다.**`));
  }
}

module.exports.handleRealmButton = handleRealmButton;
module.exports.handleRealmModal = handleRealmModal;
module.exports.handleRealmRosterModal = handleRealmRosterModal;
module.exports.initRulesAgreementCache = initRulesAgreementCache;
module.exports.handleRealmRulesReactionAdd = handleRealmRulesReactionAdd;
module.exports.handleRealmRulesReactionRemove = handleRealmRulesReactionRemove;
