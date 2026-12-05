// 레벨복구.js — 레이드 벌칙(일반 레이드 토벌 실패·블랙월/알바트리온 패배·블랙월 대기 차감)이 XP를 0까지 깎던 시절에
// 떨어진 레벨을 봇이 켜질 때 딱 한 번 되돌린다. (지금은 deductXpFromAll이 레벨 시작점에서 멈춰서 다시 생기지 않는다.)
//
// 기준: 봇이 보낸 레벨업 축하 메시지 "<@유저>님이 N레벨을 달성했어요"에 남아 있는 그 유저의 최고 레벨.
// 지금 레벨이 그보다 낮으면 그 레벨의 시작 XP(xpForLevelStart)로 올린다. 이미 그 레벨 이상이면 건드리지 않는다.
//  - 축하 메시지 위치: 2026-08-03부터 놀이터(LEVEL_UP_ANNOUNCE_CHANNEL_ID). 그 전(07-23~08-03)엔 XP 채널(메인·TTS)에 보냈다.
//    문구는 일반 글자 → 카드(컴포넌트 V2)로 바뀌었지만 "<@id>님이 (**)N레벨(**)" 모양은 같아 한 정규식으로 읽는다.
//  - 랭킹 1~34위(복구 직전 XP 기준, /랭킹과 같은 순서)는 되돌리지 않는다 — 35위부터 복구.
//  - XP 지급 정지 유저(/xp에서 개별 정지 — 악용 등으로 관리자가 막아 둔 사람)는 되돌리지 않는다.
//  - 레벨 시스템 제외 서버(테스트 서버)는 건너뛴다.
// 끝나면 DB/level-restore.json에 누구를 얼마에서 얼마로 올렸는지 남기고, 그 파일이 있으면 다시 돌지 않는다
// (그 뒤 내기·관리자 조정으로 내려간 레벨까지 다음 재시작에 되돌려 버리지 않게).
// 채널을 읽다 실패하면 아무것도 바꾸지 않고 기록도 남기지 않아 다음 재시작 때 다시 시도한다.

const fs = require('fs');
const path = require('path');
const { logSystem, logError, userLabel } = require('../공통/로그');
const { writeJsonIfChanged } = require('../공통/저장');
const { isExcludedGuild, LEVEL_UP_ANNOUNCE_CHANNEL_ID, XP_CHANNEL_ID, XP_TTS_CHANNEL_IDS } = require('../../config');
const lv = require('./레벨링');

const RECORD_PATH = path.join(__dirname, '..', '..', 'DB', 'level-restore.json');

const KST = '+09:00';
const LEVEL_SYSTEM_START = Date.parse(`2026-07-23T00:00:00${KST}`); // 레벨 시스템이 들어온 날 — 이보다 오래된 메시지는 볼 필요 없다
const ANNOUNCE_CHANNEL_SPLIT = Date.parse(`2026-08-04T00:00:00${KST}`); // 축하 채널이 놀이터로 옮겨진 다음 날(여유 하루)

const DISCORD_EPOCH = 1420070400000n;
const snowflakeAt = (ms) => String((BigInt(ms) - DISCORD_EPOCH) << 22n);

const LEVEL_UP_RE = /<@!?(\d{15,21})>님이 \*{0,2}(\d{1,4})레벨/g;

// 메시지 하나에서 레벨업 축하 문구를 전부 찾아 [userId, level] 목록으로 돌려준다(일반 글자·임베드·카드 모두).
function levelUpsInMessage(message) {
  const parts = [message.content ?? ''];
  for (const e of message.embeds ?? []) parts.push(e.description ?? '', e.title ?? '');
  for (const c of message.components ?? []) parts.push(JSON.stringify(c?.toJSON?.() ?? c));
  const found = [];
  for (const m of parts.join('\n').matchAll(LEVEL_UP_RE)) found.push([m[1], Number(m[2])]);
  return found;
}

// 채널을 최신 → 과거로 100개씩 훑으며 봇이 보낸 축하 메시지에서 유저별 최고 레벨을 모은다.
// before를 주면 그 시각 이전부터 시작한다. 채널이 없거나(삭제됨) 못 보는 채널이면 건너뛴 것으로 돌려준다.
async function scanChannel(client, channelId, { before = null, maxByGuild, stats }) {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.messages) { stats.skippedChannels.push(channelId); return; }
  const guildMax = maxByGuild[channel.guildId] ??= {};
  let cursor = before ? snowflakeAt(before) : undefined;
  for (;;) {
    // 실패(네트워크·권한)는 그대로 던져서 이번 복구를 통째로 미룬다 — 일부만 읽고 적용하면 덜 올려 주게 된다.
    const batch = await channel.messages.fetch({ limit: 100, ...(cursor ? { before: cursor } : {}), cache: false });
    if (!batch.size) break;
    let oldest = null;
    for (const message of batch.values()) {
      if (!oldest || message.createdTimestamp < oldest.createdTimestamp) oldest = message;
      stats.messages++;
      if (message.author?.id !== client.user.id || message.createdTimestamp < LEVEL_SYSTEM_START) continue;
      for (const [userId, level] of levelUpsInMessage(message)) {
        stats.levelUps++;
        if (level > (guildMax[userId] ?? 0)) guildMax[userId] = level;
      }
    }
    if (batch.size < 100 || oldest.createdTimestamp < LEVEL_SYSTEM_START) break;
    cursor = oldest.id;
  }
}

