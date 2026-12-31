// 레이드/index.js — 레이드: 하루~이틀마다(무작위) 놀이터에 몬스터가 출현해 XP 시스템을 멈춰 세우고,
// 4인 선착순 파티가 턴제로 토벌하면 다시 풀린다. 전투 규칙·몬스터 데이터는 전투.js, 패널 그림은
// 그림.js에 있고, 이 파일은 출현 스케줄·화면 조립·버튼·타이머·XP 정지/보상을 맡는다.
//
// 흐름: 출현(XP 정지) → 모집 대기 1시간(역할 선택, 4명 차면 즉시 시작, 아무도 없으면 도주) → 턴제 전투(제한 20분)
//       → 토벌 성공(보상 XP) / 전멸·시간 초과·무참가(몬스터 도주) → XP 정지 해제.
//
// 화면: 게임 화면처럼 — 그림 한 장이 곧 게임 화면이고(몬스터·카드 상태 리본·지난 턴 말풍선·피해 숫자),
// 그 아래에는 컨테이너(임베드 창) 안에 실시간 타이머 한 줄(<t:..:R> — 디스코드 앱이 알아서 줄여 보여줘 봇이 고칠
// 필요가 없다)과 버튼만 둔다. 누가 행동을 고를 때마다 카드 리본이 바뀌도록 그림을 다시 그린다
// (화면 대기열이 300ms 모아 한 번에). 그림을 못 그리는 환경이면 같은 정보를 글자로 대신 보여준다.
//
// 반응 속도: 버튼 응답(interaction.update)으로 바로 화면을 고친다. 마지막 파티원이 행동을 고르면
// 그 응답 안에서 턴을 계산해 결과까지 한 번에 그린다. 타이머로 넘어가는 턴만 message.edit을 쓴다.
// 진행 상태(모집 파티·마감 시각·전투)는 화면을 고칠 때마다 DB/raid.json에 같이 저장해(바뀐 게 없으면 안 씀),
// 업데이트로 봇을 재시작해도 같은 메시지에서 이어서 진행한다.

const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MediaGalleryBuilder, MediaGalleryItemBuilder,
  ComponentType,
} = require('discord.js');
const { applyXp, deductXpFromAll, isExcludedGuild, announceLevelUp, setRaidXpFrozen } = require('../레벨/레벨링');
const { KST_OFFSET_MS } = require('../공통/시간');
const { GUILD_ID, PLAYGROUND_CHANNEL_ID, ADMIN_IDS } = require('../../config');
const { logSystem, logError, userLabel } = require('../공통/로그');
const { raidRules, isPersistent, lostShown, waitedNow, drainTick } = require('./상주');
const { difficultySize } = require('./규칙');
const { card, payload: cardPayload, notice } = require('../공통/카드');
const { writeJsonIfChanged } = require('../공통/저장');
const { grantHackTool, HACK_TOOL_NAME, hackToolWith, hackToolEmoji } = require('../게임/아이템');
const { GATEWAY_NAME, gatewayEmoji, grantGateway } = require('../게임/아이템');
const { REROLL_NAME, REROLL_DESC, rerollEmoji, grantReroll } = require('../게임/아이템');
const { displayNameFromInteraction } = require('../공통/이름');
const {
  PLAYER_MAX_HP, POTIONS_PER_BATTLE, POTION_HEAL, GUARD_DAMAGE_RATE, ROLES, ROLE_ORDER, rolesOfMonster, roleTitle, ACTIONS, MONSTERS, HARD_MONSTERS, ALL_MONSTERS,
  monsterModule, findMonsterExport, createBattle, rebindAmbush, checkChoice, choose, allChosen, resolveTurn,
  isErrored, errorTurnsLeft, isVulnerable, vulnTurnsLeft, isDoomed,
  isStunned, slowTurnsLeft, isShielded, isPowered, poisonTurnsLeft, poisonStacks, poisonDamage, isConfused, chillStacks, isFeared, isPhased, isStenched, stenchTurnsLeft, minionsAlive, isWeak, weakTurnsLeft, telegraphText, isWarnIntent, minusPct, contribution,
} = require('./전투');
const { warmUp } = require('./그림');
const { turnMs } = require('./턴연출');
const painter = require('../공통/그림일꾼');
const { prepare, media } = require('../공통/미리올리기');

// ── 설정 ────────────────────────────────────────────────────────
const SPAWN_INTERVAL_DAYS = [1, 2]; // 출현 간격(일) 최소~최대. 매번 이 안에서 무작위로 뽑은 날 뒤, 아래 시간대 중 무작위 시각
// 출현 시간대(KST, [시작 시, 끝 시]). 끝이 24 넘으면 다음 날 새벽까지. 시작한 날의 요일로 평일/주말을 정한다.
const SPAWN_WINDOW_WEEKDAY = [18, 27]; // 평일(월~금) 18:00 ~ 다음 날 03:00
const SPAWN_WINDOW_WEEKEND = [12, 29]; // 주말(토·일) 12:00 ~ 다음 날 05:00
const MAX_MANUAL_SPAWN_AHEAD_DAYS = 30; // 관리자가 출현 시각을 직접 정할 때 최대 며칠 뒤까지(오타로 몇 년 뒤가 되는 것만 막음)
const RECRUIT_MS = 60 * 60 * 1000;  // 출현 후 모집 대기 시간 — 그동안 아무도 참가하지 않으면 몬스터 자동 도주
const TURN_MS = 60 * 1000;          // 턴당 행동 선택 시간(못 고르면 자동 공격)
const AMBUSH_EXPLODE_MS = 5500;     // 습격 착지 폭발 장면 시간
// 턴 결과 화면을 보여 주는 시간: 몬스터 ui.resultMsByMove[기술키] → ui.resultMs → RESULT_MS 순. 기술마다 연출 길이가 달라 일반 공격 뒤가 늘어지지 않게 한다.
function resultMsFor(battle) {
  const ui = battle.monster.ui, mv = battle.lastTurn?.monsterMoveKey;
  return (mv && ui?.resultMsByMove?.[mv]) ?? ui?.resultMs ?? RESULT_MS;
}
const AMBUSH_CALM_MS = 4500;        // 폭발 뒤 마지막(잔잔한) 장면 시간 — 습격 착지 턴의 결과 화면은 둘을 합쳐 보여 준다
const WARN_HOLD_MS = 5000;           // 모두 행동 불가(기절·빙결)여도 '방어하세요' 예고(습격·필살기) 화면은 이 시간만큼 보여 준 뒤 진행
const AMBUSH_STAGE_MS = 1000;       // (미사용 상수 유지)
// 움직이는 그림으로 보여 주는 턴: 사람들 화면에 그림이 뜨기까지(크기만큼 더) + 움직이는 시간 + 다 움직인 뒤 결과를 읽는 시간. 위의 시간보다 짧지는 않게 한다
const MOVE_LOAD_MS = 600, MOVE_BYTES_PER_MS = 1500, MOVE_READ_MS = 2000, MOVE_CLEAR_MS = 600;
const READY_MS = 150;               // 턴 연출이 이 시간 안에 준비되면(미리 그려 둔 경우) '진행 중' 글자를 거치지 않고 바로 보여 준다
const CLIP_KEEP_MS = 60_000;        // 미리 올려 둔 턴 연출을 쓴 뒤 보관 글을 남겨 두는 시간
const UPLOAD_WAIT_MS = 8000;        // 그림이 이 시간 안에 안 올라가면 기다리지 않고 진행한다
const RESULT_MS = 4500;             // 턴 결과 화면을 보여주는 시간 — 그동안 버튼이 꺼지고, 끝나면 다음 턴 선택 화면으로(3.5초는 짧다는 사용자 요청으로 4.5초)
const BATTLE_LIMIT_MS = 20 * 60 * 1000; // 전투 제한 시간 — 넘기면 몬스터 도주
const PARTY_MAX = 4;
// 속성 직업 몬스터(알바트리온)도 인원이 모자라도 시작할 수 있다(전원 필수 아님).
const needsFullParty = () => false; // 알바트리온도 다른 레이드처럼 인원이 적어도 시작할 수 있다(전원 필수 아님)
const CLEAR_XP = 300;               // 토벌 성공 시 파티원 1인당
const MVP_BONUS_XP = 100;           // 기여도 1위(피해 + 회복·부활 + 막아 준 피해, 레이드전투.js의 contribution) 추가 보상
// 토벌 실패(전멸·시간 초과·무참가로 도주) 시 서버의 모든 유저가 잃는 XP — 레이드마다 이 범위에서 무작위 하나(모두 같은 값)
const FAIL_PENALTY_XP_MIN = 50;
const FAIL_PENALTY_XP_MAX = 200;
const PENALTY_OUTCOMES = new Set(['wipe', 'timeout', 'noshow']);
const rollPenaltyXp = () => FAIL_PENALTY_XP_MIN + Math.floor(Math.random() * (FAIL_PENALTY_XP_MAX - FAIL_PENALTY_XP_MIN + 1));
const isRerollRaid = (r) => raidRules(r)?.mvpItem === 'reroll'; // 알바트리온: 역린 보상(화면에는 XP만 표시)
const clearXpOf = (r) => raidRules(r)?.clearXp ?? CLEAR_XP;
const mvpBonusOf = (r) => raidRules(r)?.mvpBonusXp ?? MVP_BONUS_XP;
const SCHEDULER_TICK_MS = 60 * 1000;
// 남은 시간 표시(00:52:30)를 글자만 고쳐 갱신하는 주기. 디스코드는 채널당 메시지 수정이 대략 5초에 5번까지라
// 1초마다는 불가능하고 버튼 반응까지 밀린다 — 모집(최대 1시간)은 10초, 전투 턴(60초)은 5초마다.
const COUNTDOWN_TICK_MS = { recruit: 10 * 1000, battle: 5 * 1000 };
const PNG_NAME = 'raid.png', GIF_NAME = 'raid.gif';
const HELP_DELETABLE_MS = 15 * 60 * 1000; // 디스코드가 비공개 응답을 지우게 해 주는 시간(응답 토큰 유효 15분)

const STATE_PATH = path.join(__dirname, '..', '..', 'DB', 'raid.json');

// 디스크 상태: { autoSpawn, nextSpawnAt, nextMonsterId, active: { [guildId]: 진행 중인 레이드 } }
// nextMonsterId: 다음 자동 출현 때 나올 몬스터(일정을 잡을 때 무작위로 미리 정하고, 관리자가 /관리 → XP 관리에서 바꿀 수 있음).
// autoSpawn: 본서버 자동 출현 가동 여부(/관리 → XP 관리에서 켜고 끔). 값이 없으면 중지로 본다.
// active[guildId] = { channelId, messageId, monsterId, phase, recruitEndsAt, party, battle?, battleStartedAt?, battleEndsAt? }
// (battle은 몬스터 객체를 뺀 전투 상태). 켜질 때 남아 있으면 그 메시지에서 레이드를 이어간다(resumeRaid).
// 예전 버전이 남긴 { channelId, messageId }뿐인 기록은 메시지에 적힌 남은 시간으로 모집만 이어가고,
// 이어갈 수 없으면(전투 중이었거나 메시지가 없으면) '봇 점검으로 사라졌다'로 정리한다.
function loadState() {
  let st = null;
  try {
    if (fs.existsSync(STATE_PATH)) st = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch (err) {
    console.error('raid.json 읽기 실패(새로 시작):', err);
  }
  st = { autoSpawn: false, nextSpawnAt: null, nextMonsterId: null, active: {}, ...st };
  // 예전 형식(레이드 하나: { guildId, channelId, messageId })이면 서버별 형식으로 옮긴다.
  if (!st.active) st.active = {};
  else if (st.active.guildId) st.active = { [st.active.guildId]: { channelId: st.active.channelId, messageId: st.active.messageId } };
  return st;
}
function saveState(state) {
  try {
    writeJsonIfChanged(STATE_PATH, state);
  } catch (err) {
    console.error('raid.json 저장 실패:', err);
    logError('저장 오류', 'raid.json 저장 실패 — 레이드 출현 일정이 재시작 후 어긋날 수 있음', err);
  }
}
let state = loadState();

// 진행 중인 레이드는 서버(길드)마다 따로 — 테스트 서버에서 띄운 레이드와 본서버 레이드는 서로 막지 않는다.
const raids = new Map(); // guildId → r
const isCurrent = (r) => raids.get(r.guildId) === r;

// ── 출현 시각 계산 ──────────────────────────────────────────────
function kstDayStartUtc(epochMs, addDays = 0) {
  const kst = new Date(epochMs + KST_OFFSET_MS);
  return Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() + addDays) - KST_OFFSET_MS;
}
// 그 날(KST 0시 기준 epoch)에 시작하는 출현 시간대 [시작, 끝) epoch ms
function spawnWindowOfDay(dayStartUtc) {
  const dow = new Date(dayStartUtc + KST_OFFSET_MS).getUTCDay(); // 0=일 … 6=토
  const [startH, endH] = dow === 0 || dow === 6 ? SPAWN_WINDOW_WEEKEND : SPAWN_WINDOW_WEEKDAY;
  return [dayStartUtc + startH * 3600_000, dayStartUtc + endH * 3600_000];
}
function randomTimeInWindow(dayStartUtc) {
  const [start, end] = spawnWindowOfDay(dayStartUtc);
  return start + Math.floor(Math.random() * (end - start));
}
// 다음 자동 출현 몬스터는 일정을 잡을 때 등록된 몬스터 중 무작위로 미리 정한다(/관리 → XP 관리에 '다음 몬스터'로 보이고 바꿀 수 있게).
const randomPool = () => MONSTERS.filter(m => !m.testOnly); // 시험 중(testOnly)인 몬스터는 무작위·자동 출현에서 뺀다(관리자가 직접 고를 때만)
const randomMonsterId = () => { const pool = randomPool(); return pool.length ? pool[Math.floor(Math.random() * pool.length)].id : null; };
// 주말(금요일 저녁 시간대 ~ 일요일 시간대) 자동 출현은 고난이도 몬스터 중에서 뽑는다. 새벽(다음 날 05시 전)은 전날 시간대로 본다.
const WEEKEND_DAYS = [5, 6, 0]; // 금 · 토 · 일 (KST)
const isWeekendSpawn = (epochMs) => WEEKEND_DAYS.includes(new Date(epochMs + KST_OFFSET_MS - 5 * 3600_000).getUTCDay());
const hardPool = () => HARD_MONSTERS.filter(m => !m.testOnly);
function pickAutoMonsterId(epochMs) {
  const pool = isWeekendSpawn(epochMs) ? hardPool() : [];
  return pool.length ? pool[Math.floor(Math.random() * pool.length)].id : randomMonsterId(); // 고난이도가 없으면 일반 몬스터
}
// 출현 시각이 바뀌어 주말/평일이 달라졌으면 그에 맞게 몬스터를 다시 뽑는다(같으면 관리자가 고른 몬스터 유지)
function fitMonsterToTime() {
  const cur = [...MONSTERS, ...HARD_MONSTERS].find(m => m.id === state.nextMonsterId);
  if (!cur || !!cur.hard !== (isWeekendSpawn(state.nextSpawnAt) && hardPool().length > 0)) state.nextMonsterId = pickAutoMonsterId(state.nextSpawnAt);
}
const validMonsterId = (id) => ([...MONSTERS, ...HARD_MONSTERS].some(m => m.id === id) ? id : null); // 고난이도도 관리자가 직접 고르면 유효
function scheduleNextSpawn(fromMs = Date.now()) {
  const [minDays, maxDays] = SPAWN_INTERVAL_DAYS;
  const days = minDays + Math.floor(Math.random() * (maxDays - minDays + 1));
  state.nextSpawnAt = randomTimeInWindow(kstDayStartUtc(fromMs, days));
  state.nextMonsterId = pickAutoMonsterId(state.nextSpawnAt);
  saveState(state);
}
// 봇이 꺼져 있던 사이 출현 시각을 한참 넘겼으면(새벽에 켜지는 등) 그 자리에서 바로 띄우지 않고
// 오늘 남은 시간대(없으면 내일 시간대)의 무작위 시각으로 다시 잡는다.
function rescheduleOverdue(now = Date.now()) {
  // 어제 시작해 새벽까지 이어지는 시간대, 오늘, 내일 순으로 아직 30분 넘게 남은 첫 시간대를 쓴다
  for (const add of [-1, 0, 1]) {
    const [start, end] = spawnWindowOfDay(kstDayStartUtc(now, add));
    if (now < end - 30 * 60_000) {
      const from = Math.max(now, start);
      state.nextSpawnAt = from + Math.floor(Math.random() * (end - from));
      fitMonsterToTime();
      saveState(state);
      return;
    }
  }
}