// 랭킹(/랭킹과 같은 순서, 복구 직전 XP 기준) 1~34위는 복구하지 않는다 — 35위부터 복구.
const PROTECTED_TOP_RANK = 34;

// 유저별 최고 레벨과 지금 XP를 비교해 내려가 있는 사람만 그 레벨 시작 XP로 올린다. 바꾼 목록을 돌려준다.
function applyRestore(maxByGuild) {
  const restored = [];
  const skippedFrozen = [];
  const skippedTop = [];
  for (const [guildId, users] of Object.entries(maxByGuild)) {
    if (!guildId || isExcludedGuild(guildId)) continue;
    // 순위는 복구를 하나도 적용하기 전에 한 번만 정한다(복구하면서 순위가 밀려 결과가 순서에 따라 달라지지 않게).
    const topRank = new Map(lv.getLeaderboard(guildId, PROTECTED_TOP_RANK).map(e => [e.userId, e.rank]));
    for (const [userId, maxLevel] of Object.entries(users)) {
      const oldXp = lv.getXp(guildId, userId);
      if (lv.levelFromXp(oldXp).level >= maxLevel) continue;
      if (topRank.has(userId)) { skippedTop.push({ guildId, userId, rank: topRank.get(userId), maxLevel, oldXp }); continue; }
      if (lv.isUserXpFrozen(guildId, userId)) { skippedFrozen.push({ guildId, userId, maxLevel, oldXp }); continue; }
      const r = lv.setXp(guildId, userId, lv.xpForLevelStart(maxLevel));
      restored.push({ guildId, userId, oldXp: r.oldXp, newXp: r.newXp, oldLevel: r.oldLevel, newLevel: r.newLevel });
    }
  }
  return { restored, skippedFrozen, skippedTop };
}

let running = false;
// 봇 시작 때 기다리지 않고 부른다(채널을 훑는 데 몇 분 걸릴 수 있음). 이미 했으면 바로 끝난다.
async function restoreLostLevelsOnce(client, { recordPath = RECORD_PATH } = {}) {
  if (running || fs.existsSync(recordPath)) return { skipped: true };
  if (!lv.isLevelsLoaded()) return { skipped: true }; // levels.json을 못 읽은 상태에선 저장도 안 되니 다음 재시작에 다시
  running = true;
  try {
    const maxByGuild = {};
    const stats = { messages: 0, levelUps: 0, skippedChannels: [] };
    await scanChannel(client, LEVEL_UP_ANNOUNCE_CHANNEL_ID, { maxByGuild, stats });
    for (const id of [XP_CHANNEL_ID, ...XP_TTS_CHANNEL_IDS]) {
      if (id === LEVEL_UP_ANNOUNCE_CHANNEL_ID) continue;
      await scanChannel(client, id, { before: ANNOUNCE_CHANNEL_SPLIT, maxByGuild, stats });
    }
    const { restored, skippedFrozen, skippedTop } = applyRestore(maxByGuild);
    lv.saveLevels();
    writeJsonIfChanged(recordPath, { doneAt: new Date().toISOString(), ...stats, restored, skippedTop, skippedFrozen });
    for (const r of restored) {
      logSystem({ 유형: 'XP 지급', 유저: userLabel(r.userId), 내용: `레벨 복구(레이드 벌칙으로 잃은 레벨) Lv.${r.oldLevel} → Lv.${r.newLevel} (${r.oldXp} → ${r.newXp} XP)` });
    }
    logSystem({
      유형: 'XP 지급',
      내용: `레벨 복구 완료 — 메시지 ${stats.messages}개 · 레벨업 기록 ${stats.levelUps}건 확인, ${restored.length}명 복구`
        + (skippedTop.length ? `, 랭킹 1~${PROTECTED_TOP_RANK}위 ${skippedTop.length}명 제외` : '')
        + (skippedFrozen.length ? `, XP 지급 정지 ${skippedFrozen.length}명 제외` : '')
        + (stats.skippedChannels.length ? `, 못 읽은 채널 ${stats.skippedChannels.join(', ')}` : ''),
    });
    return { restored, skippedTop, skippedFrozen, stats };
  } catch (err) {
    console.error('레벨 복구 실패(다음 재시작 때 다시 시도):', err);
    logError('레벨 복구', '레벨 복구 실패 — 아무것도 바꾸지 않았고 다음 재시작 때 다시 시도', err);
    return { error: err };
  } finally {
    running = false;
  }
}

module.exports = { restoreLostLevelsOnce, levelUpsInMessage, applyRestore, RECORD_PATH, PROTECTED_TOP_RANK };