// ── 화면 ────────────────────────────────────────────────────────
const ts = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;
// 마감까지 남은 시간 → withHours면 항상 '00:52:30', 아니면 1시간 미만일 때 '04:30'
function clock(deadline, withHours = false) {
  const sec = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const two = (n) => String(n).padStart(2, '0');
  return withHours || hh > 0 ? `${two(hh)}:${two(mm)}:${two(ss)}` : `${two(mm)}:${two(ss)}`;
}
// 컨테이너(임베드 창) 왼쪽 색 줄: 모집 빨강 · 전투 금색 · 분노 빨강 · 클리어 초록 · 그 외 종료 회색
const ACCENT = { recruit: 0xED4245, battle: 0xD9A93F, rage: 0xED4245, clear: 0x57F287, end: 0x4E5058 };
// 몬스터 데이터에 ui.accent("#RRGGBB")가 있으면 모집·전투·결과 카드 색 띠를 전부 그 색으로(블랙월 짙은 빨강 · 알바트리온 불씨빛)
const accentOf = (r, accent) => { const a = r?.monster?.ui?.accent; return a ? parseInt(a.slice(1), 16) : accent; };

function bar(value, max, length) {
  const filled = Math.max(0, Math.min(length, Math.round((value / max) * length)));
  return '▰'.repeat(filled) + '▱'.repeat(length - filled);
}

// 컨테이너(임베드 창) 하나 안에 그림 → 글자 → 버튼을 담는다. sections: [{ text } | { separator } | { row }]
// image: { png } 또는 { gif } 새 그림 첨부 / { url } 지난번 올린 그림 재사용 / null 그림 없음.
function assemble(accent, image, sections) {
  const container = new ContainerBuilder().setAccentColor(accent);
  const fresh = image?.gif ? media(image.gif, GIF_NAME) : image?.png ? media(image.png, PNG_NAME) : null;
  const mediaUrl = fresh?.src ?? image?.url;
  if (mediaUrl) container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(mediaUrl)));
  for (const s of sections) {
    if (s.text) container.addTextDisplayComponents(new TextDisplayBuilder().setContent(s.text));
    else if (s.separator) container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    else if (s.row) container.addActionRowComponents(s.row);
  }
  const payload = { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
  // 새 그림을 올릴 때는 이전 첨부를 지우고 교체한다. 글자만 고칠 때는 첨부를 건드리지 않아 기존 그림이 남는다.
  if (fresh) { payload.files = fresh.files; payload.attachments = []; }
  else if (image === null) payload.attachments = [];
  return payload;
}

// redraw면 새로 그리고(render: PNG 또는 { gif }), 아니면 지난번 그림을 재사용한다. 그림을 못 그리면 null(글자 화면).
// 재사용할 때 디스코드 그림 주소를 못 읽어왔으면 첨부 파일 이름으로 가리킨다(첨부는 그대로 남아 있다).
async function pickImage(r, redraw, render) {
  if (!redraw) {
    // 디스코드가 돌려준 CDN 주소를 다시 넣으면 '외부 링크 그림'으로 취급돼 수정할 때마다 다시 불러와
    // 그림이 깜빡였다(타이머가 5~10초마다 바뀔 때마다). 첨부 파일 이름으로 가리키면 이미 붙어 있는
    // 같은 첨부를 그대로 쓴다(글자만 고칠 때는 attachments를 보내지 않아 첨부가 유지된다).
    return r.imageSrc ? { url: r.imageSrc } : null;
  }
  const drawn = await render(), image = Buffer.isBuffer(drawn) ? { png: drawn } : drawn;
  r.imageSrc = !image ? null : image.gif ? media(image.gif, GIF_NAME).src : `attachment://${PNG_NAME}`;
  return image;
}

// 보낸/고친 메시지에서 디스코드가 붙여준 그림 주소를 기억해, 다음 글자만 고치는 응답에 재사용한다.
function rememberImageUrl(r, message) {
  try {
    const top = (message?.components ?? []).map(c => c.toJSON?.()).filter(Boolean);
    const all = top.flatMap(c => (c.type === ComponentType.Container ? c.components : [c]));
    const gallery = all.find(c => c?.type === ComponentType.MediaGallery);
    r.imageUrl = gallery?.items?.[0]?.media?.url ?? null;
  } catch {
    r.imageUrl = null;
  }
}

// 깨진 글자: 한글·영문·숫자 중 일부(rate)를 ▒░▓#? 로 바꾼다. 5초마다 모양이 바뀌어 대기창이 계속 깨져 보인다(salt 로 줄마다 다르게).
function glitchStr(str, rate = 0.08, salt = 1) {
  let seed = ((Math.floor(Date.now() / 5000) * 2654435761 + salt * 40503) >>> 0) || 1;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const bad = ['▒', '░', '▓', '#', '?'];
  return [...str].map(ch => (/[가-힣A-Za-z0-9]/.test(ch) && rnd() < rate ? bad[Math.floor(rnd() * bad.length)] : ch)).join('');
}
const glitchCode = () => { let seed = (Math.floor(Date.now() / 5000) >>> 0) || 1; const h = '0123456789ABCDEF'; seed = (seed * 1103515245 + 12345) >>> 0; return 'ERR_0x' + h[seed % 16] + h[(seed >>> 8) % 16]; };

// 깨진 시계: 시간이 흐르지 않는 것처럼 00:00:00 에서 숫자 몇 개가 ▒░▓#로 깜빡인다(10초마다 모양이 바뀜).
function glitchClock() {
  let seed = Math.floor(Date.now() / 10000) >>> 0 || 1;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const digits = '00:00:00'.split('');
  const bad = ['▒', '░', '▓', '#', '?'];
  for (let i = 0; i < 3; i++) { const at = [0, 1, 3, 4, 6, 7][Math.floor(rnd() * 6)]; digits[at] = bad[Math.floor(rnd() * bad.length)]; }
  return digits.join('');
}

async function recruitView(r, { redraw = true } = {}) {
  const image = await pickImage(r, redraw, () => painter.paint('raidRecruit', r));
  const m = r.monster;
  const sections = [];
  if (!image) {
    // 그림이 없을 때는 그림에 있던 정보(몬스터·파티 자리)를 글자로 대신한다.
    sections.push({
      text: `# 🚨 레이드 발생!\n## ${m.emoji} ${m.name} 출현!\n${m.lore}\n\n` +
        rolesOfMonster(m).map(k => {
          const p = r.party.find(x => x.role === k);
          return `${roleTitle(k)} — ${p ? `**${p.name}**` : '-'}\n-# ✨ ${ROLES[k].skill.name}: ${ROLES[k].skill.desc}`;
        }).join('\n'),
    });
  }
  // XP 시스템이 고장 나 멈췄다는 걸 그림 바로 아래 큰 제목으로 강조해 참가 동기를 준다
  // (레벨 시스템이 없는 테스트 서버에서도 문구는 보여줌)
  if (isPersistent(r) && m.theme !== 'corrupt') { // 남아 있는 몬스터(알바트리온): 몇 번이든 다시 도전
    const pen = raidRules(r).defeatPenaltyXp ?? 0;
    sections.push({
      text: `>>> ## ⚠️ 천재지변 출현\n` +
        '-# 용을 쓰러뜨릴 때까지 XP 지급 정지는 풀리지 않아요',
    });
    if (pen > 0) sections.push({ text: `📉 **지금까지 잃은 XP :** \`-${lostShown(r)} XP\` *(1인당)*\n` + // 블랙월과 같은 표시(패배로 잃은 XP 누적)
      `💀 **패배 ${r.defeatStacks || 0}회** · 패배 1회마다 모든 유저 **-${pen} XP**` }); // 파티 위에 별도 구역(한 줄에 붙이면 줄바꿈이 생긴다)
    sections.push({
      text: `**파티 ${r.party.length} / ${PARTY_MAX}** · 속성 버튼을 눌러 참가하세요\n` +
        '-# 각 속성에 맞춰 공격해야 **억제 성공률**이 올라가요',
    });
  } else if (isPersistent(r)) { // 오염 테마(블랙월)
    const rules = raidRules(r);
    sections.push({ // 알바트리온과 같은 구성: 제목 + 작은 안내 / 시간·손실 / 패배 / 파티 (설명 문장은 줄이고, 줄바꿈이 생기는 줄은 구역을 나눈다)
      text: `>>> ## ⚠️ ${glitchStr('XP 시스템 오류', 0.15, 1)}\n` +
        '-# ' + glitchStr('토벌할 때까지 XP 지급 정지는 풀리지 않아요', 0.04, 4), // 서식(-#)은 깨지지 않게 문장에만 효과
    });
    sections.push({
      text: `## ⏳ \`${glitchClock()}\` ░${glitchStr('TIME_ERR', 0.3, 5)}\n` +
        `📉 **지금까지 잃은 XP :** \`-${lostShown(r)} XP\` *(1인당)*`,
    });
    sections.push({ text: `💀 **패배 ${r.defeatStacks || 0}회** · 패배 1회마다 모든 유저 **-${rules.defeatPenaltyXp ?? 0} XP**` });
    sections.push({ text: `**파티 ${r.party.length} / ${PARTY_MAX}** · 역할 버튼을 눌러 참가하세요` });
  } else
  sections.push({
    text: '>>> ## 🚫 XP 시스템 고장!\n' + // 인용 블록(>>>)으로 세 줄 모두 묶는다
      `${m.name}${subjectJosa(m.name)} XP 시스템을 망가뜨려 **채팅 · 통화방 · 미니게임 XP 지급이 정지**되었습니다.\n` +
      '-# 몬스터를 토벌하면 XP 시스템이 다시 작동해요',
  });
  // 큰 타이머 → 파티 인원과 할 일
  if (!isPersistent(r)) sections.push({
    text: `## ⏳ ${clock(r.recruitEndsAt, true)}\n` +
      `**파티 ${r.party.length} / ${PARTY_MAX}** · 역할 버튼을 눌러 참가하세요`,
  });
  sections.push({
    row: new ActionRowBuilder().addComponents(
      ...rolesOfMonster(m).map(roleKey => {
        const role = ROLES[roleKey];
        const taken = r.party.find(x => x.role === roleKey);
        // 방장(가장 먼저 참가해 남아 있는 사람) 이름 옆에는 왕관. 이름 없는 직업(속성)은 이모지 + 참가/이름만
        const crown = taken && taken === r.party[0] ? ' 👑' : '';
        const label = role.hideName
          ? (taken ? `${taken.name}${crown}` : '참가')
          : (taken ? `${role.name} · ${taken.name}${crown}` : `${role.name} 참가`);
        return new ButtonBuilder()
          .setCustomId(`raid:role:${roleKey}`)
          .setEmoji(role.emoji)
          .setLabel(label.slice(0, 80))
          .setStyle(taken ? ButtonStyle.Secondary : ButtonStyle.Primary)
          .setDisabled(!!taken);
      }),
    ),
  });
  sections.push({
    row: new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('raid:start').setEmoji('▶️').setLabel('바로 시작').setStyle(ButtonStyle.Success).setDisabled(needsFullParty(r) ? r.party.length < rolesOfMonster(m).length : r.party.length === 0),
      new ButtonBuilder().setCustomId('raid:leave').setEmoji('⛔').setLabel('참가 취소').setStyle(ButtonStyle.Danger).setDisabled(r.party.length === 0),
      new ButtonBuilder().setCustomId('raid:help').setEmoji('❔').setLabel('플레이 방법').setStyle(ButtonStyle.Secondary),
    ),
  });
  sections.push({
    // 이름표를 붙인 인용 블록 두 줄 — 보상과 시작 규칙을 한눈에
    text: `> 🎁 **보상** : +${isPersistent(r) || isRerollRaid(r) ? clearXpOf(r) : CLEAR_XP} XP${isRerollRaid(r) ? '' : ` · ${hackToolEmoji()} ${HACK_TOOL_NAME} 1개`}\n` +
      '> ▶️ **바로 시작** : 첫 참가자가 방장이 되며 시작 여부를 결정할 수 있어요.',
  });
  return assemble(accentOf(r, ACCENT.recruit), image, sections);
}

function memberStatus(b, mem) {
  if (mem.hp <= 0) return `💀 ${mem.name}`;
  if (isStunned(b, mem)) return `${mem.stunStatus.emoji} ${mem.name}`;
  return `${mem.choice ? '✅' : '⏳'} ${mem.name}`;
}
// 같은 상태이상(이모지+이름)끼리 묶는다. 상태이상 이름은 몬스터 파일이 정한다(💧점액·💫기절 등).
function byStatus(members, statusKey) {
  const groups = new Map();
  for (const mem of members) {
    const label = `${mem[statusKey].emoji} ${mem[statusKey].name}`;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(mem);
  }
  return groups;
}
// 선택 화면 아래 상태 효과 안내(몬스터 보호막 · 공격력 증가 · 기절류 · 점액류 · 독류 · 환각류)
function effectLines(b) {
  const lines = [];
  const monsterName = b.rage ? b.monster.rageName : b.monster.name;
  const chill = b.monster.chill;
  // 얼음 갑옷(보호막 + chillOnHit): 때리면 냉기가 쌓인다는 것도 같은 줄에
  const spikes = isShielded(b) && chill && b.shieldChill ? ` · 때리면 ${chill.status.emoji}${chill.status.name} +${b.shieldChill}` : '';
  if (isShielded(b)) lines.push(`🛡️ 방어력 증가: ${monsterName} - **이번 턴 받는 피해 -${minusPct(b.shieldRate)}%**${spikes}`);
  if (isPowered(b)) lines.push(`⚔️ 공격력 증가: ${monsterName} - **다음 공격 피해 +${Math.round((b.powerRate - 1) * 100)}%**`);
  const stunned = b.members.filter(mem => mem.hp > 0 && isStunned(b, mem));
  for (const [label, mems] of byStatus(stunned, 'stunStatus')) lines.push(`${label}: ${mems.map(mem => mem.name).join(', ')} - **이번 턴 행동 불가**`);
  const slowed = b.members.filter(mem => mem.hp > 0 && slowTurnsLeft(b, mem) > 0);
  for (const [label, mems] of byStatus(slowed, 'slowStatus')) {
    // 같은 이름이라도 세기는 기술마다 다를 수 있다(보통 하나라 숫자도 하나)
    const pcts = [...new Set(mems.map(mem => minusPct(mem.slowRate)))];
    lines.push(`${label}: ${mems.map(mem => `${mem.name}(${slowTurnsLeft(b, mem)}턴)`).join(', ')} - **주는 피해 -${pcts.join('/')}%**`);
  }
  // 독류: 사람마다 중첩·남은 턴·이번 턴 피해가 달라 이름 옆에 붙인다
  const poisoned = b.members.filter(mem => mem.hp > 0 && poisonStacks(b, mem) > 0);
  for (const [label, mems] of byStatus(poisoned, 'poisonStatus')) {
    lines.push(`${label}: ${mems.map(mem => `${mem.name}(${mem.poisonStacks > 1 ? `×${mem.poisonStacks} · ` : ''}${poisonTurnsLeft(b, mem)}턴 · -${poisonDamage(b, mem)})`).join(', ')} - **이번 턴 행동 뒤 HP 감소(회복약·치유사 스킬로 해독)**`);
  }
  const confused = b.members.filter(mem => mem.hp > 0 && isConfused(b, mem));
  for (const [label, mems] of byStatus(confused, 'confuseStatus')) {
    const pcts = [...new Set(mems.map(mem => Math.round(mem.confuseRate * 100)))];
    lines.push(`${label}: ${mems.map(mem => mem.name).join(', ')} - **행동 ${pcts.join('/')}% 확률로 빗나감(방어는 성공)**`);
  }
  const feared = b.members.filter(mem => mem.hp > 0 && isFeared(b, mem));
  for (const [label, mems] of byStatus(feared, 'fearStatus')) lines.push(`${label}: ${mems.map(mem => mem.name).join(', ')} - **이번 턴 스킬 사용 불가**`);
  // 부하(원숭이 대장): 살아 있는 부하 수·HP, 우울 상태(부하를 다 잃음)
  const mnAlive = minionsAlive(b);
  if (mnAlive.length) lines.push(`${b.monster.minions.emoji} ${b.monster.minions.name}: ${mnAlive.map(x => `${x.hp}/${x.maxHp}`).join(' · ')} - **공격·스킬은 부하에게 먼저 감, 다 처치하면 ${b.monster.minions.penalty.emoji ?? ''}${b.monster.minions.penalty.name}**`);
  if (isWeak(b)) lines.push(`${b.monster.minions.penalty.emoji ?? ''} ${b.monster.minions.penalty.name}: ${monsterName} - **받는 피해 +${Math.round(((b.weakRate ?? 1) - 1) * 100)}%**`);
  const stenched = b.members.filter(mem => isStenched(b, mem));
  for (const [label, mems] of byStatus(stenched, 'stenchStatus')) lines.push(`${label}: ${mems.map(mem => `${mem.name}(${stenchTurnsLeft(b, mem)}턴)`).join(', ')} - **회복약 사용 불가 · 치유사 회복 -${minusPct(mems[0].stenchRate ?? 1)}%**`);
  const errored = b.members.filter(mem => isErrored(b, mem));
  for (const [label, mems] of byStatus(errored, 'errorStatus')) lines.push(`${label}: ${mems.map(mem => `${mem.name}(${errorTurnsLeft(b, mem)}턴)`).join(', ')} - **고른 행동이 무작위로 바뀜 · 받는 치유량 50% 감소(치유사 스킬로 해제)**`);
  const vuln = b.members.filter(mem => isVulnerable(b, mem));
  for (const [label, mems] of byStatus(vuln, 'vulnStatus')) lines.push(`${label}: ${mems.map(mem => `${mem.name}(${vulnTurnsLeft(b, mem)}턴)`).join(', ')} - **받는 피해 +${Math.round(((mems[0].vulnRate ?? 1) - 1) * 100)}%(치유사 스킬로 해제)**`);
  const doomed = b.members.filter(mem => isDoomed(b, mem));
  for (const [label, mems] of byStatus(doomed, 'doomStatus')) lines.push(`${label}: ${mems.map(mem => mem.name).join(', ')} - **이번 턴 행동이 끝난 뒤 ${Math.round((mems[0].doomRate ?? 0) * 100)}% 확률로 쓰러짐${mems[0].doomStacks ? `(중첩 ${mems[0].doomStacks})` : ''}(치유사 스킬로 해제)**`);
  if (isPhased(b)) lines.push(`👻 투명화: ${monsterName} - **이번 턴 일반 공격은 빗나감(스킬은 맞음)**`);
  // 점화(꼬마 폭탄): 불끄기 진행 — 이번 턴 포함 남은 턴
  if (b.fuse) lines.push(`💣 도화선: 남은 불 **${Math.max(0, b.fuse.need - b.fuse.dealt).toLocaleString()} / ${b.fuse.need.toLocaleString()}** · 남은 ${Math.max(1, b.fuse.until - b.turn + 1)}턴 - **피해로 불을 다 끄면 기절, 못 끄면 대폭발**`);
  // 냉기: 몇 중첩인지가 중요해서 1중첩도 ×1로 붙인다
  const chilled = chill ? b.members.filter(mem => chillStacks(b, mem) > 0) : [];
  if (chilled.length) {
    const fz = chill.freezeStatus;
    // 몬스터 설정에 따라 안내: 방어로 쌓이거나 공격으로 녹는 규칙이 있으면 그걸, 없으면 막는 법·지우는 법
    const rules = [];
    if (chill.guardStacks) rules.push(`방어 +${chill.guardStacks}`);
    if (chill.melt) rules.push(`공격·스킬 -${chill.melt}`);
    if (!rules.length) rules.push('서리 숨결은 방어로 막음', '치유사 스킬·회복약으로 제거');
    lines.push(`${chill.status.emoji} ${chill.status.name}: ${chilled.map(mem => `${mem.name}(×${chillStacks(b, mem)})`).join(', ')} - **${chill.freezeAt}중첩이면 ${fz.emoji}${fz.name}(${rules.join(' · ')})**`);
  }
  return lines;
}

async function battleView(r, { redraw = true } = {}) {
  const b = r.battle;
  const image = await pickImage(r, redraw, () => (r.turnGif ? { gif: r.turnGif } : painter.paint('raidBattle', r)));
  const m = b.monster;
  const sections = [];
  if (!image) {
    const intent = m.moves[b.intent];
    sections.push({
      text: `## ${b.rage ? `🔥 ${m.rageName}` : `${m.emoji} ${m.name}`}\n` +
        `\`${bar(b.hp, b.maxHp, 16)}\` **${b.hp.toLocaleString()}** / ${b.maxHp.toLocaleString()}\n` +
        `⚠️ 다음 행동: **${telegraphText(b)}**${isWarnIntent(b) ? ' — **방어 추천!**' : ''}\n` +
        (b.alat ? `${monsterModule(b.monster.id, '기믹').statusLine(b.alat)}\n` : '') + '\n' +
        b.members.map(mem => `${ROLES[mem.role].emoji} **${mem.name}** \`${bar(mem.hp, PLAYER_MAX_HP, 8)}\` ${mem.hp}/${PLAYER_MAX_HP}` +
          ` · ✨${mem.cooldown > 0 ? `${mem.cooldown}턴` : '준비'} · 🍖×${mem.potions}`).join('\n'),
    });
  }
  // 제목을 크게 바꿔 턴 전환이 눈에 띄게: 결과 화면 '📜 TURN N 종료' → 선택 화면 '⚔️ TURN N+1 · 행동을 고르세요'
  if (r.showingResult) {
    const turn = b.lastTurn?.turn ?? b.turn - 1;
    sections.push({ text: r.drawing ? `## ⚔️ TURN ${turn} 진행 중\n-# 턴 결과를 준비하고 있어요` : `## 📜 TURN ${turn} 종료\n-# 잠시 후 ${r.ending ? '전투 결과가 나와요' : '다음 턴이 시작돼요'}` });
  } else {
    const pending = b.members.filter(mem => mem.hp > 0 && !mem.choice && !isStunned(b, mem)).map(mem => mem.name);
    const effects = effectLines(b);
    sections.push({
      text: `## ⚔️ TURN ${b.turn} · 행동을 고르세요\n` +
        `⏳ **${clock(r.turnEndsAt)}** 남음\n` +
        (effects.length ? effects.join('\n') + '\n' : '') +
        (pending.length ? `-# 아직 고르지 않음: ${pending.join(', ')}` : '-# 모두 골랐어요 - 곧 턴이 진행돼요'),
    });
  }
  if (!image) {
    // 그림이 없을 때만 지난 턴 기록을 글자로 보여준다(그림에는 말풍선·피해 숫자로 들어가 있다).
    sections.push({ text: b.members.map(mem => memberStatus(b, mem)).join('　') });
    if (b.log.length) sections.push({ text: `**📜 지난 턴**\n${b.log.join('\n')}` });
  }
  sections.push({ separator: true });
  sections.push({
    row: new ActionRowBuilder().addComponents(
      ...Object.entries(ACTIONS).map(([key, a]) =>
        new ButtonBuilder()
          .setCustomId(`raid:act:${key}`)
          .setEmoji(a.emoji)
          .setLabel(a.name)
          .setStyle(key === 'attack' ? ButtonStyle.Danger : key === 'skill' ? ButtonStyle.Primary : key === 'potion' ? ButtonStyle.Success : ButtonStyle.Secondary)
          .setDisabled(!!r.showingResult),
      ),
      new ButtonBuilder().setCustomId('raid:help').setEmoji('❔').setStyle(ButtonStyle.Secondary),
    ),
  });
  // 전투 전체 제한 시간은 턴 타이머와 헷갈리지 않게 버튼 아래 작은 글씨로 따로 둔다.
  sections.push({ text: `-# ⌛ 전투 종료까지 ${clock(r.battleEndsAt)}` });
  return assemble(accentOf(r, b.rage ? ACCENT.rage : ACCENT.battle), image, sections);
}

const OUTCOME_TEXT = {
  clear:   '🎉 RAID CLEAR',
  wipe:    '☠️ 파티 전멸… 몬스터가 도망쳤다',
  timeout: '💨 시간 초과… 몬스터가 도망쳤다',
  noshow:  '💨 아무도 오지 않아 몬스터가 사라졌다',
  restart: '💨 봇 점검으로 몬스터가 사라졌다',
  admin:   '🛑 관리자가 레이드를 종료했다',
};

// 종료 화면 그림 아래 요약 카드: 큰 제목 · 인용 블록(핵심 결과) · 작은 글씨(기록·복구·다음 출현).
const END_HEADING = {
  clear: '🎉 RAID CLEAR!', wipe: '☠️ RAID FAILED', timeout: '⌛ RAID FAILED',
  noshow: '💨 RAID FAILED', restart: '💨 봇 점검으로 중단', admin: '🛑 RAID CLOSED',
};
function formatDuration(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec >= 3600) return `${Math.floor(sec / 3600)}시간 ${Math.floor((sec % 3600) / 60)}분`;
  return sec >= 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`;
}
// 한국 시각 '14:02'
function kstHourMinute(epochMs) {
  const kst = new Date(epochMs + KST_OFFSET_MS);
  return `${String(kst.getUTCHours()).padStart(2, '0')}:${String(kst.getUTCMinutes()).padStart(2, '0')}`;
}
// 종료 채널 안내 아래 작은 글씨 — 문구만이 아니라 실제로 처리됐다는 걸 숫자로 보여 준다.
// 벌칙이면 실제로 깎인 인원·합계(deductXpFromAll 결과), 끝으로 XP가 멈춰 있던 중단 시간(출현~종료).
function endNoticeDetail(r, deducted) {
  const parts = [];
  if (deducted?.affected) parts.push(`${deducted.affected.toLocaleString()}명 · 합계 : -${deducted.total.toLocaleString()} XP`);
  if (r.frozenAt) parts.push(`중단 시간 : ${kstHourMinute(r.frozenAt)}~${kstHourMinute(r.endedAt)} (${formatDuration(r.endedAt - r.frozenAt)})`);
  return parts; // 한 줄에 하나씩(합계 밑에 중단 시간 — 사용자 요청)
}

// 레이드 결과 메시지 아래 답장으로 올라오는 카드. kind: 'recover'(토벌 성공, XP 복구) | 'penalty'(토벌 실패, 모든 유저 XP 차감)
// defeatHeader: 몬스터 데이터의 ui.defeatHeader — 있으면 패배 안내 제목을 그 문장으로 하고, 잃은 XP는 본문 첫 줄로 내린다
function buildEndNoticePayload({ kind, xp, details = [], stacks, lost, defeatHeader, outcome }) {
  const defeat = kind === 'defeat'; // 남아 있는 몬스터에게 졌을 때(도주하지 않음)
  const penalty = kind === 'penalty' || defeat;
  const detailBlocks = [];
  for (const detail of details) {
    const affected = /^(\d[\d,]*)명 · 합계 : (-[\d,]+) XP$/.exec(detail);
    if (affected) {
      detailBlocks.push({ text: `👥 **영향 인원 :** ${affected[1]}명\n📉 **총 차감 XP :** ${affected[2]} XP` });
      continue;
    }
    const downtime = /^중단 시간 : (\d\d:\d\d)~(\d\d:\d\d) \((.+)\)$/.exec(detail);
    if (downtime) detailBlocks.push({ text: `⏱️ **중단 시간 :** ${downtime[1]}~${downtime[2]}\n-# (${downtime[3]})` });
    else detailBlocks.push({ text: detail });
  }
  return cardPayload(card({
    color: penalty ? 'err' : 'ok',
    top: defeat ? `-# ☠️ **패배 ${stacks}회**` : penalty ? '-# ☠️ **복구 실패**' : '-# 🔧 **복구 완료**',
    header: defeat && defeatHeader ? defeatHeader : defeat && !(xp > 0) ? '파티가 쓰러졌습니다... 다시 도전하세요!' : defeat ? `모든 유저의 **${xp} XP**를 잃어버렸습니다...` : penalty ? `모든 유저의 **${xp} XP**를 잃어버렸습니다...` : 'XP 시스템이 복구되었습니다.',
    headerLevel: 3,
    blocks: defeat && !(xp > 0) ? [{ text: '-# 몬스터는 도주하지 않았습니다. 새 파티를 모아 다시 도전할 수 있어요.' }] : defeat && defeatHeader ? [{ text: `모든 유저의 **${xp} XP**를 잃어버렸습니다...` }, ...detailBlocks, { text: `📉 **지금까지 1인당 잃은 XP :** -${(lost ?? 0).toLocaleString()} XP
-# 몬스터는 도주하지 않았습니다. 새 파티를 모아 다시 도전할 수 있어요.` }] : defeat ? [...detailBlocks, { text: `📉 **지금까지 1인당 잃은 XP :** -${(lost ?? 0).toLocaleString()} XP\n-# 몬스터는 도주하지 않았습니다. 새 파티를 모아 다시 도전할 수 있어요.` }] : detailBlocks,
  }));
}
// 이름 끝 글자 받침에 따라 '이'/'가'를 고른다(한글이 아니면 '이(가)')
function subjectJosa(name) {
  const code = String(name).trim().slice(-1).charCodeAt(0) - 0xAC00;
  if (code < 0 || code > 11171) return '이(가)';
  return code % 28 ? '이' : '가';
}
// 보상 괄호 안 글자: XP와 (받았으면) 해킹 툴을 한 줄에. 해킹 툴은 최대 보유면 못 받으므로 사람마다 다를 수 있다.
const rewardText = (xp, hackTool, gateway, gatewayFull, reroll, rerollFull) => `(${[xp > 0 ? `+${xp} XP` : null, hackTool ? `${hackToolEmoji()} ${HACK_TOOL_NAME} 1개` : null, gateway ? `${gatewayEmoji()} ${GATEWAY_NAME} 1개` : null, gatewayFull ? `${GATEWAY_NAME} 보유 한도` : null, reroll ? `${rerollEmoji()} ${REROLL_NAME} ${reroll}개` : null, rerollFull ? `${REROLL_NAME} 보유 한도` : null].filter(Boolean).join(' · ')})`;

// 해킹 툴을 최대로 갖고 있어 못 받은 사람 안내(작은 글씨). 없으면 null.
function hackToolFullLine(r, rewards) {
  const full = rewards.filter(x => !x.hackTool && !x.gateway && !x.gatewayFull && !x.reroll && !x.rerollFull).map(x => r.battle?.members.find(mem => mem.userId === x.userId)?.name).filter(Boolean);
  return full.length ? `-# ${hackToolEmoji()} ${full.join(', ')}님은 ${hackToolWith('을')} 최대로 갖고 있어 받지 못했어요` : null;
}

function endSummary(r, outcome, rewards) {
  const b = r.battle;
  const lines = [`## ${END_HEADING[outcome]}`];
  if (outcome === 'clear') {
    // 제목 바로 아래 한 줄. 출현 안내('XP 시스템 고장!')처럼 테스트 서버에서도 같은 문구를 보여준다.
    const name = `${r.monster.name}${subjectJosa(r.monster.name)}`;
    lines.push(`${name} 토벌되어 XP 시스템이 복구되었습니다.`);
    const mvp = rewards.find(x => x.mvp);
    const mvpName = mvp && b?.members.find(mem => mem.userId === mvp.userId)?.name;
    const rerollRaid = isRerollRaid(r);
    if (mvpName) lines.push(`> 👑 **MVP** : ${mvpName} · ${rewardText(mvp.xp, mvp.hackTool, mvp.gateway, mvp.gatewayFull, mvp.reroll, mvp.rerollFull)}`);
    if (rerollRaid) {
      // 역린은 지급 수량이 보유 한도에 따라 달라지므로 받은 사람과 한도에 걸린 사람을 구분해 표시한다.
      for (const [received, full] of [[true, false], [false, true]]) {
        const group = rewards.filter(x => !x.mvp && (received ? x.reroll > 0 : x.rerollFull));
        const names = group.map(x => b.members.find(mem => mem.userId === x.userId)?.name).filter(Boolean);
        if (names.length) lines.push(`> 🎁 **보상** : ${names.join(', ')} · ${rewardText(clearXpOf(r), false, false, false, received ? 1 : 0, full)}`);
      }
    } else {
      // MVP 가 아닌 사람은 받은 것(해킹 툴 받았나)이 같은 사람끼리 한 줄로 묶는다 — 보통은 한 줄.
      for (const got of [true, false]) {
        const names = rewards.filter(x => !x.mvp && !!x.hackTool === got).map(x => b.members.find(mem => mem.userId === x.userId)?.name).filter(Boolean);
        if (names.length) lines.push(`> 🎁 **보상** : ${names.join(', ')} · ${rewardText(clearXpOf(r), got)}`);
      }
    }
    const full = rerollRaid ? null : hackToolFullLine(r, rewards);
    if (full) lines.push(full);
    if (!rewards.length) lines.push('> 직접 행동한 파티원이 없어 보상이 없어요');
  } else if (outcome === 'wipe' || outcome === 'timeout' || outcome === 'noshow') {
    lines.push(`> 💨 ${outcome === 'wipe' ? '파티가 전멸하여 ' : ''}${r.monster.name}${subjectJosa(r.monster.name)} 도망쳤다...`);
  } else if (outcome === 'admin') {
    lines.push(`> 🛑 관리자가 ${r.monster.name} 레이드를 종료했어요`);
  }
  const meta = [];
  if (b) meta.push(`⏱️ ${b.turn}턴${r.battleStartedAt ? ` · ${formatDuration((r.endedAt || Date.now()) - r.battleStartedAt)}` : ''}`);
  // 클리어는 위 문장에 이미 들어 있다. 전멸·시간 초과·무참가는 XP를 잃었다는 안내가 채널에 따로 올라오므로 여기엔 넣지 않는다.
  if (r.freezesXp && outcome !== 'clear' && !PENALTY_OUTCOMES.has(outcome)) meta.push('🔧 XP 시스템 복구됨');
  if (meta.length) lines.push(`-# ${meta.join(' · ')}`);
  return lines.join('\n');
}

async function endView(r, outcome, rewards = []) {
  const image = await pickImage(r, true, () => painter.paint('raidEnd', r, outcome, rewards));
  const b = r.battle;
  const sections = [];
  if (!image) {
    let body = `# ${OUTCOME_TEXT[outcome]}\n## ${r.monster.emoji} ${r.monster.name}\n`;
    if (b) {
      body += `남은 HP **${b.hp.toLocaleString()}** / ${b.maxHp.toLocaleString()} · ${b.turn}턴\n\n` +
        b.members.map(mem => {
          const reward = rewards.find(x => x.userId === mem.userId);
          const xp = reward ? ` ${reward.xp > 0 ? `· **+${reward.xp} XP**` : ''}${reward.mvp ? ' 👑MVP' : ''}${reward.hackTool ? ` · ${hackToolEmoji()}+1` : ''}${reward.gateway ? ` · ${gatewayEmoji()}+1` : ''}` : '';
          const idle = outcome === 'clear' && !reward ? ' · *(직접 행동하지 않아 보상 없음)*' : '';
          return `${ROLES[mem.role].emoji} **${mem.name}** — 피해 ${mem.damage.toLocaleString()} · 회복 ${mem.healing} · 방어 ${mem.blocked ?? 0}${xp}${idle}`;
        }).join('\n');
    }
    if (r.freezesXp && !PENALTY_OUTCOMES.has(outcome)) body += '\n\n> 🔧 **XP 시스템이 복구되었습니다!**';
    sections.push({ text: body });
  } else {
    sections.push({ text: endSummary(r, outcome, rewards) });
  }
  return assemble(accentOf(r, outcome === 'clear' ? ACCENT.clear : ACCENT.end), image, sections);
}

// ❔ 플레이 방법(본인에게만). 모든 몬스터에 공통인 규칙만 담는다 — 점액·단단해지기·재생처럼 몬스터마다
// 다른 기술은 넣지 않는다(몬스터가 바뀌면 틀린 설명이 되므로). 수치는 전투 규칙·몬스터 데이터에서 읽는다.
function buildHelpView(monster) {
  const rageAt = monster?.rage?.hpRatio === 0.5 ? '절반' : `${Math.round((monster?.rage?.hpRatio ?? 0.5) * 100)}%`;
  const smash = monster?.moves?.smash;
  const poison = Object.values(monster?.moves ?? {}).find(mv => mv.effect === 'poison'); // 독 기술이 있는 몬스터만 회복약 해독 안내
  // 필살기를 방어하지 않으면 생기는 일(필살기 데이터에서 읽음): 기절류는 행동 불가, 그 밖에 방어로 막는 상태이상은 이름으로
  const smashPenalty = smash?.effect === 'stun' ? ' 방어하지 않으면 다음 턴 **행동 불가**'
    : smash?.guardBlocks && smash.status ? ` 방어하지 않으면 **${smash.status.emoji}${smash.status.name}**` : '';
  const sections = [
    { text: '## ❔ 레이드 플레이 방법\n-# 몬스터를 쓰러뜨리면 멈춘 XP 시스템이 다시 작동해요' },
    { separator: true },
    { text: [
      '### ⏳ 턴 진행',
      `- 매 턴 **${TURN_MS / 1000}초** 안에 행동을 하나 골라요 - 못 고르면 **자동 공격**`,
      '- 턴이 넘어가기 전까지는 다시 눌러 **바꿀 수 있어요**',
      '- 파티원 전원이 고르면 **바로 진행**돼요',
    ].join('\n') },
    { separator: true },
    { text: [
      '### 🎮 행동',
      `${ACTIONS.attack.emoji} **${ACTIONS.attack.name}** - 역할별 기본 공격`,
      `${ACTIONS.skill.emoji} **${ACTIONS.skill.name}** - 역할마다 다름, 쓰면 몇 턴 쿨타임`,
      `${ACTIONS.guard.emoji} **${ACTIONS.guard.name}** - 이번 턴 받는 피해 **-${minusPct(GUARD_DAMAGE_RATE)}%**`,
      `${ACTIONS.potion.emoji} **${ACTIONS.potion.name}** - HP **+${POTION_HEAL}**${poison ? ` · ${poison.status.emoji}${poison.status.name} 해독` : ''} · 전투당 ${POTIONS_PER_BATTLE}개`,
    ].join('\n') },
    { separator: true },
    { text: [
      '### 👾 몬스터',
      '- 다음 행동을 **미리 예고**해요',
      `- 💥 큰 공격 예고에는 **방어**!${smashPenalty}`,
      `- HP가 ${rageAt} 아래로 떨어지면 **분노**해 더 아프게 때려요`,
    ].join('\n') },
    { separator: true },
    { text: [
      '### 🧑‍🤝‍🧑 역할',
      ...rolesOfMonster(monster).map(k => `${roleTitle(k)} - ✨${ROLES[k].skill.name}: ${ROLES[k].skill.desc} · 쿨타임 ${ROLES[k].skill.cooldown}턴`),
    ].join('\n') },
    { text: isPersistent({ monster }) ? `-# ⌛ 제한 시간 ${BATTLE_LIMIT_MS / 60000}분 · 시간 안에 쓰러뜨리지 못하거나 전멸하면 패배 — 몬스터는 도주하지 않고 ${(monster.raid?.defeatPenaltyXp ?? 0) > 0 ? '모든 유저가 XP를 잃어요' : '다시 도전할 수 있어요'}` : `-# ⌛ 제한 시간 ${BATTLE_LIMIT_MS / 60000}분 · 시간 안에 쓰러뜨리지 못하거나 전멸하면 몬스터가 도망쳐요(보상 없음)` },
  ];
  // 그림 없는 컨테이너 — 비공개 응답이라 Ephemeral과 Components V2 플래그를 함께 단다.
  return { ...assemble(ACCENT.battle, undefined, sections), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral };
}

// ── 화면 대기열 ─────────────────────────────────────────────────
// 4명이 거의 동시에 누르면 클릭마다 따로 보낸 응답이 디스코드에 도착하는 순서가 보장되지 않아,
// 늦게 도착한 옛 화면(지난 턴·옛 그림 주소)이 새 화면을 덮어쓸 수 있었다. 그래서 버튼은 즉시
// ack(deferUpdate)만 하고 상태를 바꾸며, 메시지 수정은 이 대기열 하나가 차례로 맡는다:
//  - 한 번에 하나만 수정하고, 보낼 때마다 "지금 상태"로 화면을 새로 만든다(옛 화면은 절대 안 나감)
//  - 선택 현황처럼 글자만 바뀌는 건 RENDER_DEBOUNCE_MS 동안 모아 한 번에 보낸다
//  - 턴 결과·참가자 변동처럼 그림이 바뀌는 건 바로(immediate) 보낸다
// 그림 그리기·PNG 압축도 이 안에서만 일어나 버튼 응답 경로를 막지 않고, 압축은 비동기라 그동안
// 내전/모집·임시 통화방 같은 다른 기능도 계속 처리된다.
const RENDER_DEBOUNCE_MS = 300;
const isDrawing = r => r.phase === 'battle' && !!r.drawing;

function requestRender(r, { image = false, immediate = false } = {}) {
  r.dirty = true;
  if (image) r.imageDirty = true;
  if (r.flushing) return; // 도는 중인 루프가 끝나기 전에 이 변경까지 이어서 보낸다
  if (r.flushTimer && !immediate) return;
  if (r.flushTimer) clearTimeout(r.flushTimer);
  r.flushTimer = setTimeout(() => flush(r).catch(err => console.error('레이드 화면 갱신 실패:', err)), immediate ? 0 : RENDER_DEBOUNCE_MS);
}

async function flush(r) {
  r.flushTimer = null;
  r.flushing = true;
  try {
    while (r.dirty) {
      r.dirty = false;
      const drawing = isDrawing(r); // 턴 연출을 그리는 중에는 글자만 고친다(그림을 다시 그리면 결과가 먼저 보인다). 미룬 것은 연출을 올릴 때 한다
      const redraw = !!r.imageDirty && !drawing;
      if (!drawing) r.imageDirty = false;
      // 전투 시작 멘션은 화면보다 먼저 보내고, 레이드 메시지를 그 멘션 바로 아래로 다시 올린다.
      if (r.startMention) {
        const ids = r.startMention;
        r.startMention = null;
        if (await sendStartMention(r, ids)) r.forceRepost = true;
      }
      // 놀이터 채팅에 묻혔으면(채널의 마지막 메시지가 레이드 메시지가 아니면) 맨 아래로 다시 올린다.
      // 새 메시지에는 그림을 다시 첨부해야 하므로 그림도 새로 그린다. 끝난 레이드(결과 화면)는 그대로 둔다.
      const buried = r.phase !== 'ended' && !drawing && (r.forceRepost || isBuried(r));
      if (!drawing) r.forceRepost = false;
      const payload = await currentView(r, redraw || (buried && !!r.imageSrc));
      const result = buried ? await repostRaidMessage(r, payload) : await editRaidMessage(r, payload);
      saveActive(r); // 파티 변동·턴 진행 등 바뀐 상태를 저장(바뀐 게 없으면 쓰지 않음)
      // 채널이 없어졌거나 권한이 없으면 화면을 계속 보여줄 수 없으므로 레이드를 끝낸다(XP 정지가 남지 않게).
      if (result === 'fatal' && r.phase !== 'ended') finishRaid(r, isPersistent(r) ? 'admin' : r.phase === 'battle' ? 'timeout' : 'noshow');
      // 일시적인 오류면 다음 갱신(타이머 글자 갱신 등) 때 다시 보낸다. 새 그림을 못 올렸으면 그때 다시 그린다.
      if (result === 'retry' && redraw) r.imageDirty = true;
      // 결과 화면을 처음 올린 뒤 채널 안내(복구 완료·XP 손실)를 보낸다. 실패해도 안내는 빠뜨리지 않는다.
      if (r.phase === 'ended' && r.endNotice) sendEndNotice(r);
    }
  } finally {
    r.flushing = false;
    const waiters = r.flushWaiters; r.flushWaiters = null; // 그림이 실제로 올라가길 기다리던 쪽(에스카톤 단계 진행)을 깨운다
    if (waiters) for (const done of waiters) done();
  }
}

// 레이드 종료 채널 안내를 결과 화면 바로 아래에 붙이지 않고 END_NOTICE_DELAY_MS 뒤에 보낸다.
// 디스코드는 같은 봇이 연달아 보낸 일반 메시지를 이름·프로필 없이 한 덩어리로 붙여 보여 줘서,
// 레이드 결과 메시지에 '답장'으로 보낸다 — 답장은 봇 이름·프로필이 다시 붙어 따로 보인다(알림은 울리지 않게).
const END_NOTICE_DELAY_MS = 1000;
function sendEndNotice(r) {
  const content = r.endNotice;
  const channel = r.message?.channel;
  const replyTo = r.message?.id;
  r.endNotice = null;
  if (!content || !channel) return;
  setTimeout(() => {
    channel.send({
      ...buildEndNoticePayload(content),
      ...(replyTo ? { reply: { messageReference: replyTo, failIfNotExists: false } } : {}),
      allowedMentions: { parse: [], repliedUser: false },
    }).catch(() => {});
  }, END_NOTICE_DELAY_MS);
}

function currentView(r, redraw) {
  if (r.phase === 'recruit') return recruitView(r, { redraw });
  if (r.phase === 'battle') return battleView(r, { redraw });
  return endView(r, r.outcome, r.rewards);
}

// 레이드 메시지를 보내거나 고친 결과: 'ok' 성공 · 'retry' 일시적인 실패(다음 갱신 때 다시) · 'fatal' 계속할 수 없음.
// 디스코드 오류 코드: 10008 메시지 없음(누가 지움) · 10003 채널 없음 · 50001 접근 불가 · 50013 권한 없음.
const UNKNOWN_MESSAGE = 10008;
const FATAL_CODES = new Set([10003, 50001, 50013]);
const failKind = (err) => (FATAL_CODES.has(err?.code) ? 'fatal' : 'retry');

async function editRaidMessage(r, payload) {
  try {
    const message = await r.message.edit(payload);
    if (payload.files || payload.attachments) rememberImageUrl(r, message);
    return 'ok';
  } catch (err) {
    console.error('레이드 메시지 수정 실패:', err);
    // 누가 레이드 메시지를 지웠으면 새로 올려서 이어 간다(지금 화면 그대로).
    if (err?.code === UNKNOWN_MESSAGE) return sendRaidMessage(r, payload, { deleteOld: false });
    return failKind(err);
  }
}

// 레이드 메시지를 채널 맨 아래에 새로 올리고, 예전 메시지의 버튼은 "옮겨졌어요" 안내로 돌린다.
async function sendRaidMessage(r, payload, { deleteOld }) {
  const old = r.message;
  let message;
  try {
    message = await old.channel.send(payload);
  } catch (err) {
    console.error('레이드 메시지 새로 올리기 실패:', err);
    return failKind(err);
  }
  r.message = message;
  rememberImageUrl(r, message);
  saveActive(r);
  if (old.id === message.id) return 'ok';
  r.movedFrom.add(old.id);
  if (deleteOld) old.delete().catch(err => console.error('예전 레이드 메시지 삭제 실패:', err));
  return 'ok';
}

// 전투 시작을 파티원에게 알린다(멘션은 이 메시지에서만 — 레이드 화면은 멘션을 막아 둔다). 보냈으면 true.
// 채팅에 계속 남지 않게 1턴이 끝나면(advanceTurn) 지운다. 그 전에 1턴이 이미 끝났으면 바로 지운다.
async function sendStartMention(r, ids) {
  if (!ids.length || !r.message?.channel) return false;
  try {
    // 카드 안의 멘션도 allowedMentions에 담은 유저에게는 알림이 간다(카드 글자는 TextDisplay).
    r.startMentionMessage = await r.message.channel.send(notice(`⚔️ **레이드 전투 시작!** ${ids.map(id => `<@${id}>`).join(' ')}\n아래 레이드 메시지에서 ${TURN_MS / 1000}초 안에 행동을 골라 주세요`, { allowedMentions: { users: ids } }));
    if (r.phase !== 'battle' || r.battle.turn > 1) deleteStartMention(r);
    return true;
  } catch (err) {
    console.error('레이드 시작 멘션 전송 실패:', err);
    return false;
  }
}

function deleteStartMention(r) {
  const msg = r.startMentionMessage;
  if (!msg) return;
  r.startMentionMessage = null;
  Promise.resolve().then(() => msg.delete()).catch(err => console.error('레이드 시작 멘션 삭제 실패:', err));
}

function isBuried(r) {
  const lastId = r.message?.channel?.lastMessageId;
  return !!lastId && lastId !== r.message.id;
}

// 묻힌 메시지를 맨 아래로 다시 올린다. 새로 올리지 못하면(권한 등) 제자리 수정으로 대신한다.
async function repostRaidMessage(r, payload) {
  const result = await sendRaidMessage(r, payload, { deleteOld: true });
  return result === 'ok' ? 'ok' : editRaidMessage(r, payload);
}

// 놀이터에 다른 메시지가 올라오면 잠깐(BUMP_DELAY_MS) 모았다가 레이드 메시지를 맨 아래로 다시 올린다.
// 채팅이 몰려도 이 간격에 한 번만 다시 올린다(타이머·버튼으로 화면이 바뀔 때도 묻혀 있으면 다시 올라간다).
const BUMP_DELAY_MS = 3000;
function noteChannelMessage(message) {
  const r = raids.get(message.guildId);
  if (!r || r.phase === 'ended' || !r.message || message.channelId !== r.channelId) return;
  if (message.author?.id === message.client.user?.id) return; // 봇이 보낸 메시지(다시 올린 레이드 메시지 포함)
  if (r.bumpTimer) return;
  r.bumpTimer = setTimeout(() => {
    r.bumpTimer = null;
    if (r.phase === 'battle' && (r.drawing || r.turnGif)) return; // 턴 연출 중에 다시 올리면 처음부터 다시 움직인다 — 다음 턴 화면이 맨 아래로 올라간다
    if (isCurrent(r) && r.phase !== 'ended' && isBuried(r)) requestRender(r, { immediate: true });
  }, BUMP_DELAY_MS);
}

// ── 진행 ────────────────────────────────────────────────────────
// 재시작 후 이어가는 데 필요한 것만 저장한다. 내용이 직전과 같으면 디스크에 쓰지 않으므로(writeJsonIfChanged)
// 화면을 고칠 때마다 불러도 된다 — 타이머 글자만 바뀌는 갱신에서는 실제로 쓰지 않는다.
function saveActive(r) {
  if (!isCurrent(r) || r.phase === 'ended' || !r.message) return;
  const saved = {
    channelId: r.channelId,
    messageId: r.message.id,
    monsterId: r.monster.id,
    ...(r.boss ? { bossId: r.boss.id } : {}), // 습격 몬스터는 위장 중에도 누구인지 남긴다
    phase: r.phase,
    recruitEndsAt: r.recruitEndsAt,
    party: r.party,
  };
  if (r.frozenAt) saved.frozenAt = r.frozenAt; // 재시작해도 '중단 시간' 안내가 출현 시각부터 세도록
  if (isPersistent(r)) { // 남아 있는 몬스터: 대기 시간·차감 기록·패배 횟수도 재시작 후 이어서
    Object.assign(saved, { waitedMs: r.waitedMs || 0, waitSince: r.waitSince || null, drainedMs: r.drainedMs || 0, drainLost: r.drainLost || 0, lostPerUser: r.lostPerUser || 0, defeatStacks: r.defeatStacks || 0 });
  }
  if (r.battle) {
    const { monster, ...battle } = r.battle; // 몬스터는 그림 데이터까지 커서 id만 남긴다
    Object.assign(saved, { battle, battleStartedAt: r.battleStartedAt, battleEndsAt: r.battleEndsAt });
  }
  state.active[r.guildId] = saved;
  saveState(state);
}

function clearTimer(r) {
  if (r.timer) clearTimeout(r.timer);
  r.timer = null;
}

// 남은 시간 글자를 주기적으로 갱신한다(그림은 다시 올리지 않음 — 화면 대기열이 글자만 고친다).
// 결과 단계(턴 전환)·종료 후에는 멈춘다. 레이드가 끝날 때까지 스스로 다음 틱을 예약한다.
function startCountdown(r) {
  if (r.countdownTimer) clearTimeout(r.countdownTimer);
  const tick = () => {
    r.countdownTimer = null;
    if (!isCurrent(r) || r.phase === 'ended') return;
    tickDrain(r);
    if (!(r.phase === 'battle' && r.showingResult)) requestRender(r);
    r.countdownTimer = setTimeout(tick, COUNTDOWN_TICK_MS[r.phase] ?? COUNTDOWN_TICK_MS.recruit);
  };
  r.countdownTimer = setTimeout(tick, COUNTDOWN_TICK_MS[r.phase] ?? COUNTDOWN_TICK_MS.recruit);
}

// 레이드를 띄운다. channel: 출현할 채널. monsterId: 관리자가 고른 몬스터(없으면 등록된 몬스터 중 무작위 —
// 자동 출현은 늘 무작위). 실패하면 사유 문구, 성공하면 null.
async function spawnRaid(client, channel, { forced = false, monsterId = null } = {}) {
  if (raids.has(channel.guildId)) return '이 서버에 이미 진행 중인 레이드가 있어요.';
  if (!MONSTERS.length) return '등록된 몬스터가 없어요. Monster 폴더의 JSON 파일과 콘솔 오류를 확인하세요.';
  // 고난이도는 무작위 소환에서 빠진다(관리자 직접 선택 · 주말 자동 출현으로만)
  const monster = monsterId
    ? (MONSTERS.find(m => m.id === monsterId) ?? ALL_MONSTERS.find(m => m.id === monsterId))
    : randomPool()[Math.floor(Math.random() * randomPool().length)];
  if (!monster) return '그 몬스터를 찾을 수 없어요. 다시 골라 주세요.';
  if (monster.testOnly && !isExcludedGuild(channel.guildId)) return '이 몬스터는 아직 테스트 서버에서만 소환할 수 있어요.'; // 시험 중인 몬스터(Monster 파일의 testOnly)
  // 조커 몬스터(ambush — 흉성): 모집 로비엔 고난이도를 뺀 일반 몬스터 하나가 위장으로 나오고, 전투 중 습격한다.
  const boss = monster.ambush ? monster : null;
  const disguises = MONSTERS.filter(m => !m.ambush); // 위장은 습격 몬스터(흉성 자신)를 뺀 일반 몬스터 중에서
  const shown = boss ? disguises[Math.floor(Math.random() * disguises.length)] : monster;
  const now = Date.now();
  const r = {
    client,
    monster: shown,
    boss, // 위장 뒤에 숨은 진짜 몬스터(없으면 null)
    guildId: channel.guildId,
    channelId: channel.id,
    message: null,
    imageUrl: null,
    phase: 'recruit',
    party: [], // { userId, name, role }
    recruitEndsAt: shown.raid?.persistent ? null : now + RECRUIT_MS,
    waitedMs: 0,       // 남아 있는 몬스터: 모집(대기) 상태로 지낸 누적 시간(전투 시간은 뺌)
    waitSince: shown.raid?.persistent ? now : null,
    drainedMs: 0,      // 그중 XP 차감이 끝난 시간
    lostPerUser: 0,    // 지금까지 1인당 잃은 XP(대기 차감 + 패배 차감) — 대기창에 표시
    defeatStacks: 0,
    battle: null,
    battleEndsAt: 0,
    turnEndsAt: 0,
    timer: null,
    // 레벨 시스템이 없는 서버(테스트 서버)에서 띄운 레이드는 본서버 XP를 멈추지 않는다.
    freezesXp: !isExcludedGuild(channel.guildId),
    movedFrom: new Set(), // 아래로 다시 올리면서 지운 예전 메시지 id(그 버튼을 누르면 안내)
    helpReplies: [], // 열려 있는 ❔ 플레이 방법 응답 { interaction, at } — 전투 시작·레이드 종료 때 닫는다
  };
  raids.set(r.guildId, r);
  try {
    r.message = await channel.send(await recruitView(r));
    rememberImageUrl(r, r.message);
  } catch (err) {
    raids.delete(r.guildId);
    console.error('레이드 출현 메시지 전송 실패:', err);
    logError('레이드', '레이드 출현 메시지 전송 실패', err);
    return '출현 메시지를 보내지 못했어요(채널 권한 확인).';
  }
  if (r.freezesXp) { setRaidXpFrozen(true); r.frozenAt = Date.now(); }
  saveActive(r);
  if (!isPersistent(r)) r.timer = setTimeout(() => onRecruitEnd(r).catch(err => console.error('레이드 모집 마감 처리 실패:', err)), RECRUIT_MS);
  startCountdown(r);
  logSystem({ 유형: '레이드', 채널: `#${channel.name ?? channel.id}`, 내용: `레이드 출현 — ${monster.name}${boss ? ` (위장: ${shown.name})` : ''}${forced ? ' (관리자 소환)' : ''}${r.freezesXp ? ', XP 정지' : ''}` });
  return null;
}

// 모집 시간이 끝났을 때(타이머). 4명이 차서 이미 시작했으면 아무것도 하지 않는다.
async function onRecruitEnd(r) {
  if (!isCurrent(r) || r.phase !== 'recruit') return;
  if (r.party.length === 0 || (needsFullParty(r) && r.party.length < rolesOfMonster(r.monster).length)) finishRaid(r, 'noshow');
  else startBattle(r);
}

// 열어 둔 ❔ 플레이 방법(본인에게만 보이는 메시지)을 닫는다. 디스코드는 응답 후 15분까지만 지울 수 있게 해서
// 그보다 오래된 건 지우지 못한다(실패는 조용히 넘긴다).
function closeHelpReplies(r) {
  const list = r.helpReplies ?? [];
  r.helpReplies = [];
  for (const { interaction } of list) interaction.deleteReply().catch(() => {});
}

// by: 시작을 누른 사람(바로 시작·4번째 참가). 그 사람은 이미 화면을 보고 있으니 멘션에서 뺀다.
// 모집 시간이 끝나 저절로 시작하면 by가 없어 파티원 전원을 부른다.
// 남아 있는 몬스터의 대기 차감(drainTick)은 상주.js — 바뀐 게 있으면 저장한다.
function tickDrain(r, now = Date.now()) { if (drainTick(r, now)) saveActive(r); }

function startBattle(r, { by = null } = {}) {
  if (isPersistent(r)) { tickDrain(r); r.waitedMs = waitedNow(r); r.waitSince = null; } // 전투 중에는 차감을 멈춘다
  clearTimer(r);
  closeHelpReplies(r); // 모집 중에 열어 둔 가이드는 전투가 시작되면 닫는다
  r.phase = 'battle';
  const order = rolesOfMonster(r.monster);
  r.party.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)); // 화면에 역할 순서대로
  const mention = r.party.map(p => p.userId).filter(id => id !== by);
  r.startMention = mention.length ? mention : null;
  // 서버 구분 없이 실제 인원대로 HP(혼자면 1인 난이도)
  r.battle = createBattle(r.monster, r.party, Math.random, { boss: r.boss });
  r.battleStartedAt = Date.now(); // 종료 화면의 '걸린 시간'용
  r.battleEndsAt = r.battleStartedAt + BATTLE_LIMIT_MS;
  armTurnTimer(r);
  logSystem({ 유형: '레이드', 내용: `전투 시작 — ${r.party.map(p => `${p.name}(${ROLES[p.role].hideName ? ROLES[p.role].emoji : ROLES[p.role].name})`).join(', ')} / HP ${r.battle.maxHp}` });
  requestRender(r, { image: true, immediate: true });
  startCountdown(r); // 전투는 5초 주기로
}

// 고를 사람이 없어도(모두 기절·빙결) 예고가 있는 턴(습격·필살기 등 '방어하세요')은 선택 화면을 잠깐 보여 준다. 예고 없이 바로 폭발부터 나오는 걸 막는다.
// 보여 줬으면 true(타이머가 걸림), 예고가 없는 턴이면 false.
function holdWarning(r) {
  if (!(isWarnIntent(r.battle) || r.battle.intent === 'ambush')) return false;
  clearTimer(r);
  r.turnEndsAt = Math.min(Date.now() + WARN_HOLD_MS, r.battleEndsAt);
  const turn = r.battle.turn;
  r.timer = setTimeout(() => {
    if (!isCurrent(r) || r.phase !== 'battle' || r.battle.turn !== turn) return;
    advanceTurn(r);
  }, Math.max(0, r.turnEndsAt - Date.now()));
  return true;
}

function armTurnTimer(r) {
  clearTimer(r);
  r.turnEndsAt = Math.min(Date.now() + TURN_MS, r.battleEndsAt);
  const turn = r.battle.turn;
  r.timer = setTimeout(() => {
    if (!isCurrent(r) || r.phase !== 'battle' || r.battle.turn !== turn) return;
    advanceTurn(r);
  }, Math.max(0, r.turnEndsAt - Date.now()));
  lookAhead(r); // 혼자 하거나 남은 사람이 한 명뿐이면 고르기 전부터 그려 둔다
}

// 턴을 하나 진행한다. ① 결과를 보여 주고(그동안 버튼이 꺼진다) ② 전투가 끝났으면 결과 화면, 아니면 다음 턴 선택 화면으로
// 넘어가며 그때부터 행동 선택 시간을 잰다. 같은 메시지에서 그림만 조금 바뀌면 턴이 넘어간 걸 알아채기 어려워서다.
// 결과는 한 턴 전체를 움직이는 그림 한 장으로 보여 준다(playTurn). 그림 일꾼이 없거나 못 그리면 멈춘 그림으로(showStill).
function advanceTurn(r) {
  clearTimer(r);
  deleteStartMention(r); // 시작 멘션은 1턴이 끝나면 지운다
  const prev = painter.running() ? beforeTurn(r.battle) : null, ahead = r.ahead;
  r.ahead = null;
  const outcome = resolveTurn(r.battle, turnDice(r)) || (Date.now() >= r.battleEndsAt ? 'timeout' : null);
  if (r.battle.ambush?.phase === 'landed') r.monster = r.battle.monster; // 습격 착지 — 이제부터 진짜 몬스터
  r.ending = !!outcome;
  if (prev) playTurn(r, prev, outcome, foreseen(r, ahead)); else showStill(r, outcome);
}
// 결과를 다 보여 준 뒤: 다음 턴
function nextTurn(r) {
  r.showingResult = false;
  // 살아 있는 파티원이 전부 기절이면 고를 사람이 없으니 기다리지 않고 바로 이 턴을 진행한다.
  if (allChosen(r.battle)) {
    if (holdWarning(r)) { requestRender(r, { image: true, immediate: true }); return; } // 예고(습격 등)는 보여 주고 진행
    advanceTurn(r); return;
  }
  armTurnTimer(r);
  requestRender(r, { image: true, immediate: true });
}

// ── 턴 결과: 움직이는 그림 ──
// 이 턴을 계산하기 전의 전투(턴연출.js 가 파티원의 행동부터 차례로 보여 줄 때 쓴다). 몬스터는 데이터가 커서 복사하지 않는다
function beforeTurn({ monster, lastTurn, log, ...battle }) { return { ...structuredClone(battle), monster }; }

// ── 턴 결과 미리 그리기 ── 고르지 않은 사람이 한 명만 남으면, 그 사람이 고를 수 있는 행동마다 결과를 미리 계산해 그려 둔다. 마지막 버튼을 누르는 즉시 움직이게.
// 한 턴의 주사위는 턴마다 정한 씨앗에서 나오므로, 같은 행동을 고르면 미리 계산한 것과 결과가 똑같다(foreseen 이 한 번 더 확인한다).
function turnDice(r) {
  const { turn } = r.battle;
  if (r.dice?.turn !== turn) r.dice = { turn, seed: Math.floor(Math.random() * 2 ** 32) };
  let a = r.dice.seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}
const plainBattle = ({ monster, ...battle }) => JSON.stringify([monster.id, battle]);
const dropAhead = (ahead) => { for (const { clip } of ahead?.found ?? []) clip.drop(); };
function lookAhead(r) {
  if (!painter.running() || r.phase !== 'battle') return;
  const left = r.battle.members.filter(m => m.hp > 0 && !m.choice && !isStunned(r.battle, m)), now = plainBattle(r.battle);
  if (left.length !== 1 || r.ahead?.from === now) return;
  dropAhead(r.ahead);
  const ahead = r.ahead = { from: now, found: [] }, me = left[0].userId;
  (async () => {
    for (const action of Object.keys(ACTIONS)) {
      if (r.ahead !== ahead || !isCurrent(r)) return;
      if (checkChoice(r.battle, me, action)) continue;
      const { monster, ...rest } = r.battle, battle = { ...structuredClone(rest), monster };
      choose(battle, me, action);
      const prev = beforeTurn(battle);
      resolveTurn(battle, turnDice(r));
      const clip = prepare(r.client, () => painter.paint('raidTurn', { ...r, monster: battle.monster, battle, prev, showingResult: true }), GIF_NAME);
      ahead.found.push({ clip, result: plainBattle(battle) });
      await clip.drawn; // 하나씩 그려서 다른 그림이 오래 밀리지 않게 한다
    }
  })().catch(err => console.error('레이드 턴 연출을 미리 그리지 못했습니다(고른 뒤에 그립니다):', err?.message ?? err));
}
// 미리 그려 둔 것 가운데 실제 결과와 똑같은 것(없으면 null). 나머지는 지운다
function foreseen(r, ahead) {
  const result = plainBattle(r.battle), hit = ahead?.found.find(f => f.result === result);
  dropAhead(ahead && { found: ahead.found.filter(f => f !== hit) });
  return hit?.clip ?? null;
}

async function playTurn(r, prev, outcome, clip) {
  const { turn } = r.battle, live = () => isCurrent(r) && r.phase === 'battle' && r.battle?.turn === turn && r.showingResult;
  Object.assign(r, { prev, showingResult: true, drawing: true, turnGif: null });
  let gif = null, ms = 0;
  try {
    const drawing = clip ? clip.take().catch(() => painter.paint('raidTurn', r)) : painter.paint('raidTurn', r);
    drawing.catch(() => {});
    if (!await Promise.race([drawing.then(() => true, () => true), new Promise(done => setTimeout(done, READY_MS, false))])) requestRender(r, { immediate: true }); // 그리는 1~3초 동안 버튼을 끄고 글자로 알린다
    gif = await drawing;
    ms = turnMs(r);
  } catch (err) {
    console.error('레이드 턴 연출을 못 그려 멈춘 그림으로 보여 줍니다:', err?.message ?? err);
  }
  Object.assign(r, { prev: null, drawing: false });
  setTimeout(() => clip?.drop(), CLIP_KEEP_MS).unref(); // 다음 턴 그림으로 바뀐 뒤에 지운다
  if (!live()) return;
  if (!gif) { showStill(r, outcome); return; }
  r.turnGif = gif;
  requestRender(r, { image: true, immediate: true });
  await Promise.race([afterFlush(r), new Promise(done => setTimeout(done, UPLOAD_WAIT_MS))]);
  if (!live()) return;
  const wait = MOVE_LOAD_MS + gif.length / MOVE_BYTES_PER_MS + ms + (outcome === 'clear' ? MOVE_CLEAR_MS : MOVE_READ_MS);
  r.timer = setTimeout(() => {
    if (!live()) return;
    r.turnGif = null;
    if (outcome) finishRaid(r, outcome); else nextTurn(r);
  }, outcome ? wait : Math.max(wait, resultMsFor(r.battle)));
}

// ── 턴 결과: 멈춘 그림 ── 습격·혜성과 에스카톤은 장면을 바꿔 가며 보여 준다
function showStill(r, outcome) {
  const last = r.battle.lastTurn, { turn } = r.battle;
  if (outcome && last?.escaton) { escFlow().showEscatonEnd(r, outcome); return; } // 에스카톤으로 끝나는 턴(전멸·토벌·시간 초과 모두): 바로 결과로 넘기지 않고 폭발 → 사그라듦 → 소거까지 보여 준다
  if (outcome) { finishRaid(r, outcome); return; }
  r.showingResult = true;
  r.escStage = last?.escaton ? 0 : undefined; // 에스카톤 턴: 폭발(0) → 사그라듦(1)
  r.ambushStage = last?.ambushLanded || last?.cometLanded ? 0 : 3; // 습격 착지 턴이면 충돌 장면(0)부터
  requestRender(r, { image: true, immediate: true });
  const live = () => isCurrent(r) && r.phase === 'battle' && r.battle.turn === turn, endResult = () => { if (live()) nextTurn(r); };
  if (r.ambushStage === 0) { // 폭발 장면을 보여 준 뒤 잔잔한 마지막 장면(3)으로 — 사용자 요청: 이 둘만 보여 준다
    setTimeout(() => {
      if (!live() || !r.showingResult) return;
      r.ambushStage = 3;
      requestRender(r, { image: true, immediate: true });
    }, AMBUSH_EXPLODE_MS);
  } else if (last?.escaton) { escFlow().playEscStages(r, turn, endResult); return; } // 에스카톤: 각 장면이 실제로 올라간 뒤부터 정해진 시간만큼 보여 주고, 끝나면 다음 턴(시계 기준 고정 시각이 아니라 올라간 시점 기준 — 업로드가 느려도 장면이 건너뛰어지거나 들쭉날쭉하지 않게)
  r.timer = setTimeout(endResult, r.ambushStage === 0 ? AMBUSH_EXPLODE_MS + AMBUSH_CALM_MS : resultMsFor(r.battle)); // 몬스터가 ui.resultMs 를 정하면 그 시간(??? 는 글리치 연출이 잘 보이게 더 길게)
}

// 지금 요청된 화면 갱신이 끝날 때까지(없으면 바로) 기다린다 — 그림이 실제로 올라간 뒤부터 시간을 재는 연출이 쓴다.
function afterFlush(r) {
  if (!r.flushing && !r.flushTimer) return Promise.resolve();
  return new Promise(res => { (r.flushWaiters ||= []).push(res); });
}
// 에스카톤(알바트리온) 장면 진행은 Monster/알바트리온/흐름.js — 처음 쓸 때 이 파일의 화면 도구를 넘겨 만든다.
let escFlowInst = null;
const escFlow = () => (escFlowInst ??= findMonsterExport('흐름', 'escaton')({ isCurrent, requestRender, clearTimer, finishRaid, afterFlush }));

// 레이드를 끝낸다. XP 정지 해제 · 보상 지급 · 상태 저장 · 복구 안내 후 결과 화면을 바로 보내게 한다.
// 남아 있는 몬스터가 전멸·시간 초과로 이겼을 때: 도주하지 않고 모집 상태로 돌아가며, 모든 유저가 고정 XP를 잃는다.
// XP 정지는 그대로 두고(레이드가 이어짐), 대기 차감은 다시 시작한다.
function onPersistentDefeat(r, outcome) {
  clearTimer(r);
  closeHelpReplies(r);
  deleteStartMention(r);
  const penaltyXp = raidRules(r).defeatPenaltyXp ?? 0;
  let deducted = null;
  if (penaltyXp > 0 && r.freezesXp && !isExcludedGuild(r.guildId)) deducted = deductXpFromAll(r.guildId, penaltyXp, `레이드 패배 '${r.monster.name}' (${OUTCOME_TEXT[outcome]})`);
  r.defeatStacks = (r.defeatStacks || 0) + 1;
  r.lostPerUser = (r.lostPerUser || 0) + penaltyXp;
  logSystem({ 유형: '레이드', 내용: `패배 ${r.defeatStacks}회 — ${r.monster.name} / ${OUTCOME_TEXT[outcome]}${r.battle ? `, ${r.battle.turn}턴, 남은 HP ${r.battle.hp}/${r.battle.maxHp}` : ''} / 모든 유저 -${penaltyXp} XP (${deducted?.affected ?? 0}명)` });
  const channel = r.message?.channel;
  const notice = { kind: 'defeat', defeatHeader: r.monster.ui?.defeatHeader, outcome, xp: penaltyXp, stacks: r.defeatStacks, lost: Math.round(r.lostPerUser), details: deducted?.affected ? [`${deducted.affected.toLocaleString()}명 · 합계 : -${deducted.total.toLocaleString()} XP`] : [] };
  // 모집 상태로 되돌린다(파티·전투 초기화, 대기 시간은 이어서)
  r.party = [];
  r.battle = null;
  r.showingResult = false;
  r.turnGif = null;
  r.phase = 'recruit';
  r.waitSince = Date.now();
  saveActive(r);
  if (channel) channel.send({ ...buildEndNoticePayload(notice), allowedMentions: { parse: [] } }).catch(() => {});
  requestRender(r, { image: true, immediate: true });
  startCountdown(r);
}

function finishRaid(r, outcome) {
  if (isPersistent(r) && (outcome === 'wipe' || outcome === 'timeout') && isCurrent(r)) { onPersistentDefeat(r, outcome); return; }
  clearTimer(r);
  if (r.countdownTimer) { clearTimeout(r.countdownTimer); r.countdownTimer = null; }
  if (r.bumpTimer) { clearTimeout(r.bumpTimer); r.bumpTimer = null; }
  r.phase = 'ended';
  r.turnGif = null;
  r.outcome = outcome;
  r.endedAt = Date.now();
  if (isCurrent(r)) raids.delete(r.guildId);
  closeHelpReplies(r); // 전투 중에 연 가이드도 레이드가 끝나면 닫는다
  deleteStartMention(r);
  // XP를 멈추는 레이드가 다른 서버에 아직 남아 있으면 정지를 유지한다.
  if (r.freezesXp) setRaidXpFrozen([...raids.values()].some(x => x.freezesXp));
  delete state.active[r.guildId];
  saveState(state);

  const rewards = [];
  if (outcome === 'clear' && r.battle) {
    // 한 번도 직접 행동하지 않은(전부 자동 공격) 파티원은 자리만 차지한 것으로 보고 보상하지 않는다.
    const eligible = r.battle.members.filter(mem => mem.manualActions > 0);
    const mvp = eligible.reduce((best, mem) => (!best || contribution(r.battle, mem) > contribution(r.battle, best) ? mem : best), null);
    for (const mem of eligible) {
      // 남아 있는 몬스터(???)의 MVP는 XP 없이 자기 아이템(블랙월 게이트웨이)만 받는다.
      const itemOnly = isPersistent(r) && mem === mvp && raidRules(r).mvpItem === 'gateway';
      const xp = itemOnly ? 0 : clearXpOf(r) + (mem === mvp ? mvpBonusOf(r) : 0);
      // 해킹 툴(룰렛 꽝 번복권)도 1개씩 — 레벨 시스템이 없는 테스트 서버에도 줘서 룰렛에서 시험해 볼 수 있게 한다.
      // 남아 있는 몬스터(???)는 MVP에게 해킹 툴 대신 자기 아이템(블랙월 게이트웨이)을 주고, 일반 파티원은 해킹 툴 1개씩.
      const wantsGateway = isPersistent(r) && mem === mvp && raidRules(r).mvpItem === 'gateway';
      // 알바트리온: 파티원 전원이 역린을 받는다(MVP 2개, 일반 1개). 해킹 툴은 주지 않는다.
      const wantsReroll = isRerollRaid(r);
      const hackTool = wantsGateway || wantsReroll ? false : grantHackTool(r.guildId, mem.userId); // 최대 보유면 false(못 받음)
      const gateway = wantsGateway ? grantGateway(r.guildId, mem.userId) : false; // 최대 보유면 false(못 받음)
      const reroll = wantsReroll ? grantReroll(r.guildId, mem.userId, mem === mvp ? 2 : 1) : 0;
      rewards.push({ userId: mem.userId, xp, mvp: mem === mvp, hackTool, gateway, gatewayFull: wantsGateway && !gateway, reroll, rerollFull: wantsReroll && !reroll });
      if (isExcludedGuild(r.guildId) || xp <= 0) continue;
      const result = applyXp(r.guildId, mem.userId, xp, `레이드 토벌 '${r.monster.name}'${mem === mvp ? ' (MVP)' : ''}`);
      if (result.leveledUp) announceLevelUp(r.client, r.guildId, mem.userId, result.newLevel);
    }
  }
  // 전멸·시간 초과·무참가로 몬스터가 도망치면 그 서버의 모든 유저가 XP를 잃는다(레벨 시스템이 없는 테스트 서버는 문구만).
  const penalty = PENALTY_OUTCOMES.has(outcome);
  const penaltyXp = penalty ? rollPenaltyXp() : 0; // 테스트 서버(문구만)도 같은 방식으로 뽑은 값을 보여 준다
  let deducted = null;
  if (penalty && !isExcludedGuild(r.guildId)) {
    deducted = deductXpFromAll(r.guildId, penaltyXp, `레이드 토벌 실패 '${r.monster.name}' (${OUTCOME_TEXT[outcome]})`);
  }
  const penalized = deducted?.affected ?? 0;

  logSystem({
    유형: '레이드',
    내용: `레이드 종료 — ${r.monster.name} / ${OUTCOME_TEXT[outcome]}` +
      (r.battle ? ` / ${r.battle.turn}턴, 남은 HP ${r.battle.hp}/${r.battle.maxHp}` : '') +
      (rewards.length ? ` / 보상: ${rewards.map(x => `${userLabel(x.userId)} +${x.xp}${x.reroll ? ` +${REROLL_NAME}` : x.rerollFull ? ` (${REROLL_NAME} 보유 한도)` : x.gateway ? ` +${GATEWAY_NAME}` : x.gatewayFull ? ` (${GATEWAY_NAME} 보유 한도)` : x.hackTool ? ` +${HACK_TOOL_NAME}` : ` (${HACK_TOOL_NAME} 보유 한도)`}`).join(', ')}` : '') +
      (penalized ? ` / 벌칙: 모든 유저 -${penaltyXp} XP (${penalized}명)` : ''),
  });

  // 복구 안내는 채널에 따로 한 줄 올린다 — 결과 화면은 위쪽 메시지라 묻혀 있을 수 있어서.
  // 토벌 실패(벌칙)면 복구 안내 대신 XP를 잃었다는 안내를 올린다.
  // 바로 보내면 결과 화면(그림 그리기·전송)보다 먼저 떠서, 결과 화면을 올린 뒤 조금 있다가 보낸다(flush).
  if (r.freezesXp && r.message?.channel) {
    r.endNotice = { kind: penalty ? 'penalty' : 'recover', xp: penaltyXp, details: endNoticeDetail(r, deducted) };
  }
  r.rewards = rewards;
  requestRender(r, { image: true, immediate: true });
}

// ── 버튼 ('raid:' 프리픽스) ─────────────────────────────────────
async function handleRaidButton(interaction) {
  const [, kind, arg] = interaction.customId.split(':');

  if (kind === 'help') {
    const rr = raids.get(interaction.guildId);
    await interaction.reply(buildHelpView(rr?.monster ?? MONSTERS[0]));
    // 레이드가 진행 중이면 기억해 뒀다가 전투 시작·레이드 종료 때 닫는다. 15분 지난 건(못 지움) 목록에서 뺀다.
    if (rr && rr.phase !== 'ended') {
      const now = Date.now();
      rr.helpReplies = rr.helpReplies.filter(h => now - h.at < HELP_DELETABLE_MS);
      rr.helpReplies.push({ interaction, at: now });
    }
    return;
  }

  // 바로 시작 확인 메시지(1~3명)의 버튼 — 레이드 메시지가 아니라 그 사람에게만 보이는 메시지에 달려 있다.
  if (kind === 'solo') {
    const rr = raids.get(interaction.guildId);
    if (arg !== 'yes') {
      await interaction.deferUpdate();
      await interaction.deleteReply().catch(() => {});
      return;
    }
    if (!rr || rr.phase !== 'recruit') {
      await interaction.update(notice('⌛ 이미 시작됐거나 끝난 레이드예요.'));
      return;
    }
    const uid = interaction.user.id;
    if (!rr.party.length || (rr.party[0].userId !== uid && !ADMIN_IDS.includes(uid))) {
      await interaction.update(notice('▶️ 바로 시작은 방장과 관리자만 할 수 있어요.'));
      return;
    }
    logSystem({ 유형: '레이드', 유저: userLabel(uid), 내용: `바로 시작(확인) — ${rr.party.length}명으로 출발` });
    startBattle(rr, { by: uid });
    // 시작했다는 안내는 따로 띄우지 않고, 혼자 시작 확인 메시지만 지운다(전투 화면이 바로 바뀌므로).
    await interaction.deferUpdate();
    await interaction.deleteReply().catch(() => {});
    return;
  }

  const r = raids.get(interaction.guildId);
  if (r?.movedFrom.has(interaction.message.id)) {
    await interaction.reply(notice('⬇️ 레이드 메시지가 채팅 맨 아래로 옮겨졌어요. 아래 메시지에서 다시 눌러 주세요!', { ephemeral: true }));
    return;
  }
  if (!r || r.message?.id !== interaction.message.id) {
    await interaction.reply(notice('⌛ 이미 끝난 레이드예요.', { ephemeral: true }));
    return;
  }

  if (kind === 'role' || kind === 'leave' || kind === 'start') {
    if (r.phase !== 'recruit') {
      await interaction.reply(notice('⚔️ 이미 전투가 시작됐어요.', { ephemeral: true }));
      return;
    }
    const userId = interaction.user.id;
    // 바로 시작: 방장(지금 남아 있는 가장 먼저 참가한 사람)과 관리자만. 모집 시간을 다 기다리지 않고 출발한다.
    if (kind === 'start') {
      if (r.party.length === 0) {
        await interaction.reply(notice('아직 참가자가 없어요.', { ephemeral: true }));
        return;
      }
      if (needsFullParty(r) && r.party.length < rolesOfMonster(r.monster).length) {
        await interaction.reply(notice('⚠️ 모든 속성이 모여야 시작할 수 있어요.', { ephemeral: true }));
        return;
      }
      if (r.party[0].userId !== userId && !ADMIN_IDS.includes(userId)) {
        await interaction.reply(notice(`▶️ 바로 시작은 방장 **${r.party[0].name}**님과 관리자만 누를 수 있어요.`, { ephemeral: true }));
        return;
      }
      // 자리가 덜 찼으면(일반 레이드 1~3명) 인원·난이도를 본인에게만 한 번 더 알리고 묻는다. 확인 버튼을 누르면 그때 인원으로 시작한다.
      const n = r.party.length;
      if (n < rolesOfMonster(r.monster).length) {
        // 고난이도는 인원이 적어도 4인 난이도라 전용 문구로 경고한다(남아 있는 몬스터면 모집 마감이 없다는 것도 알린다).
        const hard = difficultySize(r.monster, n) > n;
        const text = hard
          ? `🔥 **지금 파티에 ${n}명이에요.**\n고난이도 몬스터는 인원과 상관없이 **${difficultySize(r.monster, n)}인 난이도**로 싸워요. 그래도 도전할까요?${isPersistent(r) ? '\n-# 모집 마감이 없으니 다 모일 때까지 기다려도 돼요.' : ''}`
          : `👥 **지금 파티에 ${n}명이에요.**\n이대로 시작할까요? 모집 시간이 남아 있으면 더 기다릴 수도 있어요.\n-# ${n}인 난이도로 진행돼요.`;
        await interaction.reply(notice(text, {
          ephemeral: true,
          rows: [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('raid:solo:yes').setEmoji('⚔️').setLabel(`${n}명으로 ${hard ? '도전' : '시작'}`).setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId('raid:solo:no').setLabel('취소').setStyle(ButtonStyle.Secondary),
          )],
        }));
        return;
      }
      logSystem({ 유형: '레이드', 유저: userLabel(userId), 내용: `바로 시작 — ${r.party.length}명으로 출발` });
      startBattle(r, { by: userId });
      await interaction.deferUpdate();
      return;
    }
    const mine = r.party.find(p => p.userId === userId);
    if (kind === 'leave') {
      if (!mine) {
        await interaction.reply(notice('참가하지 않았어요.', { ephemeral: true }));
        return;
      }
      r.party = r.party.filter(p => p.userId !== userId);
      requestRender(r, { image: true });
      await interaction.deferUpdate();
      return;
    }
    if (!rolesOfMonster(r.monster).includes(arg)) return;
    if (r.party.some(p => p.role === arg && p.userId !== userId)) {
      await interaction.reply(notice('이미 다른 사람이 고른 역할이에요.', { ephemeral: true }));
      return;
    }
    if (mine) {
      mine.role = arg; // 참가 중이면 역할만 바꾼다
    } else {
      if (r.party.length >= PARTY_MAX) {
        await interaction.reply(notice('파티가 가득 찼어요.', { ephemeral: true }));
        return;
      }
      r.party.push({ userId, name: displayNameFromInteraction(interaction), role: arg });
    }
    // 4명이 차면 모집 시간이 남아 있어도 바로 출발한다.
    if (r.party.length >= PARTY_MAX) startBattle(r, { by: userId });
    else requestRender(r, { image: true });
    await interaction.deferUpdate();
    return;
  }

  if (kind === 'act') {
    if (r.phase !== 'battle') {
      await interaction.reply(notice('⏳ 아직 모집 중이에요.', { ephemeral: true }));
      return;
    }
    if (r.showingResult) {
      await interaction.reply(notice('📜 턴이 끝났어요. 곧 다음 턴이 시작돼요!', { ephemeral: true }));
      return;
    }
    const error = checkChoice(r.battle, interaction.user.id, arg);
    if (error) {
      await interaction.reply(notice(`⚠️ ${error}`, { ephemeral: true }));
      return;
    }
    choose(r.battle, interaction.user.id, arg);
    // 마지막 사람이 고르면 턴을 처리하고 결과(새 그림)를 바로 보낸다.
    // 아직 남았으면 카드 리본(행동 선택! → 준비)을 바꾼 그림을 잠깐 모았다가 한 번에 보낸다.
    if (allChosen(r.battle)) advanceTurn(r);
    else { requestRender(r, { image: true }); lookAhead(r); }
    await interaction.deferUpdate();
  }
}

// ── 스케줄러 ────────────────────────────────────────────────────
// ── 재시작 후 이어가기 ──────────────────────────────────────────
// 메시지의 컴포넌트(컨테이너 안쪽까지 펼쳐서) 목록
function flatComponents(message) {
  const top = (message?.components ?? []).map(c => c.toJSON?.() ?? c).filter(Boolean);
  const all = top.flatMap(c => (c.type === ComponentType.Container ? c.components ?? [] : [c]));
  return all.flatMap(c => (c.type === ComponentType.ActionRow ? [c, ...(c.components ?? [])] : [c]));
}
function raidButtonKinds(message) {
  return new Set(flatComponents(message).map(c => c.custom_id).filter(id => id?.startsWith('raid:')).map(id => id.split(':')[1]));
}

// 예전 버전이 남긴 기록({ channelId, messageId }뿐)이나 기록 없이 찾은 메시지에서 모집 상태를 읽는다.
// 모집 화면(역할 버튼)일 때만 이어간다. 마감 시각은 화면의 '⏳ 00:41:48'과 그 글자를 고친 시각으로 계산하고,
// 못 읽으면 메시지를 올린 시각 + 모집 시간으로 본다. 참가자는 화면에 이름만 있고 유저 id가 없어 비운다.
function readLegacyRecruit(message) {
  if (!raidButtonKinds(message).has('role')) return null;
  const text = flatComponents(message).filter(c => c.type === ComponentType.TextDisplay).map(c => c.content).join('\n');
  const m = text.match(/⏳\s*(\d{1,2}):(\d{2}):(\d{2})/);
  const recruitEndsAt = m
    ? (message.editedTimestamp ?? message.createdTimestamp) + ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000
    : message.createdTimestamp + RECRUIT_MS;
  const monster = MONSTERS.find(x => text.includes(x.name)) ?? MONSTERS[0];
  return { phase: 'recruit', monsterId: monster.id, recruitEndsAt, party: [] };
}

// 저장된 상태로 레이드를 되살린다. 이어갔으면 true, 이어갈 수 없으면 false(호출부가 정리).
async function resumeRaid(client, message, saved) {
  const guildId = message.guildId;
  if (raids.has(guildId) || !MONSTERS.length) return false;
  const info = saved?.phase ? saved : readLegacyRecruit(message);
  if (!info || (info.phase !== 'recruit' && info.phase !== 'battle')) return false;
  if (info.phase === 'battle' && !info.battle) return false;
  const monster = MONSTERS.find(x => x.id === info.monsterId) ?? ALL_MONSTERS.find(x => x.id === info.monsterId) ?? MONSTERS[0]; // 이미 출현한 레이드는 꺼 둔 몬스터여도 이어간다
  const now = Date.now();
  const r = {
    client,
    monster,
    boss: info.bossId ? ALL_MONSTERS.find(x => x.id === info.bossId) ?? null : null,
    guildId,
    channelId: message.channelId,
    message,
    imageUrl: null,
    phase: info.phase,
    party: Array.isArray(info.party) ? info.party : [],
    recruitEndsAt: monster.raid?.persistent ? null : info.recruitEndsAt || now,
    waitedMs: info.waitedMs || 0,
    waitSince: monster.raid?.persistent && info.phase === 'recruit' ? (info.waitSince || now) : null,
    drainedMs: info.drainedMs || 0,
    drainLost: info.drainLost ?? Math.max(0, (info.lostPerUser || 0) - (info.defeatStacks || 0) * (monster.raid?.defeatPenaltyXp ?? 0)),
    lostPerUser: info.lostPerUser || 0,
    defeatStacks: info.defeatStacks || 0,
    battle: null,
    battleEndsAt: 0,
    turnEndsAt: 0,
    timer: null,
    freezesXp: !isExcludedGuild(guildId),
    movedFrom: new Set(),
    helpReplies: [],
  };
  rememberImageUrl(r, message);
  r.imageSrc = !r.imageUrl ? null : message.attachments?.size === 0 ? r.imageUrl : `attachment://${r.imageUrl.includes(GIF_NAME) ? GIF_NAME : PNG_NAME}`; // 미리 올려 둔 턴 연출이면 첨부가 없다
  if (info.phase === 'battle') {
    r.battle = { ...info.battle, monster: rebindAmbush(info.battle, monster) }; // 습격 중이던 전투는 위장·진짜 몬스터를 다시 맞춘다
    r.battleStartedAt = info.battleStartedAt || now;
    // 봇이 꺼져 있던 동안 전투 시간이 다 지나갔어도 한 턴은 고를 수 있게 한다.
    r.battleEndsAt = Math.max(info.battleEndsAt || 0, now + TURN_MS);
  }
  raids.set(guildId, r);
  if (r.freezesXp) {
    setRaidXpFrozen(true);
    // 출현 시각. 예전 기록엔 없어서 레이드 메시지를 올린 시각으로 본다(아래로 다시 올린 메시지면 조금 늦게 잡힘).
    r.frozenAt = info.frozenAt || message.createdTimestamp || now;
  }
  saveActive(r);
  logSystem({
    유형: '레이드',
    내용: `재시작 후 레이드 이어가기 — ${monster.name} / ${r.phase === 'recruit' ? `모집 중(파티 ${r.party.length}명${isPersistent(r) ? ', 마감 없음' : `, 마감 ${clock(r.recruitEndsAt, true)} 남음`})` : `전투 ${r.battle.turn}턴`}` +
      (saved?.phase ? '' : ' (예전 기록에서 복구)'),
  });

  if (r.phase === 'recruit' && isPersistent(r)) {
    // 남아 있는 몬스터: 마감 없음. 꺼져 있던 사이 대기 차감을 따라잡는다.
    tickDrain(r);
    if (r.party.length >= PARTY_MAX) { startBattle(r); return true; }
  } else if (r.phase === 'recruit') {
    const left = r.recruitEndsAt - Date.now();
    if (left <= 0) { await onRecruitEnd(r); return true; } // 꺼져 있던 사이 모집이 끝났으면 바로 마감 처리
    if (r.party.length >= PARTY_MAX) { startBattle(r); return true; }
    r.timer = setTimeout(() => onRecruitEnd(r).catch(err => console.error('레이드 모집 마감 처리 실패:', err)), left);
  } else {
    // 마지막 턴을 보여 주던 중이었으면 남은 마무리부터 한다.
    const over = r.battle.hp <= 0 ? 'clear' : r.battle.members.every(m => m.hp <= 0) ? 'wipe' : null;
    if (over) { finishRaid(r, over); return true; }
    // 결과 화면 도중이었으면 다음 턴 선택 화면부터. 이미 고른 행동은 그대로 두고, 고를 시간은 새로 준다.
    r.showingResult = false;
    if (allChosen(r.battle)) {
      if (holdWarning(r)) { startCountdown(r); return true; }
      advanceTurn(r); startCountdown(r); return true;
    }
    armTurnTimer(r);
  }
  requestRender(r, { image: true, immediate: true });
  startCountdown(r);
  return true;
}

// 이어갈 수 없는 레이드 메시지를 '봇 점검으로 사라졌다'로 정리한다.
async function markInterrupted(message) {
  if (!MONSTERS.length) {
    await message.edit({ content: `# ${OUTCOME_TEXT.restart}`, embeds: [], components: [] }).catch(() => {});
    return;
  }
  const ghost = { monster: MONSTERS[0], battle: null, party: [], freezesXp: false, imageUrl: null };
  // 예전 버전(임베드)으로 띄운 메시지는 V2로 바꿀 수 없을 수 있어, 실패하면 글자만으로 정리한다.
  await message.edit(await endView(ghost, 'restart')).catch(() =>
    message.edit({ content: `# ${OUTCOME_TEXT.restart}`, embeds: [], components: [] }).catch(() => {}),
  );
}

async function recoverInterruptedRaids(client) {
  const handled = new Set(); // 처리한 메시지 id
  for (const [guildId, saved] of Object.entries(state.active)) {
    const channel = await client.channels.fetch(saved.channelId).catch(() => null);
    const message = channel && await channel.messages.fetch(saved.messageId).catch(() => null);
    if (message) handled.add(message.id);
    const resumed = message && await resumeRaid(client, message, saved).catch(err => {
      console.error('레이드 이어가기 실패:', err);
      logError('레이드', '재시작 후 레이드 이어가기 실패 — 점검 중단으로 정리', err);
      cleanupFailedResume(guildId);
      return false;
    });
    if (resumed) continue;
    if (state.active[guildId]?.messageId === saved.messageId) { delete state.active[guildId]; saveState(state); }
    if (message) await markInterrupted(message).catch(err => console.error('중단된 레이드 정리 실패:', err));
  }
  // 기록이 없어도(저장 파일이 지워졌거나 덮어써진 경우) 놀이터에 버튼이 살아 있는 레이드 메시지가 남아 있으면 이어간다.
  // 레이드 메시지는 묻힘 방지로 늘 채널 맨 아래 근처에 있다.
  if (raids.has(GUILD_ID)) return;
  const channel = await client.channels.fetch(PLAYGROUND_CHANNEL_ID).catch(() => null);
  const recent = channel?.messages && await channel.messages.fetch({ limit: 30 }).catch(() => null);
  if (!recent) return;
  const me = client.user?.id;
  const orphans = [...recent.values()]
    .filter(msg => !handled.has(msg.id) && (!me || msg.author?.id === me) && raidButtonKinds(msg).size > 0)
    .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
  for (const msg of orphans) {
    const resumed = !raids.has(GUILD_ID) && await resumeRaid(client, msg, null).catch(err => {
      console.error('레이드 이어가기 실패:', err);
      cleanupFailedResume(GUILD_ID);
      return false;
    });
    if (!resumed) await markInterrupted(msg).catch(() => {});
  }
}
function cleanupFailedResume(guildId) {
  const r = raids.get(guildId);
  if (!r) return;
  clearTimer(r);
  if (r.countdownTimer) clearTimeout(r.countdownTimer);
  raids.delete(guildId);
  if (r.freezesXp && ![...raids.values()].some(x => x.freezesXp)) setRaidXpFrozen(false);
  delete state.active[guildId];
  saveState(state);
}

async function spawnScheduled(client) {
  if (raids.has(GUILD_ID)) return;
  const guild = client.guilds.cache.get(GUILD_ID);
  const channel = guild && await client.channels.fetch(PLAYGROUND_CHANNEL_ID).catch(() => null);
  const monsterId = validMonsterId(state.nextMonsterId); // 미리 정해 둔 몬스터(없거나 지워진 몬스터면 무작위)
  scheduleNextSpawn(); // 성공 여부와 관계없이 다음 일정을 잡는다(실패한 출현을 1분마다 재시도하지 않게)
  if (!channel) {
    logError('레이드', '레이드 자동 출현 실패 — 놀이터 채널을 찾을 수 없음', null);
    return;
  }
  await spawnRaid(client, channel, { monsterId });
}

function startRaidScheduler(client) {
  if (!painter.running()) warmUp(MONSTERS); // 일꾼이 있으면 일꾼이 준비한다. 그림 엔진·글자 모양을 잘게 나눠 미리 준비(첫 레이드가 봇을 멈추지 않게)
  // 이어갈 레이드가 있으면 메시지를 불러오는 동안에도 XP가 새지 않게 미리 멈춰 두고, 다 끝난 뒤 실제 상태로 맞춘다.
  if (Object.keys(state.active).some(g => !isExcludedGuild(g))) setRaidXpFrozen(true);
  recoverInterruptedRaids(client)
    .catch(err => console.error('중단된 레이드 정리 실패:', err))
    .finally(() => { if (![...raids.values()].some(r => r.freezesXp)) setRaidXpFrozen(false); });
  if (!state.autoSpawn) {
    if (state.nextSpawnAt || state.nextMonsterId) { state.nextSpawnAt = null; state.nextMonsterId = null; saveState(state); } // 중지 중엔 일정을 두지 않는다
  } else if (!state.nextSpawnAt) scheduleNextSpawn();
  else {
    if (Date.now() - state.nextSpawnAt > 60 * 60_000) rescheduleOverdue();
    // 예전 기록(다음 몬스터 없음)이거나 그 몬스터 파일이 빠졌으면 무작위로 다시 정한다
    if (!validMonsterId(state.nextMonsterId)) { state.nextMonsterId = pickAutoMonsterId(state.nextSpawnAt); saveState(state); }
  }
  setInterval(() => {
    if (!state.autoSpawn || !state.nextSpawnAt || Date.now() < state.nextSpawnAt) return;
    // 출현 시각에 이미 레이드가 떠 있으면(관리자 소환 등) 이번 출현은 건너뛰고 다음 일정을 잡는다
    // — 그대로 두면 그 레이드가 끝나자마자 1분 안에 또 떠 버린다.
    if (raids.has(GUILD_ID)) { scheduleNextSpawn(); return; }
    spawnScheduled(client).catch(err => console.error('레이드 자동 출현 실패:', err));
  }, SCHEDULER_TICK_MS);
}

// 그 서버에 레이드가 진행 중이라 놀이터(미니게임·/레벨·/랭킹·일일 퀴즈)를 멈춰야 하는지.
// 서버마다 따로 본다 — 테스트 서버 레이드는 테스트 서버만, 본서버 레이드는 본서버만 막는다.
function isPlaygroundPaused(guildId = GUILD_ID) {
  return raids.has(guildId);
}

// ── 관리자(/관리 → XP 관리)용 ─────────────────────────────────────
function getRaidStatus(guildId) {
  const r = raids.get(guildId);
  return {
    active: !!r,
    phase: r?.phase ?? null,
    monsterName: r?.monster.name ?? null,
    autoSpawn: !!state.autoSpawn,
    nextSpawnAt: state.nextSpawnAt,
    nextMonster: state.autoSpawn ? ([...MONSTERS, ...HARD_MONSTERS].find(m => m.id === state.nextMonsterId) ?? null) : null, // 다음 자동 출현 몬스터
  };
}

// 본서버 자동 출현 가동/중지. 켜면 오늘부터 1~2일(무작위) 뒤 시간대에 첫 출현을 잡고, 끄면 일정을 지운다.
function setAutoSpawn(on) {
  state.autoSpawn = !!on;
  if (on) scheduleNextSpawn();
  else { state.nextSpawnAt = null; state.nextMonsterId = null; saveState(state); }
  return getRaidStatus(GUILD_ID);
}

// 다음 자동 출현 시각을 관리자가 직접 정한다(무작위로 잡힌 값을 덮어씀). 자동 출현이 가동 중일 때만.
// 출현 뒤 그다음 일정은 평소처럼 1~2일 무작위로 다시 잡힌다. 실패하면 이유 문자열, 성공하면 null.
function setNextSpawnAt(epochMs, now = Date.now()) {
  if (!state.autoSpawn) return '자동 출현이 중지돼 있어요. 먼저 가동해 주세요.';
  if (!Number.isFinite(epochMs) || epochMs <= now) return '지금보다 뒤의 시각을 적어 주세요.';
  if (epochMs - now > MAX_MANUAL_SPAWN_AHEAD_DAYS * 86400_000) return `${MAX_MANUAL_SPAWN_AHEAD_DAYS}일 안쪽으로만 정할 수 있어요.`;
  state.nextSpawnAt = epochMs;
  fitMonsterToTime();
  saveState(state);
  return null;
}

// 다음 자동 출현 몬스터를 관리자가 바꾼다(monsterId 또는 'random' — 무작위로 다시 뽑기). 자동 출현이 가동 중일 때만.
// 실패하면 이유 문자열, 성공하면 null. 출현 뒤 그다음 몬스터는 평소처럼 무작위로 다시 정해진다.
function setNextMonster(monsterId) {
  if (!state.autoSpawn) return '자동 출현이 중지돼 있어요. 먼저 가동해 주세요.';
  const id = monsterId === 'random' ? pickAutoMonsterId(state.nextSpawnAt) : validMonsterId(monsterId);
  if (!id) return '그 몬스터를 찾을 수 없어요. 다시 골라 주세요.';
  state.nextMonsterId = id;
  saveState(state);
  return null;
}

// 본서버에서는 놀이터에, 그 외(테스트 서버)에서는 버튼을 누른 채널에 띄운다. monsterId가 없으면 무작위.
async function forceSpawnRaid(interaction, monsterId = null) {
  const channel = interaction.guildId === GUILD_ID
    ? await interaction.client.channels.fetch(PLAYGROUND_CHANNEL_ID).catch(() => null)
    : interaction.channel;
  if (!channel) return '놀이터 채널을 찾을 수 없어요.';
  return spawnRaid(interaction.client, channel, { forced: true, monsterId });
}

// 관리자: 모집 중인 레이드에서 참가자 한 명을 뺀다(자리를 비운 사람 정리용). 전투 중에는 못 뺀다.
function getRaidParty(guildId) {
  const r = raids.get(guildId);
  return r?.phase === 'recruit' ? r.party.map(p => ({ userId: p.userId, name: p.name, role: p.role })) : [];
}
function kickFromRaid(guildId, userId) {
  const r = raids.get(guildId);
  if (!r || r.phase !== 'recruit') return null;
  const member = r.party.find(p => p.userId === userId);
  if (!member) return false;
  r.party = r.party.filter(p => p.userId !== userId);
  saveActive(r);
  requestRender(r, { image: true });
  return member;
}

async function forceEndRaid(guildId) {
  const r = raids.get(guildId);
  if (!r) return false;
  finishRaid(r, 'admin');
  return true;
}

module.exports = {
  pickAutoMonsterId,
  handleRaidButton,
  startRaidScheduler,
  isPlaygroundPaused,
  getRaidStatus,
  setAutoSpawn,
  setNextSpawnAt,
  setNextMonster,
  noteChannelMessage,
  forceSpawnRaid,
  forceEndRaid,
  getRaidParty,
  kickFromRaid,
  raidForTest: (guildId) => raids.get(guildId), // 테스트용(진행 중인 레이드 상태를 직접 만져 보려고)
  effectLines, // 테스트용(전투 화면 상태 줄)
  recruitView, battleView, endView, buildHelpView, buildEndNoticePayload, // 테스트용(예시 페이지가 화면을 그릴 때)
};
