// 레이드 전체 흐름 통합 테스트: 실제 discord.js 빌더 + 가짜 채널/인터랙션, 타이머는 수동 실행.
// 직접 실행하지 말고 node tests/raid/실행.js 로 — 임시 폴더에 handlers 등을 복사해 그 안에서 돌린다(DB/를 건드리지 않게).
const path = require('path');
const fs = require('fs');
const root = __dirname;
const timers = [];
global.setTimeout = (fn, ms) => { const t = { fn, ms, cancelled: false, unref() { return t; } }; timers.push(t); return t; };
global.clearTimeout = (t) => { if (t) t.cancelled = true; };
const realSetInterval = setInterval;
const intervals = []; // 스케줄러 같은 주기 작업은 실행하지 않고 모아 두기만 한다(테스트에서 직접 부름)
global.setInterval = (fn, ms) => { intervals.push({ fn, ms }); return { unref() {} }; };
// 화면 대기열 타이머(짧음)와 게임 타이머(모집 마감·턴, 김)를 구분해 실행한다.
async function flushRender() {
  for (let guard = 0; guard < 50; guard++) {
    const due = timers.filter(t => !t.cancelled && t.ms <= 1000);
    if (!due.length) { await new Promise(r => setImmediate(r)); if (!timers.some(t => !t.cancelled && t.ms <= 1000)) return; continue; }
    for (const t of due) { timers.splice(timers.indexOf(t), 1); await t.fn(); }
    await new Promise(r => setImmediate(r));
  }
}
const runTimers = async () => { const due = timers.filter(t => !t.cancelled && t.ms > 1000); for (const t of due) { timers.splice(timers.indexOf(t), 1); await t.fn(); } await flushRender(); };

const raidMod = require(path.join(root, 'handlers/레이드/index.js'));
const noteText = (p) => require(path.join(root, 'handlers/공통/카드.js')).messageText({ components: (p.components ?? []).map(c => c.toJSON?.() ?? c) }); // 종료 안내 카드의 글자
const origHandle = raidMod.handleRaidButton, origEnd = raidMod.forceEndRaid, origSpawn = raidMod.forceSpawnRaid;
raidMod.handleRaidButton = async (it) => { await origHandle(it); await flushRender(); };
raidMod.forceEndRaid = async (g = 'gMain') => { const v = await origEnd(g); await flushRender(); return v; };
raidMod.forceSpawnRaid = async (...a) => { const v = await origSpawn(...a); await flushRender(); return v; };
const lv = require(path.join(root, 'handlers/레벨/레벨링.js'));
const assert = (c, m) => { if (!c) { console.error('❌', m); process.exitCode = 1; } else console.log('✅', m); };

const sent = [];
let current = null; // 레이드 메시지 최신 payload
let lastEdit = null; const editTurns = [];
const message = { id: 'msg1', channel: null, edit: async (p) => { current = p; lastEdit = p; if (p.files) images.push(p.files[0].attachment); const m = desc().match(/TURN (\d+)/); if (m) editTurns.push(+m[1]); return message; } };
const channel = { id: 'ch1', guildId: 'gMain', name: '놀이터', send: async (p) => { sent.push(p); if (!message.channel || (p.components && !p.reply)) { message.channel = channel; current = p; if (p.files) images.push(p.files[0].attachment); return message; } return { id: 'x', delete: async () => {} }; } };
const client = { channels: { fetch: async () => channel }, guilds: { cache: new Map() } };
const parts = () => current.components.map(c => c.toJSON()).flatMap(c => (c.type === 17 ? c.components : [c]));
const desc = () => parts().filter(c => c.type === 10).map(c => c.content).join('\n');
// 메시지 payload 의 글자: 예전 content 와 v2 카드(컨테이너·섹션 안 TextDisplay)를 모두 모은다.
const pText = (p) => {
  const out = [p?.content || ''];
  const walk = (list) => { for (const c of list || []) { const j = c?.toJSON?.() ?? c; if (j.type === 10) out.push(j.content); walk(j.components); } };
  walk(p?.components);
  return out.join('\n');
};
const buttons = () => parts().filter(c => c.type === 1).flatMap(r => r.components);
const hasImage = () => parts().some(c => c.type === 12);
const images = [];

function fakeInteraction(userId, customId) {
  const it = {
    customId, guildId: 'gMain', user: { id: userId, username: 'u' + userId }, member: { displayName: '유저' + userId },
    message, replied: null, updated: null,
    reply: async (p) => { it.replied = p; },
    deferUpdate: async () => { it.deferred = true; },
    update: async (p) => { it.updated = p; current = p; if (p.files) images.push(p.files[0].attachment); return { resource: { message: null } }; },
  };
  return it;
}

let ok4;
(async () => {
  lv.loadLevels();
  // 0) /xp에서 몬스터를 골라 소환: 없는 몬스터는 거부(아무것도 안 뜸)
  assert((await raidMod.forceSpawnRaid({ guildId: 'other', channel, client }, 'nope'))?.includes('찾을 수 없어요') && !raidMod.getRaidStatus(channel.guildId).active, '없는 몬스터 id로 소환하면 거부');
  // 1) 출현 → XP 정지 (고른 몬스터로)
  const err = await raidMod.forceSpawnRaid({ guildId: 'other', channel, client }, 'slime');
  assert(raidMod.getRaidStatus(channel.guildId).monsterName === '슬라임', '고른 몬스터(슬라임)로 소환');
  assert(!err, '출현 성공');
  assert(lv.isRaidXpFrozen() && lv.isMinigameXpFrozen(), '출현 중 XP 정지(미니게임 포함)');
  assert(hasImage() && desc().includes('역할 버튼을 눌러 참가') && /## ⏳ \d\d:\d\d:\d\d/.test(desc()) && current.components[0].toJSON().type === 17, '모집 화면: 컨테이너 안에 그림 + 00:00:00 타이머');
  assert(buttons().filter(b => b.custom_id?.startsWith('raid:role:')).length === 4, '역할 버튼 4개');

  // 2) 모집: 중복 역할 거부, 역할 변경, 3명 참가
  let it = fakeInteraction('1', 'raid:role:sword'); await raidMod.handleRaidButton(it);
  it = fakeInteraction('2', 'raid:role:sword'); await raidMod.handleRaidButton(it);
  assert(pText(it.replied).includes('이미 다른 사람'), '같은 역할 중복 거부');
  it = fakeInteraction('1', 'raid:role:archer'); await raidMod.handleRaidButton(it);
  assert(buttons().some(b => b.label?.includes('궁수 · 유저1')), '참가 중 역할 변경');
  await raidMod.handleRaidButton(fakeInteraction('2', 'raid:role:sword'));
  await raidMod.handleRaidButton(fakeInteraction('3', 'raid:role:healer'));
  assert(buttons().some(b => b.label === '궁수 · 유저1 👑') && !buttons().some(b => b.label?.includes('유저2 👑') || b.label?.includes('유저3 👑')), '방장(첫 참가자) 이름 옆에만 왕관');
  it = fakeInteraction('9', 'raid:act:attack'); await raidMod.handleRaidButton(it);
  assert(pText(it.replied).includes('모집 중'), '모집 중 행동 버튼 거부');

  // 3) 모집 마감(타이머) → 3인 전투 시작
  await runTimers();
  assert(desc().includes('TURN 1 · 행동을 고르세요') && buttons().some(b => b.custom_id === 'raid:act:skill'), '모집 마감 후 전투 화면(TURN 1)');
  it = fakeInteraction('9', 'raid:act:attack'); await raidMod.handleRaidButton(it);
  assert(pText(it.replied).includes('파티원만'), '파티원 아닌 사람 거부');

  // 4) 한 명만 고르면 화면에 ✅, 전원 고르면 같은 응답 안에서 턴 진행
  it = fakeInteraction('1', 'raid:act:skill'); await raidMod.handleRaidButton(it);
  assert(it.deferred && lastEdit.files && desc().includes('아직 고르지 않음') && !desc().split('아직 고르지 않음')[1].includes('유저1') && desc().includes('TURN 1'), '선택하면 카드 리본이 바뀐 그림으로 갱신, 대기 목록에서 빠짐');
  await raidMod.handleRaidButton(fakeInteraction('2', 'raid:act:attack'));
  it = fakeInteraction('3', 'raid:act:attack'); await raidMod.handleRaidButton(it);
  assert(it.deferred && lastEdit.files && desc().includes('TURN 1 종료') && buttons().filter(b => b.custom_id?.startsWith('raid:act:')).every(b => b.disabled), '마지막 선택 → 결과 화면(TURN 1 종료, 버튼 꺼짐)');
  { const t2 = fakeInteraction('2', 'raid:act:attack'); await raidMod.handleRaidButton(t2); assert(pText(t2.replied).includes('턴이 끝났어요'), '결과 화면 중 클릭은 안내만'); }
  await runTimers();
  assert(desc().includes('TURN 2 · 행동을 고르세요') && buttons().some(b => b.custom_id === 'raid:act:attack' && !b.disabled), '2.5초 뒤 다음 턴 선택 화면(TURN 2, 버튼 켜짐)');
  it = fakeInteraction('1', 'raid:act:skill'); await raidMod.handleRaidButton(it);
  assert(pText(it.replied).includes('턴 뒤에'), '스킬 쿨타임 거부');

  // 5) 타이머로 넘어가는 턴(아무도 안 고름 → 자동 공격)
  await runTimers();
  assert(desc().includes('TURN 2 종료') && lastEdit.files, '시간 초과 턴은 자동 공격으로 진행(결과 화면)');
  await runTimers();

  // 6) 끝까지 플레이(성공할 때까지 똑똑하게)
  let guard = 0;
  while (buttons().length && guard++ < 80) {
    if (desc().includes(' 종료\n')) { await runTimers(); continue; }
    const d = desc();
    const smash = d.includes('방어 추천');
    for (const uid of ['1', '2', '3']) {
      for (const act of smash ? ['guard'] : ['skill', 'potion', 'attack']) {
        if (act === 'potion' && !d.includes(`유저${uid}`)) continue;
        const t = fakeInteraction(uid, 'raid:act:' + act); await raidMod.handleRaidButton(t);
        if (!t.replied) break;
        if (pText(t.replied).includes('쓰러진') || pText(t.replied).includes('끝난')) break;
      }
      if (!buttons().length) break;
    }
  }
  const end = desc();
  console.log('--- 결과 글자 ---\n' + end.split('\n').slice(0, 4).join('\n'));
  assert(hasImage(), '결과 화면 그림');
  fs.writeFileSync(path.join(root, 'out_recruit.png'), images[0]);
  fs.writeFileSync(path.join(root, 'out_battle.png'), images[images.length - 2]);
  fs.writeFileSync(path.join(root, 'out_end.png'), images[images.length - 1]);
  assert(buttons().length === 0, '전투 종료 후 버튼 제거');
  assert(!lv.isRaidXpFrozen(), '종료 후 XP 정지 해제');
  // 테스트 전투는 가끔 지므로(무작위) 지면 복구 안내 대신 XP 손실 안내를 확인한다
  assert(end.includes('RAID CLEAR') ? sent.some(p => noteText(p).includes('XP 시스템이 복구되었습니다.')) : sent.some(p => noteText(p).includes('XP**를 잃어버렸습니다')), '종료 안내 메시지 전송(클리어면 복구 완료, 지면 XP 손실)');
  { const notice = sent.find(p => noteText(p).includes('XP 시스템이 복구되었습니다.') || noteText(p).includes('잃어버렸습니다'));
    assert(notice?.reply?.messageReference === message.id && notice.reply.failIfNotExists === false && notice.allowedMentions?.repliedUser === false, '종료 안내는 레이드 메시지에 답장(따로 보이게, 알림 없음)');
    assert(/⏱️ \*\*중단 시간 :\*\* \d\d:\d\d~\d\d:\d\d\n-# \(.+\)$/.test(notice ? noteText(notice) : ''), '종료 안내에 시각 범위와 작은 글씨 중단 시간 표시'); }
  if (end.includes('RAID CLEAR')) {
    assert(lv.getXp('gMain', '1') >= 300 && lv.getXp('gMain', '2') >= 300, '토벌 보상 XP 지급');
  }
  const status = raidMod.getRaidStatus('gMain');
  assert(!status.active, '상태: 진행 중 아님');

  // 7) 무참가 → 도주 + 모든 유저 -50~200 XP(무작위)
  lv.setXp('gMain', 'n1', lv.xpForLevelStart(5) + 300); // Lv.5 안에서 여유 300 — 벌칙(최대 200)이 레벨 시작점에 안 걸리고 그대로 다 들어간다
  const noshowBefore = lv.getXp('gMain', 'n1');
  await raidMod.forceSpawnRaid({ guildId: 'other', channel: { ...channel, send: async (p) => { current = p; return message; } }, client });
  await runTimers();
  assert(desc().includes('RAID FAILED') && desc().includes('도망쳤다') && !lv.isRaidXpFrozen(), '무참가 시 도주(RAID FAILED) + XP 해제');
  { const amt = Number(sent.map(p => noteText(p).match(/모든 유저의 [*]{2}([0-9]+) XP[*]{2}를 잃어버렸습니다[.]{3}/)?.[1]).filter(Boolean).pop());
    assert(amt >= 50 && amt <= 200 && lv.getXp('gMain', 'n1') === noshowBefore - amt, `무참가 도주도 모든 유저 -${amt} XP(50~200) + 채널 안내(숫자만 굵게)`); }
  assert(!desc().includes('XP를 잃어') && !desc().includes('XP 시스템 복구됨'), '종료 화면 작은 글씨엔 벌칙·복구 문구 없음');

  // 7.5) 바로 시작: 파티장·관리자만
  {
    const { ADMIN_IDS } = require(path.join(root, 'config.js'));
    await raidMod.forceSpawnRaid({ guildId: 'other', channel: { ...channel, send: async (p) => { current = p; return message; } }, client });
    let t = fakeInteraction('5', 'raid:start'); await raidMod.handleRaidButton(t);
    assert(pText(t.replied).includes('참가자가 없어요'), '참가자 없으면 바로 시작 거부');
    await raidMod.handleRaidButton(fakeInteraction('5', 'raid:role:tank'));
    await raidMod.handleRaidButton(fakeInteraction('6', 'raid:role:healer'));
    assert(desc().includes('첫 참가자가 방장이 되며'), '방장 안내 표시');
    t = fakeInteraction('6', 'raid:start'); await raidMod.handleRaidButton(t);
    assert(pText(t.replied).includes('방장 **유저5**'), '방장 아닌 참가자는 바로 시작 거부');
    const labelsOf = (p) => JSON.stringify((p?.components || []).map(c => c.toJSON?.() ?? c));
    const ephem = { id: 'ephemeral-1' };
    const mk = (id) => { const x = fakeInteraction(ADMIN_IDS[0], id); x.message = ephem; x.update = async (pl) => { x.updated = pl; }; x.deleteReply = async () => { x.deleted = true; }; return x; };
    const spawnOther = () => raidMod.forceSpawnRaid({ guildId: 'other', channel: { ...channel, send: async (p) => { current = p; return message; } }, client });
    t = fakeInteraction('5', 'raid:start'); await raidMod.handleRaidButton(t);
    assert(pText(t.replied).includes('2명이에요') && pText(t.replied).includes('2인 난이도') && labelsOf(t.replied).includes('2명으로 시작') && !desc().includes('TURN 1'), '2명일 때 방장이 바로 시작 → 본인에게만 인원·난이도 확인 메시지');
    t = mk('raid:solo:yes'); await raidMod.handleRaidButton(t);
    assert(t.deleted && desc().includes('TURN 1'), '2명 확인 메시지에서 시작 → 전투 시작');
    await raidMod.forceEndRaid();
    // 3명 + 파티 밖 관리자
    await spawnOther();
    for (const [u, role] of [['5', 'sword'], ['6', 'archer'], ['8', 'tank']]) await raidMod.handleRaidButton(fakeInteraction(u, `raid:role:${role}`));
    t = fakeInteraction(ADMIN_IDS[0], 'raid:start'); await raidMod.handleRaidButton(t);
    assert(pText(t.replied).includes('3명이에요') && pText(t.replied).includes('3인 난이도') && labelsOf(t.replied).includes('3명으로 시작') && !desc().includes('TURN 1'), '3명일 때 파티 밖 관리자가 바로 시작 → 확인 메시지(3명으로 시작)');
    await raidMod.forceEndRaid();
    // 확인 창을 띄운 사이 인원이 늘면 지금 인원으로 시작
    await spawnOther();
    await raidMod.handleRaidButton(fakeInteraction('5', 'raid:role:sword'));
    await raidMod.handleRaidButton(fakeInteraction('6', 'raid:role:archer'));
    t = fakeInteraction('5', 'raid:start'); await raidMod.handleRaidButton(t);
    await raidMod.handleRaidButton(fakeInteraction('8', 'raid:role:tank'));
    t = mk('raid:solo:yes'); await raidMod.handleRaidButton(t);
    assert(desc().includes('TURN 1') && raidMod.raidForTest('gMain').battle.members.length === 3, '확인 창 뒤 1명 더 참가 → 확인하면 지금 인원(3명)으로 시작');
    await raidMod.forceEndRaid();
    // 확인 창을 띄운 사이 4명이 모여 자동 시작 → 확인 버튼은 이미 시작됨
    await spawnOther();
    await raidMod.handleRaidButton(fakeInteraction('5', 'raid:role:sword'));
    await raidMod.handleRaidButton(fakeInteraction('6', 'raid:role:archer'));
    t = fakeInteraction('5', 'raid:start'); await raidMod.handleRaidButton(t);
    await raidMod.handleRaidButton(fakeInteraction('8', 'raid:role:tank'));
    await raidMod.handleRaidButton(fakeInteraction('9', 'raid:role:healer'));
    assert(desc().includes('TURN 1'), '4명이 모이면 확인 없이 자동 시작');
    t = mk('raid:solo:yes'); await raidMod.handleRaidButton(t);
    assert(pText(t.updated).includes('이미 시작됐거나 끝난'), '자동 시작 뒤 확인 창의 시작 버튼 → 이미 시작됨 안내');
    await raidMod.forceEndRaid();
    await spawnOther();
    await raidMod.handleRaidButton(fakeInteraction('7', 'raid:role:sword'));
    t = fakeInteraction(ADMIN_IDS[0], 'raid:start'); await raidMod.handleRaidButton(t);
    assert(pText(t.replied).includes('지금 파티에 1명이에요') && pText(t.replied).includes('1인 난이도') && labelsOf(t.replied).includes('1명으로 시작') && !desc().includes('TURN 1'), '1명일 때 파티 밖 관리자가 바로 시작 → 본인에게만 확인 메시지');
    let t2 = fakeInteraction('7', 'raid:start'); await raidMod.handleRaidButton(t2);
    assert(pText(t2.replied).includes('지금 파티에 1명이에요') && pText(t2.replied).includes('더 기다릴 수도') && pText(t2.replied).includes('1인 난이도') && labelsOf(t2.replied).includes('1명으로 시작') && !labelsOf(t2.replied).includes('혼자 시작') && labelsOf(t2.replied).includes('"style":3') && !desc().includes('TURN 1'), '혼자인 방장이 바로 시작 → 본인에게만 확인 메시지');
    t = mk('raid:solo:no'); await raidMod.handleRaidButton(t);
    assert(t.deleted && !t.updated && !desc().includes('TURN 1'), '확인 메시지에서 취소하면 확인 메시지 삭제 + 모집 계속');
    t = mk('raid:solo:yes'); await raidMod.handleRaidButton(t);
    assert(t.deleted && !t.updated && desc().includes('TURN 1'), '확인 메시지에서 혼자 시작하면 전투 시작 + 확인 메시지 삭제(관리자도 가능)');
    await raidMod.forceEndRaid();
  }

  // 7.8) 4명 동시 클릭: 중간에 화면 갱신 없이 연달아 눌러도 마지막에 최신 턴만, 턴 번호가 거꾸로 가지 않음
  {
    await origSpawn({ guildId: 'other', channel: { ...channel, send: async (p) => { current = p; return message; } }, client });
    for (const [u, r] of [['1', 'sword'], ['2', 'archer'], ['3', 'tank'], ['4', 'healer']]) await origHandle(fakeInteraction(u, 'raid:role:' + r));
    await flushRender();
    editTurns.length = 0;
    const edits0 = images.length;
    const clicks = ['1', '2', '3', '4'].map(u => fakeInteraction(u, 'raid:act:attack'));
    await Promise.all(clicks.map(c => origHandle(c)));   // 거의 동시에 4명
    ok4 = clicks.every(c => c.deferred);
    await flushRender();
    assert(ok4, '동시 클릭 4개 모두 즉시 ack');
    assert(desc().includes('TURN 1 종료'), '동시 클릭 후 최종 화면은 TURN 1 종료');
    assert(images.length - edits0 === 1, '턴 결과 그림은 한 번만 업로드');
    assert(editTurns.every((t, i) => i === 0 || t >= editTurns[i - 1]), '화면의 턴 번호가 거꾸로 가지 않음');
    await origEnd('gMain'); await flushRender();
  }

  // 8) 4명 차면 즉시 시작
  await raidMod.forceSpawnRaid({ guildId: 'other', channel: { ...channel, send: async (p) => { current = p; return message; } }, client });
  for (const [u, r] of [['1', 'sword'], ['2', 'archer'], ['3', 'tank'], ['4', 'healer']]) await raidMod.handleRaidButton(fakeInteraction(u, 'raid:role:' + r));
  assert(desc().includes('TURN 1'), '4명 모이면 바로 전투 시작');
  const ended = await raidMod.forceEndRaid();
  assert(ended && desc().includes('관리자가') && !lv.isRaidXpFrozen(), '관리자 강제 종료');

  // 9) 채팅에 묻히면 맨 아래로 다시 올리기
  {
    let mid = 100; const deleted = [];
    const ch2 = { id: 'ch2', guildId: 'gMain', name: '놀이터', lastMessageId: null };
    ch2.send = async (p) => {
      current = p;
      const m = { id: 'm' + (++mid), channel: ch2, edit: async (pp) => { current = pp; return m; }, delete: async () => { deleted.push(m.id); } };
      m.payload = p; ch2.lastMessageId = m.id; return m;
    };
    await raidMod.forceSpawnRaid({ guildId: 'other', channel: ch2, client });
    const first = ch2.lastMessageId;
    const chat = (author = 'u9') => raidMod.noteChannelMessage({ guildId: 'gMain', channelId: 'ch2', author: { id: author }, client: { user: { id: 'bot' } } });
    chat('bot'); // 봇 자신의 메시지는 무시
    assert(!timers.some(t => !t.cancelled && t.ms === 3000), '봇 메시지는 다시 올리기 대상 아님');
    ch2.lastMessageId = 'chat1'; chat(); chat(); chat();
    assert(timers.filter(t => !t.cancelled && t.ms === 3000).length === 1, '채팅 여러 개는 한 번으로 모음');
    for (const t of timers.filter(t => !t.cancelled && t.ms === 3000)) { timers.splice(timers.indexOf(t), 1); await t.fn(); }
    await flushRender();
    assert(ch2.lastMessageId !== first && ch2.lastMessageId !== 'chat1' && deleted.includes(first), '채팅에 묻히면 새 메시지로 맨 아래에 다시 올리고 예전 메시지 삭제');
    assert(current.files?.length === 1 && hasImage(), '다시 올린 메시지에 그림 첨부');
    const old = fakeInteraction('1', 'raid:role:sword'); old.message = { id: first };
    await raidMod.handleRaidButton(old);
    assert(pText(old.replied).includes('맨 아래로 옮겨졌어요'), '예전 메시지 버튼은 옮겨졌다고 안내');
    const now = fakeInteraction('1', 'raid:role:sword'); now.message = { id: ch2.lastMessageId };
    await raidMod.handleRaidButton(now);
    assert(now.deferred && ch2.lastMessageId === now.message.id, '안 묻혔으면 제자리 수정(새 메시지 안 보냄)');
    ch2.lastMessageId = 'chat2';
    const beforeId = now.message.id;
    await raidMod.handleRaidButton(Object.assign(fakeInteraction('2', 'raid:role:archer'), { message: { id: beforeId } }));
    assert(ch2.lastMessageId !== 'chat2' && deleted.includes(beforeId), '묻힌 상태에서 화면이 바뀌어도 맨 아래로 다시 올림');
    await raidMod.forceEndRaid();
  }

  // 9.5) 움직이는 턴 결과: 그림 일꾼이 돌 때는 한 턴을 움직이는 그림 한 장으로 보여 준다(그림 내용은 tests/레이드연출테스트.js)
  {
    const painter = require(path.join(root, 'handlers/공통/그림일꾼.js')), { paint, running } = painter;
    const GIF = Buffer.from('GIF89a 시험용'), asked = [];
    let answer = null; // 연출을 다 그리면 부른다(오류를 넘기면 못 그린 것)
    painter.running = () => true;
    let early = null; // 마지막 사람이 고르기 전에 미리 그리는 것: 정하지 않으면 못 그린 것으로(고른 뒤에 그린다)
    painter.paint = (kind, r, ...rest) => (kind !== 'raidTurn' ? paint(kind, r, ...rest)
      : r.battle !== raidMod.raidForTest('gMain').battle ? (early ? early(r) : Promise.reject(new Error('미리 그리지 않음')))
      : new Promise((done, fail) => { asked.push({ ...r.prev, now: r.battle.hp }); answer = v => (v instanceof Error ? fail(v) : done(v)); }));
    const shown = []; // 메시지를 올리거나 고칠 때마다 { how, file, url, text }
    let mid = 0;
    const chM = { id: 'chM', guildId: 'gMain', name: '놀이터', lastMessageId: null };
    const note = (how, p) => { current = p; shown.push({ how, file: p.files?.[0]?.name ?? null, url: parts().find(c => c.type === 12)?.items[0].media.url, text: desc(), off: buttons().filter(b => b.custom_id?.startsWith('raid:act:')).every(b => b.disabled) }); };
    chM.send = async (p) => {
      const m = { id: `mv${++mid}`, channel: chM, edit: async (pp) => { note('고침', pp); return m; }, delete: async () => {} };
      if (p.components && !p.reply && !pText(p).includes('레이드 전투 시작!')) note('올림', p);
      chM.lastMessageId = m.id; return m;
    };
    const press = (u, id) => raidMod.handleRaidButton(Object.assign(fakeInteraction(u, id), { message: { id: raidMod.raidForTest('gMain')?.message.id } }));
    const chat = async () => { chM.lastMessageId = '채팅'; raidMod.noteChannelMessage({ guildId: 'gMain', channelId: 'chM', author: { id: 'u9' }, client }); for (const t of timers.filter(t => !t.cancelled && t.ms === 3000)) { timers.splice(timers.indexOf(t), 1); await t.fn(); } await flushRender(); };
    const start = async () => { await raidMod.forceSpawnRaid({ guildId: 'other', channel: chM, client }); for (const [u, role] of [['1', 'sword'], ['2', 'archer'], ['3', 'tank'], ['4', 'healer']]) await press(u, `raid:role:${role}`); };
    const everyone = async (act) => { await Promise.all(['1', '2', '3', '4'].map(u => origHandle(Object.assign(fakeInteraction(u, `raid:act:${act}`), { message: { id: raidMod.raidForTest('gMain').message.id } })))); await flushRender(); }; // 거의 동시에(앞사람의 선택을 그리기 전에 마지막 사람이 고른다)
    const last = () => shown.at(-1), finish = async (v) => { answer(v); await flushRender(); };

    await start();
    const full = raidMod.raidForTest('gMain').battle.hp;
    await everyone('attack');
    assert(last().how === '고침' && !last().file && last().url === 'attachment://raid.png' && last().text.includes('TURN 1 진행 중') && last().off, '연출: 그리는 동안 지금 그림은 두고 글자만 고쳐 버튼을 끔');
    assert(asked.length === 1 && asked[0].turn === 1 && asked[0].hp === full && asked[0].now < full && asked[0].monster?.id === 'slime', '연출: 턴을 계산하기 전의 전투를 함께 넘김');
    let n = shown.length;
    await chat();
    assert(shown.length === n, '연출: 그리는 동안에는 채팅에 묻혀도 다시 올리지 않음(결과가 먼저 보이지 않게)');
    await finish(GIF);
    assert(last().how === '올림' && last().file === 'raid.gif' && last().url === 'attachment://raid.gif' && last().text.includes('TURN 1 종료') && last().off, '연출: 다 그리면 움직이는 그림으로(묻혀 있었으면 맨 아래에 새로)');
    n = shown.length;
    await chat();
    assert(shown.length === n, '연출: 움직이는 동안에는 다시 올리지 않음(처음부터 다시 움직이지 않게)');
    assert(raidMod.raidForTest('gMain').timer.ms >= 4500 && raidMod.raidForTest('gMain').timer.ms < 9000, `연출: 다 움직이고 읽을 시간까지 기다림(${Math.round(raidMod.raidForTest('gMain').timer.ms)}ms)`);
    await runTimers();
    assert(last().how === '올림' && last().file === 'raid.png' && last().text.includes('TURN 2 · 행동을 고르세요') && !last().off, '연출: 끝나면 다음 턴 선택 화면(묻혔으니 맨 아래로)');

    { const e = console.error; console.error = () => {}; await everyone('guard'); await finish(new Error('못 그림')); console.error = e; }
    assert(last().file === 'raid.png' && last().text.includes('TURN 2 종료') && last().off, '연출: 못 그리면 멈춘 결과 그림으로');
    await runTimers();
    assert(last().text.includes('TURN 3 · 행동을 고르세요'), '연출: 멈춘 그림으로 보여 줘도 다음 턴으로');

    raidMod.raidForTest('gMain').battle.hp = 1;
    await everyone('attack');
    await finish(GIF);
    assert(last().file === 'raid.gif' && last().text.includes('전투 결과가 나와요') && raidMod.getRaidStatus('gMain').active, '연출: 쓰러뜨린 턴도 끝까지 보여 준 뒤에 마무리');
    assert(JSON.parse(fs.readFileSync(path.join(root, 'DB/raid.json'), 'utf8')).active.gMain.battle.hp === 0, '연출: 보여 주는 동안 꺼져도 이어서 마무리할 수 있게 저장');
    await runTimers();
    assert(last().file === 'raid.png' && last().text.includes('RAID CLEAR') && !raidMod.getRaidStatus('gMain').active, '연출: 다 보여 주면 토벌 결과');

    await start();
    await everyone('attack');
    await raidMod.forceEndRaid('gMain');
    n = shown.length;
    assert(last().file === 'raid.png' && last().text.includes('관리자가'), '연출: 그리는 중에 레이드가 끝나면 바로 결과 화면');
    await finish(GIF); await runTimers();
    assert(shown.length === n && !raidMod.getRaidStatus('gMain').active, '연출: 뒤늦게 다 그려도 끝난 화면을 덮지 않음');

    // 미리 그리기: 한 명만 남으면 그 사람이 할 수 있는 행동마다 그려 보관 채널에 올려 두고, 고르는 즉시 그 주소로 보여 준다
    const stash = require(path.join(root, 'config.js')).GIF_STASH_CHANNEL_ID, kept = [], seen = [], fetchChannel = client.channels.fetch;
    client.channels.fetch = async (id) => (id !== stash ? fetchChannel(id) : { send: async () => { const k = kept.push(false) - 1; return { attachments: { first: () => ({ url: `https://cdn/${k}/raid.gif` }) }, delete: async () => { kept[k] = true; } }; } });
    early = async (r) => { seen.push({ turn: r.prev.turn, hp: r.battle.hp, choice: r.prev.members.find(m => m.userId === '4').choice, members: r.battle.members.map(m => m.hp) }); return GIF; };
    await start();
    for (const u of ['1', '2', '3']) await press(u, 'raid:act:attack');
    assert(seen.map(s => s.choice).join() === 'attack,skill,guard' && kept.length === 3, `미리 그리기: 남은 한 사람의 행동마다 그려 올려 둠(${seen.map(s => s.choice)})`);
    asked.length = 0; n = shown.length;
    await press('4', 'raid:act:skill');
    const live = raidMod.raidForTest('gMain').battle, guess = seen.find(s => s.choice === 'skill');
    assert(!asked.length && shown.length === n + 1 && last().url === 'https://cdn/1/raid.gif' && !last().file && last().text.includes('TURN 1 종료'), `미리 그리기: 고르면 '진행 중'을 거치지 않고 바로 올려 둔 그림으로(${last().url})`);
    assert(live.hp === guess.hp && live.members.map(m => m.hp).join() === guess.members.join(), '미리 그리기: 보여 준 그림과 실제 결과가 같다');
    assert(kept.join() === 'true,false,true', '미리 그리기: 쓰지 않은 것만 바로 지움');
    await runTimers();
    assert(kept.every(Boolean) && last().text.includes('TURN 2 · 행동을 고르세요'), '미리 그리기: 쓴 것도 다음 턴으로 넘어간 뒤에 지움');
    await raidMod.forceEndRaid('gMain');
    client.channels.fetch = fetchChannel;
    Object.assign(painter, { paint, running });
  }

  // 10) 서버별 분리: 본서버·테스트 서버 레이드가 동시에, 서로 막지 않음
  {
    const TEST = '1282694117255548960';
    const mk = (g, id) => ({ id, guildId: g, name: id, send: async (p) => ({ id: id + 'm', channel: null, edit: async () => ({}) }) });
    assert(!(await origSpawn({ guildId: 'other', channel: mk('gMain', 'cMain'), client })), '본서버 레이드 출현');
    assert(!(await origSpawn({ guildId: 'other', channel: mk(TEST, 'cTest'), client })), '본서버 레이드 중에도 테스트 서버 레이드 출현');
    assert(raidMod.isPlaygroundPaused('gMain') && raidMod.isPlaygroundPaused(TEST) && !raidMod.isPlaygroundPaused('gOther'), '각 서버 놀이터만 멈춤');
    await origEnd(TEST); await flushRender();
    assert(raidMod.isPlaygroundPaused('gMain') && !raidMod.isPlaygroundPaused(TEST) && lv.isRaidXpFrozen(), '테스트 서버 레이드 끝나도 본서버 레이드·XP 정지는 그대로');
    assert(raidMod.getRaidStatus(TEST).active === false && raidMod.getRaidStatus('gMain').active, '상태도 서버별');
    await origEnd('gMain'); await flushRender();
    assert(!lv.isRaidXpFrozen() && !raidMod.isPlaygroundPaused('gMain'), '본서버 레이드 끝나면 XP 정지 해제');
  }

  // 14) 변수 상황: 메시지 수정 실패 종류별 처리 · 레이드 두 개의 XP 정지 · 레이드 중 자동 출현 시각
  {
    // 수정할 때 던질 오류를 바꿀 수 있는 가짜 채널
    const mkFlaky = (g, id) => {
      const ch = { id, guildId: g, name: id, lastMessageId: null, sent: 0, failWith: null };
      ch.send = async (p) => {
        ch.sent++;
        const m = { id: `${id}-m${ch.sent}`, channel: ch, delete: async () => {} };
        m.edit = async () => { if (ch.failWith) throw ch.failWith; return m; };
        ch.lastMessageId = m.id;
        return m;
      };
      return ch;
    };
    const err = (code) => Object.assign(new Error('discord ' + code), { code });
    const start = async (ch) => {
      await origSpawn({ guildId: 'other', channel: ch, client });
      await flushRender();
      const it = Object.assign(fakeInteraction('a1', 'raid:role:sword'), { guildId: ch.guildId, message: { id: ch.lastMessageId } });
      await raidMod.handleRaidButton(it);
      const st = Object.assign(fakeInteraction('a1', 'raid:start'), { guildId: ch.guildId, message: { id: ch.lastMessageId } });
      await raidMod.handleRaidButton(st);
      const yes = Object.assign(fakeInteraction('a1', 'raid:solo:yes'), { guildId: ch.guildId, deleteReply: async () => {} });
      await raidMod.handleRaidButton(yes);
      await flushRender();
    };
    const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { await fn(); } finally { console.error = e; } };

    // 일시적인 오류(네트워크·디스코드 5xx 등)로 수정이 한 번 실패해도 전투를 끝내지 않는다
    const c1 = mkFlaky('gMain', 'flaky1');
    await start(c1);
    assert(raidMod.getRaidStatus('gMain').phase === 'battle', '[변수] 전투 시작');
    c1.failWith = new Error('ECONNRESET');
    await quiet(async () => { await raidMod.handleRaidButton(Object.assign(fakeInteraction('a1', 'raid:act:guard'), { guildId: 'gMain', message: { id: c1.lastMessageId } })); await flushRender(); });
    assert(raidMod.getRaidStatus('gMain').phase === 'battle', '[변수] 일시적인 수정 실패로는 전투가 끝나지 않음');
    // 누가 레이드 메시지를 지우면(Unknown Message) 새 메시지로 다시 올려 이어 간다
    c1.failWith = err(10008);
    const sentBefore = c1.sent;
    await quiet(async () => { await runTimers(); });
    c1.failWith = null;
    assert(raidMod.getRaidStatus('gMain').active && c1.sent > sentBefore, '[변수] 레이드 메시지가 지워지면 새로 올려서 계속');
    await origEnd('gMain'); await flushRender();

    // 채널이 사라지거나 권한이 없으면(모집 중이라도) 바로 끝내 XP 정지가 1시간씩 남지 않게
    const c2 = mkFlaky('gMain', 'flaky2');
    await origSpawn({ guildId: 'other', channel: c2, client }); await flushRender();
    c2.failWith = err(10003);
    await quiet(async () => {
      const it = Object.assign(fakeInteraction('a1', 'raid:role:sword'), { guildId: 'gMain', message: { id: c2.lastMessageId } });
      await raidMod.handleRaidButton(it); await flushRender();
    });
    assert(!raidMod.getRaidStatus('gMain').active && !lv.isRaidXpFrozen(), '[변수] 채널이 없어지면 모집 중이어도 레이드 종료 + XP 정지 해제');

    // XP를 멈추는 레이드가 두 서버에서 동시에 돌 때, 하나가 끝나도 다른 하나가 남아 있으면 XP 정지 유지
    const cA = mkFlaky('gMain', 'xpA'), cB = mkFlaky('gOther', 'xpB');
    await origSpawn({ guildId: 'other', channel: cA, client });
    await origSpawn({ guildId: 'other', channel: cB, client });
    await origEnd('gOther'); await flushRender();
    assert(lv.isRaidXpFrozen(), '[변수] XP 멈춘 레이드가 하나라도 남아 있으면 XP 정지 유지');
    await origEnd('gMain'); await flushRender();
    assert(!lv.isRaidXpFrozen(), '[변수] 전부 끝나면 XP 정지 해제');

    // 자동 출현 시각이 레이드(수동 소환) 진행 중에 지나가면 건너뛰고 다음 일정으로 — 끝나자마자 또 뜨지 않게
    intervals.length = 0;
    raidMod.startRaidScheduler(client);
    const tick = intervals.find(x => x.ms === 60_000)?.fn;
    raidMod.setAutoSpawn(true);
    const { GUILD_ID } = require(path.join(root, 'config.js'));
    const due = raidMod.getRaidStatus(GUILD_ID).nextSpawnAt;
    const cS = mkFlaky(GUILD_ID, 'sched'); // 자동 출현은 본서버(GUILD_ID) 기준
    await origSpawn({ guildId: 'other', channel: cS, client });
    const realNow = Date.now;
    Date.now = () => due + 60_000;
    try { tick(); } finally { Date.now = realNow; }
    const next = raidMod.getRaidStatus(GUILD_ID).nextSpawnAt;
    assert(tick && raidMod.getRaidStatus(GUILD_ID).active && next > due + 60_000, '[변수] 레이드 중 지나간 자동 출현 시각은 다음 일정으로 미룸');
    await origEnd(GUILD_ID); await flushRender();
    raidMod.setAutoSpawn(false);
  }

  // 16) 전투 시작 멘션: 시작을 누른 사람은 빼고 파티원을 한 번 부르고, 레이드 메시지는 그 아래로 다시 올라감
  {
    const mkCh = (id) => {
      const ch = { id, guildId: 'gMain', name: id, lastMessageId: null, log: [] };
      let n = 0;
      ch.send = async (p) => {
        const m = { id: `${id}-${++n}`, channel: ch, edit: async () => m, delete: async () => { ch.log.push(`삭제 ${m.id}`); } };
        const isMention = pText(p).includes('레이드 전투 시작!'); // 시작 멘션도 이제 카드라서 글자로 구분한다
        ch.log.push(isMention ? `멘션 ${m.id}` : `레이드 ${m.id}`);
        if (isMention) ch.mention = p;
        ch.lastMessageId = m.id;
        return m;
      };
      return ch;
    };
    const click = (ch, uid, id) => raidMod.handleRaidButton(Object.assign(fakeInteraction(uid, id), { message: { id: ch.lastMessageId }, deleteReply: async () => {} }));

    // 방장이 바로 시작 → 방장은 빼고 나머지만
    let ch = mkCh('men1');
    await origSpawn({ guildId: 'other', channel: ch, client }); await flushRender();
    await click(ch, 'p1', 'raid:role:sword'); await flushRender();
    await click(ch, 'p2', 'raid:role:archer'); await flushRender();
    await click(ch, 'p3', 'raid:role:tank'); await flushRender();
    await click(ch, 'p1', 'raid:start'); await flushRender();
    await click(ch, 'p1', 'raid:solo:yes'); await flushRender(); // 3명이라 확인 창 → 시작
    const m1 = ch.mention;
    assert(m1 && pText(m1).includes('<@p2>') && pText(m1).includes('<@p3>') && !pText(m1).includes('<@p1>') && m1.allowedMentions.users.join() === 'p2,p3', '시작 멘션: 바로 시작을 누른 방장은 빼고 파티원만 부름');
    const iMention = ch.log.findIndex(x => x.startsWith('멘션'));
    assert(iMention > 0 && ch.log.slice(iMention + 1).some(x => x.startsWith('레이드')) && ch.lastMessageId.startsWith('men1') && ch.log.at(-1) !== `멘션 ${ch.lastMessageId}`, '시작 멘션: 멘션 다음에 레이드 메시지가 그 아래로 다시 올라감');
    assert(raidMod.getRaidStatus('gMain').phase === 'battle', '시작 멘션 뒤에도 전투 진행');
    const mentionId = ch.log[iMention].split(' ')[1];
    assert(!ch.log.includes(`삭제 ${mentionId}`), '시작 멘션: 1턴 동안은 남아 있음');
    await runTimers(); // 1턴 타이머 → 턴 진행
    assert(ch.log.includes(`삭제 ${mentionId}`), '시작 멘션: 1턴이 끝나면 자동으로 삭제');
    await origEnd('gMain'); await flushRender();

    // 모집 시간이 끝나 저절로 시작 → 전원
    ch = mkCh('men2');
    await origSpawn({ guildId: 'other', channel: ch, client }); await flushRender();
    await click(ch, 'q1', 'raid:role:sword'); await flushRender();
    await click(ch, 'q2', 'raid:role:healer'); await flushRender();
    await runTimers();
    assert(ch.mention && pText(ch.mention).includes('<@q1>') && pText(ch.mention).includes('<@q2>'), '시작 멘션: 모집 마감으로 시작하면 파티원 전원');
    await origEnd('gMain'); await flushRender();

    // 혼자 시작 → 부를 사람이 없으니 멘션 없음
    ch = mkCh('men3');
    await origSpawn({ guildId: 'other', channel: ch, client }); await flushRender();
    await click(ch, 's1', 'raid:role:sword'); await flushRender();
    await click(ch, 's1', 'raid:solo:yes'); await flushRender();
    assert(raidMod.getRaidStatus('gMain').phase === 'battle' && !ch.mention, '시작 멘션: 혼자 시작하면 멘션 없음');
    await origEnd('gMain'); await flushRender();
  }

  // 15) 플레이 방법(❔): 본인에게만 보이는 V2 컨테이너, 몬스터 전용 기술(점액·단단해지기·재생)은 넣지 않음
  {
    const it = { customId: 'raid:help', guildId: 'gNone', user: { id: '1' }, reply: async (p) => { it.p = p; } };
    await raidMod.handleRaidButton(it);
    const text = it.p.components.map(c => c.toJSON()).flatMap(c => (c.type === 17 ? c.components : [c])).filter(c => c.type === 10).map(c => c.content).join('\n');
    const { MessageFlags } = require('discord.js');
    assert((it.p.flags & MessageFlags.Ephemeral) && (it.p.flags & MessageFlags.IsComponentsV2), '도움말: 본인에게만 · V2 컨테이너');
    assert(text.includes('레이드 플레이 방법') && text.includes('행동 불가') && !/점액|단단해|재생/.test(text), '도움말: 공통 규칙만(점액·단단해지기·재생 없음)');

    // 모집 중에 연 가이드는 전투가 시작되면, 전투 중에 연 가이드는 레이드가 끝나면 자동으로 닫힌다
    const ch = { id: 'helpch', guildId: 'gMain', name: 'h', lastMessageId: null };
    ch.send = async () => { const m = { id: 'helpm', channel: ch, edit: async () => m, delete: async () => {} }; ch.lastMessageId = m.id; return m; };
    await origSpawn({ guildId: 'other', channel: ch, client }); await flushRender();
    const openHelp = async () => {
      const h = { customId: 'raid:help', guildId: 'gMain', user: { id: '1' }, closed: false, reply: async () => {}, deleteReply: async () => { h.closed = true; } };
      await raidMod.handleRaidButton(h);
      return h;
    };
    const h1 = await openHelp(), h2 = await openHelp();
    await raidMod.handleRaidButton(Object.assign(fakeInteraction('1', 'raid:role:sword'), { message: { id: 'helpm' } }));
    await raidMod.handleRaidButton(Object.assign(fakeInteraction('2', 'raid:role:archer'), { message: { id: 'helpm' } }));
    assert(!h1.closed && !h2.closed, '가이드: 모집 중에는 그대로');
    await raidMod.handleRaidButton(Object.assign(fakeInteraction('1', 'raid:start'), { message: { id: 'helpm' } }));
    await raidMod.handleRaidButton(Object.assign(fakeInteraction('1', 'raid:solo:yes'), { deleteReply: async () => {} })); // 2명이라 확인 창 → 시작
    await flushRender();
    assert(raidMod.getRaidStatus('gMain').phase === 'battle' && h1.closed && h2.closed, '가이드: 전투가 시작되면 자동으로 닫힘');
    const h3 = await openHelp();
    await origEnd('gMain'); await flushRender();
    assert(h3.closed, '가이드: 전투 중에 연 것은 레이드가 끝나면 닫힘');
  }

  // 11) 자동 출현 스위치: 기본 중지
  {
    assert(raidMod.getRaidStatus('gMain').autoSpawn === false, '자동 출현 기본값은 중지');
    let st = raidMod.setAutoSpawn(true);
    assert(st.autoSpawn && st.nextSpawnAt > Date.now() && st.nextSpawnAt < Date.now() + 4 * 86400_000, '가동하면 1~2일 뒤 첫 출현 일정');
    const want = Date.now() + 5 * 3600_000;
    assert(raidMod.setNextSpawnAt(want) === null && raidMod.getRaidStatus('gMain').nextSpawnAt === want, '출현 시각 수동 변경');
    assert(raidMod.setNextSpawnAt(Date.now() - 1000) && raidMod.getRaidStatus('gMain').nextSpawnAt === want, '지난 시각은 거절(일정 그대로)');
    assert(raidMod.setNextSpawnAt(Date.now() + 40 * 86400_000) && raidMod.getRaidStatus('gMain').nextSpawnAt === want, '30일 넘는 시각은 거절');
    assert(raidMod.getRaidStatus('gMain').nextMonster?.id === 'slime', '가동하면 다음 출현 몬스터도 미리 정해짐(대기 화면에 표시)');
    assert(raidMod.setNextMonster('slime') === null && raidMod.setNextMonster('random') === null && raidMod.getRaidStatus('gMain').nextMonster, '다음 출현 몬스터 변경(고르기·무작위)');
    assert(raidMod.setNextMonster('nope') && raidMod.getRaidStatus('gMain').nextMonster?.id === 'slime', '없는 몬스터로는 못 바꿈(그대로)');
    st = raidMod.setAutoSpawn(false);
    assert(!st.autoSpawn && st.nextSpawnAt === null && st.nextMonster === null, '중지하면 일정·다음 몬스터 삭제');
    assert(raidMod.setNextMonster('slime') && raidMod.getRaidStatus('gMain').nextMonster === null, '중지 중엔 다음 몬스터를 못 정함');
    assert(raidMod.setNextSpawnAt(want) && raidMod.getRaidStatus('gMain').nextSpawnAt === null, '중지 중엔 출현 시각을 못 정함');
    const T = require(path.join(root, 'handlers/공통/시간.js'));
    const now = Date.UTC(2026, 10, 4, 15, 39); // KST 2026-11-05 00:39
    assert(T.kstDateTimeString(T.parseKstDateTime('2026-11-07 12:58', now)) === '2026-11-07 12:58', '시각 입력: 전체 날짜');
    assert(T.kstDateTimeString(T.parseKstDateTime('11/7 20시 30분', now)) === '2026-11-07 20:30', '시각 입력: 월/일 + 시분');
    assert(T.kstDateTimeString(T.parseKstDateTime('00:10', now)) === '2026-11-06 00:10', '시각 입력: 시각만(지났으면 내일)');
    assert(T.parseKstDateTime('2026-02-30 10:00', now) === null && T.parseKstDateTime('25:00', now) === null, '시각 입력: 없는 날짜·시각 거절');
  }

  // 12) 몬스터 기술 효과: 점액·보호막·기절·재생 (전투 엔진만, 몬스터 행동을 직접 지정)
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const party = [{ userId: 'x', name: 'X', role: 'sword' }, { userId: 'y', name: 'Y', role: 'healer' }];
    const fixed = () => 0.5;
    const turnWith = (b, intent, choices = {}) => {
      b.intent = intent;
      for (const [u, a] of Object.entries(choices)) E.choose(b, u, a);
      return E.resolveTurn(b, fixed);
    };
    let b = E.createBattle(E.MONSTERS[0], party, fixed);
    turnWith(b, 'sweep');
    assert(b.members.every(m => E.slowTurnsLeft(b, m) === 2), '점액 흩뿌리기 → 전원 점액 2턴');
    const hp0 = b.hp; turnWith(b, 'attack', { x: 'attack' });
    const slowHit = b.lastTurn.acts.x.value;
    assert(slowHit <= Math.round(110 * E.MONSTERS[0].moves.sweep.effectRate) && hp0 > b.hp, '점액 중 공격 피해 25% 감소');
    turnWith(b, 'attack', { y: 'skill' });
    assert(b.members.every(m => E.slowTurnsLeft(b, m) === 0), '치유사 스킬로 점액 제거');

    b = E.createBattle(E.MONSTERS[0], party, fixed);
    turnWith(b, 'charge');
    assert(E.isShielded(b), '단단해지기 → 다음 턴 보호막');
    turnWith(b, 'smash', { x: 'attack', y: 'guard' });
    assert(b.lastTurn.shielded && b.lastTurn.acts.x.value <= 55, '보호막 턴엔 받는 피해 절반');
    assert(!E.isShielded(b), '보호막은 한 턴만');
    const sx = E.getMember(b, 'x'), sy = E.getMember(b, 'y');
    assert(E.isStunned(b, sx) && !E.isStunned(b, sy), '필살 짓누르기: 방어 안 한 사람만 기절');
    assert(E.checkChoice(b, 'x', 'attack')?.includes('기절') && !E.allChosen(b), '기절하면 행동 선택 불가, 나머지는 골라야 진행');
    E.choose(b, 'y', 'attack');
    assert(E.allChosen(b), '기절한 사람은 빼고 전원 고르면 진행');
    E.resolveTurn(b, fixed);
    assert(b.lastTurn.acts.x.label === '기절' && !E.isStunned(b, sx), '기절 턴엔 행동 없이 넘어가고 다음 턴 풀림');

    b = E.createBattle(E.MONSTERS[0], party, fixed);
    b.hp = Math.round(b.maxHp * 0.5);
    turnWith(b, 'heal');
    assert(b.lastTurn.monsterHeal === Math.round(b.maxHp * E.MONSTERS[0].moves.heal.healRate), '재생으로 몬스터 HP 6% 회복');

    // 기여도(MVP): 수호자가 도발로 대신 맞은 피해를 기록하고, 회복·막아 준 피해도 점수에 들어간다
    const four = E.ROLE_ORDER.map((role, i) => ({ userId: 'c' + i, name: 'C' + i, role }));
    b = E.createBattle(E.MONSTERS[0], four, fixed);
    turnWith(b, 'attack', { c0: 'attack', c1: 'attack', c2: 'skill', c3: 'attack' });
    const tankM = E.getMember(b, 'c2');
    assert(tankM.protected > 0 && b.lastTurn.hits.c2 > 0 && Object.keys(b.lastTurn.hits).length === 1, '기여도: 도발한 수호자가 대신 맞은 피해를 막아 준 피해로 기록');
    assert(tankM.blocked > 0 && E.getMember(b, 'c0').blocked === 0, '방어 칸: 도발로 줄인 피해 기록(맞지 않은 사람은 0)');
    assert(tankM.blocked === tankM.protected && tankM.blocked > b.lastTurn.hits.c2, '방어 칸: 수호자는 도발로 대신 맞아 준 원래 피해 전부(실제로 받은 피해보다 큼)');
    turnWith(b, 'sweep', { c0: 'guard', c1: 'attack', c2: 'attack', c3: 'attack' });
    assert(E.getMember(b, 'c0').blocked > 0 && E.getMember(b, 'c1').blocked === 0, '방어 칸: 방어한 사람만 줄인 피해가 쌓임');
    const [sw, , tk, hl] = b.members;
    const dr = (b.monster.damageRate ?? 1) * (b.monster.partyDamageRate?.[4] ?? 1); // 몬스터가 셀수록 회복·막은 양도 그만큼 많아진다(기여도는 그만큼 나눔)
    Object.assign(sw, { damage: 3000, support: 0, revives: 0, protected: 0 });
    Object.assign(hl, { damage: 700, support: Math.round(520 * dr), revives: 0, protected: 0 });
    Object.assign(tk, { damage: 900, support: 0, revives: 0, protected: Math.round(120 * dr) });
    assert(E.contribution(b, hl) > E.contribution(b, sw) && E.contribution(b, tk) > E.contribution(b, sw), '기여도: 회복 많이 한 치유사·많이 막은 수호자가 피해 1위 검사보다 높을 수 있음');
    hl.support = Math.round(200 * dr);
    assert(E.contribution(b, sw) > E.contribution(b, hl), '기여도: 회복이 적으면 딜러가 높음');

    // 다른 몬스터: 상태이상 이름·세기·분노 조건을 데이터만으로 바꿀 수 있다
    const fire = JSON.parse(JSON.stringify(E.MONSTERS[0]));
    Object.assign(fire.moves.sweep, { effectRate: 0.5, effectTurns: 3, status: { name: '화상', emoji: '🔥' } });
    Object.assign(fire.moves.smash, { status: { name: '빙결', emoji: '❄️' } });
    fire.moves.charge.effectRate = 0.2;
    fire.rage = { hpRatio: 0.9, damageRate: 2 };
    b = E.createBattle(fire, party, fixed);
    turnWith(b, 'sweep');
    assert(b.members.every(m => E.slowTurnsLeft(b, m) === 3) && b.log.join().includes('🔥화상'), '다른 몬스터: 🔥화상 3턴(이름·지속 턴은 데이터대로)');
    b.hp = Math.floor(b.maxHp * 0.9) + 10; // 이번 턴 공격(약 50)으로 90% 아래로 떨어지게
    turnWith(b, 'charge', { x: 'attack' });
    assert(b.lastTurn.acts.x.value <= Math.round(110 * 0.5), '다른 몬스터: 화상 중 주는 피해 -50%');
    assert(b.rage, '다른 몬스터: HP 90% 이하에서 분노(분노 조건도 데이터대로)');
    turnWith(b, 'smash', { x: 'attack', y: 'guard' });
    assert(b.lastTurn.shielded && E.isStunned(b, E.getMember(b, 'x')) && E.checkChoice(b, 'x', 'attack')?.includes('빙결'), '다른 몬스터: 보호막 배율·❄️빙결 이름도 데이터대로');
  }

  // 13) 몬스터 파일(Monster 폴더): 슬라임.json을 읽고, 깨진 파일은 그 파일만 건너뛴다
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    assert(E.MONSTERS.length === 1 && E.MONSTERS[0].id === 'slime' && !('_메모' in E.MONSTERS[0]), 'Monster/슬라임/데이터.json 불러옴(_메모는 제외)');
    const dir = fs.mkdtempSync(path.join(root, 'monster-'));
    const slime = fs.readFileSync(path.join(root, 'Monster', '슬라임', '데이터.json'), 'utf8');
    fs.writeFileSync(path.join(dir, '가.json'), slime);
    fs.writeFileSync(path.join(dir, '나.json'), '{ 깨진 파일');
    const bad = JSON.parse(slime); bad.id = 'bad'; bad.sprite.rows[0] = 'zz' + bad.sprite.rows[0]; delete bad.moves.smash;
    fs.writeFileSync(path.join(dir, '다.json'), JSON.stringify(bad));
    fs.writeFileSync(path.join(dir, '라.json'), slime); // id 중복
    const noDmg = JSON.parse(slime); noDmg.id = 'nodmg'; delete noDmg.moves.attack.damage; noDmg.intentWeights.rage = { attack: 0 };
    fs.writeFileSync(path.join(dir, '마.json'), JSON.stringify(noDmg)); // 피해 없음 + 가중치 합 0
    const origError = console.error; const errors = []; console.error = (...a) => errors.push(a.join(' '));
    const list = E.loadMonsters(dir);
    console.error = origError;
    assert(list.length === 1 && list[0].id === 'slime', '깨진 JSON · 칸 빠진 파일 · id 중복 파일은 건너뜀');
    assert(errors.some(e => e.includes('moves.attack.damage')) && errors.some(e => e.includes('합이 0보다')), '피해 수치 없음 · 가중치 합 0인 파일도 건너뜀(HP가 NaN이 되는 것 방지)');
    assert(errors.some(e => e.includes('palette에 없는 글자: z')) && errors.some(e => e.includes('moves.smash 없음')) && errors.some(e => e.includes('겹침')), '건너뛴 사유를 콘솔에 남김');
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // 14) 독버섯(Monster-all): 독 중첩·환각·독기 흡수 / 테스트 서버 1인 HP
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const origError = console.error; const errors = []; console.error = (...a) => errors.push(a.join(' '));
    const all = E.loadMonsters(path.join(root, 'Monster-all'));
    console.error = origError;
    const mush = all.find(m => m.id === 'mushroom');
    assert(mush && all.some(m => m.id === 'slime') && !errors.length, `Monster 폴더의 몬스터 전부 문제없이 불러옴(${all.map(m => m.name).join('·')})${errors.length ? ' — ' + errors.join(' / ') : ''}`);
    const party = [{ userId: 'x', name: 'X', role: 'sword' }, { userId: 'y', name: 'Y', role: 'healer' }];
    let roll = 0.5; const rng = () => roll;
    const turnWith = (b, intent, choices = {}) => { b.intent = intent; for (const [u, a] of Object.entries(choices)) E.choose(b, u, a); return E.resolveTurn(b, rng); };
    let b = E.createBattle(mush, party, rng);
    const x = () => E.getMember(b, 'x'), y = () => E.getMember(b, 'y');
    const sporeTurns = mush.moves.spore.effectTurns;
    turnWith(b, 'spore');
    assert(b.members.every(m => E.poisonStacks(b, m) === 1 && E.poisonTurnsLeft(b, m) === sporeTurns) && b.log.join().includes('☠️독'), `독 포자 → 전원 ☠️독 1중첩 ${sporeTurns}턴`);
    let hp = x().hp; const tick = E.poisonDamage(b, x());
    b.hp = Math.round(b.maxHp * 0.5);
    turnWith(b, 'spore', { x: 'guard', y: 'guard' }); // 독이 아직 남은 동안 다시 맞기
    assert(tick === Math.max(1, Math.round(mush.moves.spore.tickDamage * 1.07 * mush.damageRate)) && b.lastTurn.poison.x === tick && x().hp < hp, '독: 다음 턴 아군 행동 뒤 중첩 × tickDamage × 인원 배율만큼 HP 감소');
    assert(E.poisonStacks(b, x()) === 2 && E.poisonTurnsLeft(b, x()) === sporeTurns, '독 다시 맞으면 중첩 +1, 남은 턴 새로');
    const before = b.hp; turnWith(b, 'absorb', { x: 'guard', y: 'guard' });
    const ab = mush.moves.absorb;
    assert(b.lastTurn.poison.x === Math.round(2 * mush.moves.spore.tickDamage * 1.07 * mush.damageRate * (mush.partyDamageRate?.[2] ?? 1)) && b.lastTurn.monsterHeal === Math.round(b.maxHp * (ab.healRate + ab.healPerStack * 4 * 4 / 2)) && b.hp === before + b.lastTurn.monsterHeal, '독기 흡수: 최대 HP × (healRate + healPerStack × 파티 독 중첩 4 × 4 ÷ 2인)');
    const yBefore = E.poisonStacks(b, y());
    turnWith(b, 'smash', { x: 'attack', y: 'guard' });
    assert(E.poisonStacks(b, x()) === Math.min(mush.moves.smash.maxStacks, mush.moves.smash.stacks) && E.poisonStacks(b, y()) <= yBefore, '필살 포자 대폭발: 방어 안 한 사람만 독 여러 중첩(방어하면 안 걸림)');
    turnWith(b, 'attack', { y: 'skill' });
    assert(b.members.every(m => E.poisonStacks(b, m) === 0) && b.log.join().includes('독 제거') && !b.lastTurn.poison.x, '치유사 스킬로 독 제거(그 턴 독 피해도 없음)');

    // 독기 흡수 → 공격력 증가: 다음 피해 기술 1회만 피해 × buffRate, 쓰면 사라짐(피해 없는 기술엔 남아 있음)
    b = E.createBattle(mush, party, rng);
    b.hp = Math.round(b.maxHp * 0.6 /* 분노(50%) 전 */);
    turnWith(b, 'spore', { x: 'guard', y: 'guard' });
    turnWith(b, 'absorb', { x: 'guard', y: 'guard' });
    assert(E.isPowered(b) && b.powerRate === mush.moves.absorb.buffRate && b.log.join().includes('공격력이 올랐다'), '독기 흡수 → 공격력 증가(다음 공격 피해 배율)');
    turnWith(b, 'absorb', { x: 'guard', y: 'guard' });
    assert(E.isPowered(b), '공격력 증가: 피해 없는 기술에는 쓰이지 않고 남음');
    turnWith(b, 'attack', { x: 'attack', y: 'attack' });
    const pw = b.lastTurn.powered, hitAmt = Object.values(b.lastTurn.hits)[0];
    assert(pw === mush.moves.absorb.buffRate && !E.isPowered(b) && hitAmt === Math.round(9 * 1.07 * mush.damageRate * (mush.partyDamageRate?.[2] ?? 1) * pw), '공격력 증가: 다음 피해 기술 1회 피해 × buffRate 후 사라짐');

    // 회복 기술은 두 턴 연속 없음(슬라임 재생 3연속 방지)
    {
      const sl = all.find(m => m.id === 'slime');
      let healTwice = 0;
      for (let i = 0; i < 300; i++) {
        const bb = E.createBattle(sl, party, Math.random);
        bb.hp = Math.round(bb.maxHp * 0.3); bb.rage = true; bb.intent = 'heal';
        E.resolveTurn(bb, Math.random);
        if (sl.moves[bb.intent]?.target === 'self') healTwice++;
      }
      assert(healTwice === 0, '재생 다음 턴엔 회복 기술을 다시 고르지 않음');
    }

    // 독기 흡수 예고 뒤 치유사가 독을 다 지우면 실패: 회복 +0, 공격력 증가 없음
    b = E.createBattle(mush, party, rng);
    b.hp = Math.round(b.maxHp * 0.5);
    turnWith(b, 'spore', { x: 'guard', y: 'guard' });
    const hpBefore = b.hp;
    turnWith(b, 'absorb', { x: 'guard', y: 'skill' });
    assert(b.lastTurn.fizzled && b.lastTurn.monsterHeal === 0 && b.hp === hpBefore - (b.lastTurn.monsterDamage || 0) && !E.isPowered(b) && b.log.join().includes('빨아들일 독기가 없다'), '독을 다 지우면 독기 흡수 실패(회복 +0, 공격력 증가 없음)');

    // 독이 1턴 남았을 때 독기 흡수: 그 턴 독 피해 뒤 독이 끝나도, 끝나기 전 중첩으로 흡수한다(먼저 사라져 실패하던 버그)
    b = E.createBattle(mush, party, rng);
    b.hp = Math.round(b.maxHp * 0.6);
    turnWith(b, 'spore', { x: 'guard', y: 'guard' });
    for (let i = 1; i < sporeTurns; i++) turnWith(b, 'hypno', { x: 'guard', y: 'guard' });
    assert(b.members.every(m => E.poisonTurnsLeft(b, m) === 1), '독 마지막 1턴 준비');
    const hpLast = b.hp;
    turnWith(b, 'absorb', { x: 'guard', y: 'guard' });
    assert(!b.lastTurn.fizzled && b.lastTurn.poison.x > 0 && b.lastTurn.monsterHeal === Math.round(b.maxHp * (ab.healRate + ab.healPerStack * 2 * 4 / 2)) && b.hp === hpLast + b.lastTurn.monsterHeal && E.isPowered(b) && b.members.every(m => E.poisonStacks(b, m) === 0), '독 1턴 남았을 때 독기 흡수: 끝나기 전 중첩(2)으로 회복 + 공격력 증가, 그 뒤 독은 사라짐');

    // 독기 흡수는 파티에 독이 없으면 예고하지 않음 / 분노 중 독을 걸면 다음은 반드시 독기 흡수
    b = E.createBattle(mush, party, Math.random);
    let absorbNoPoison = 0;
    for (let i = 0; i < 300; i++) { b.intent = 'attack'; b.lastTurn = { effects: {} }; b.members.forEach(m => { m.poisonStacks = 0; }); b.hp = Math.round(b.maxHp * 0.3); b.rage = false; if (E.resolveTurn(b, Math.random)) break; if (b.intent === 'absorb' && E.partyPoisonStacks(b) === 0) absorbNoPoison++; }
    assert(absorbNoPoison === 0, '파티에 독이 없으면 독기 흡수를 예고하지 않음');
    b = E.createBattle(mush, party, rng);
    b.hp = Math.round(b.maxHp * 0.4); b.rage = true; b.sinceSmash = 6;
    turnWith(b, 'spore', { x: 'attack', y: 'attack' });
    assert(b.intent === 'absorb', '분노 중 독을 걸면 다음 행동은 독기 흡수(필살기 보장보다 먼저)');
    turnWith(b, 'hypno', { x: 'guard', y: 'guard' });
    assert(b.intent !== 'absorb' || !Object.values(b.lastTurn.effects).includes('poison'), '독을 안 건 턴은 연계 없음');

    // 회복약: 본인 독 해독(그 턴 독 피해 없음), HP가 가득해도 독이면 마실 수 있음
    b = E.createBattle(mush, party, rng);
    turnWith(b, 'spore', { x: 'guard', y: 'guard' });
    x().hp = 100;
    assert(!E.checkChoice(b, 'x', 'potion'), '독에 걸리면 HP가 가득해도 회복약을 마실 수 있음');
    const pots0 = x().potions;
    turnWith(b, 'attack', { x: 'potion', y: 'guard' });
    assert(E.poisonStacks(b, x()) === 0 && !b.lastTurn.poison.x && x().potions === pots0 - 1 && b.log.join().includes('☠️독 해독'), '회복약으로 본인 독 해독(그 턴 독 피해 없음)');
    assert(E.poisonStacks(b, y()) === 0 || b.lastTurn.poison.y > 0, '회복약은 마신 사람만 해독(다른 사람은 그대로 독 피해)');

    // 환각: 방어하면 안 걸림, 걸리면 다음 턴 확률로 헛손질(회복약 안 씀), 방어는 성공
    b = E.createBattle(mush, party, rng);
    turnWith(b, 'hypno', { x: 'guard', y: 'guard' });
    assert(!b.members.some(m => E.isConfused(b, m)), '최면술: 방어하면 안 걸림');
    turnWith(b, 'hypno', { x: 'attack', y: 'skill' });
    const cm = b.members.find(m => E.isConfused(b, m));
    assert(cm && b.lastTurn.effects[cm.userId] === 'confuse' && b.log.join().includes('🌀환각'), '최면술: 맞은 사람 다음 턴 🌀환각');
    cm.hp = 50; const pots = cm.potions; roll = 0.1;
    turnWith(b, 'attack', { [cm.userId]: 'potion' });
    assert(b.lastTurn.acts[cm.userId].label === '헛손질' && cm.potions === pots && b.log.join().includes('헛손질'), '환각: 확률에 걸리면 헛손질(회복약은 그대로)');
    roll = 0.5; b.intent = 'hypno';
    turnWith(b, 'hypno', { x: 'attack', y: 'attack' });
    const cm2 = b.members.find(m => E.isConfused(b, m)); roll = 0.1;
    turnWith(b, 'attack', { [cm2.userId]: 'guard' });
    assert(b.lastTurn.acts[cm2.userId].label === '방어', '환각: 방어는 빗나가지 않음');
    roll = 0.5;

    // 독으로 전원 쓰러지면 몬스터 행동 전에 전멸
    b = E.createBattle(mush, party, rng);
    turnWith(b, 'spore');
    for (const m of b.members) m.hp = 1;
    assert(turnWith(b, 'attack', { x: 'guard', y: 'guard' }) === 'wipe' && !b.lastTurn.monsterMove, '독으로 전원 쓰러지면 바로 전멸');

    // 서버 구분 없이 혼자면 1인 HP(기본값 = minParty 1)
    const solo = [{ userId: 's', name: 'S', role: 'sword' }];
    assert(E.createBattle(mush, solo, rng).maxHp === E.createBattle(mush, solo, rng, { minParty: 1 }).maxHp, '혼자면 기본으로 1인 HP(본서버도)');
    // 몬스터 파일의 partyDamageRate { 인원: 배율 }: 그 인원일 때만 몬스터 피해에 더 곱한다
    { const R = require(path.join(root, 'handlers/레이드/규칙.js'));
      const duo = [{ role: 'sword' }, { role: 'archer' }], four = [...duo, { role: 'tank' }, { role: 'healer' }];
      const plain = R.monsterDamageRate({ members: duo, monster: { damageRate: 1 } });
      assert(Math.abs(R.monsterDamageRate({ members: duo, monster: { damageRate: 1, partyDamageRate: { 2: 0.5, 3: 2 } } }) - plain * 0.5) < 1e-9, 'partyDamageRate: 2인이면 2인 배율만 곱함');
      assert(R.monsterDamageRate({ members: four, monster: { damageRate: 1, partyDamageRate: { 2: 0.5 } } }) === R.monsterDamageRate({ members: four, monster: { damageRate: 1 } }), 'partyDamageRate: 없는 인원은 1');
      // soloRoleRate { 역할: 배율 }: 혼자일 때 그 역할이면 더 곱한다(여럿이면 무시)
      const soloT = [{ role: 'tank' }], soloS = [{ role: 'sword' }];
      assert(Math.abs(R.monsterDamageRate({ members: soloT, monster: { damageRate: 1, soloRoleRate: { tank: 2 } } }) - R.monsterDamageRate({ members: soloT, monster: { damageRate: 1 } }) * 2) < 1e-9, 'soloRoleRate: 혼자 수호자면 수호자 배율을 곱함');
      assert(R.monsterDamageRate({ members: soloS, monster: { damageRate: 1, soloRoleRate: { tank: 2 } } }) === R.monsterDamageRate({ members: soloS, monster: { damageRate: 1 } }), 'soloRoleRate: 다른 역할은 1');
      assert(R.monsterDamageRate({ members: duo, monster: { damageRate: 1, soloRoleRate: { sword: 2 } } }) === plain, 'soloRoleRate: 여럿이면 무시'); }
  }
  // 14-2) 얼음 큐브(Monster-all): 냉기(몬스터 기술로만 쌓이고 녹지 않음 · 서리 숨결은 방어로 막음 · 3중첩 빙결) · 얼음 갑옷
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const all = E.loadMonsters(path.join(root, 'Monster-all'));
    const ice = all.find(m => m.id === 'icecube');
    const slime = all.find(m => m.id === 'slime');
    assert(ice, '얼음 큐브를 Monster 폴더에서 불러옴');
    if (ice) {
      const party = [{ userId: 'x', name: 'X', role: 'sword' }, { userId: 'y', name: 'Y', role: 'healer' }];
      const rng = () => 0.5;
      const turnWith = (b, intent, choices = {}) => { b.intent = intent; for (const [u, a] of Object.entries(choices)) E.choose(b, u, a); return E.resolveTurn(b, rng); };
      let b;
      const x = () => E.getMember(b, 'x'), y = () => E.getMember(b, 'y');
      const fresh = (p = party) => { b = E.createBattle(ice, p, rng); return b; };

      fresh();
      x().chillStacks = 2;
      turnWith(b, 'attack', { x: 'attack', y: 'guard' });
      turnWith(b, 'attack', { x: 'skill', y: 'guard' });
      assert(E.chillStacks(b, x()) === 2 && E.chillStacks(b, y()) === 0, '냉기는 공격·스킬로 녹지 않고 방어로 쌓이지도 않음');

      fresh();
      turnWith(b, 'frost', { x: 'guard', y: 'attack' });
      const frostX = E.chillStacks(b, x()), frostY = E.chillStacks(b, y());
      b.rage = true; x().chillStacks = 0; y().chillStacks = 0;
      turnWith(b, 'frost', { x: 'attack', y: 'attack' });
      assert(frostX === 0 && frostY === 1 && E.chillStacks(b, x()) === 2 && E.chillStacks(b, y()) === 2 && b.lastTurn.effects.x === 'chill' && b.log.join().includes('❄️냉기'), '서리 숨결: 방어한 사람은 막고 나머지 냉기 +1, 분노 중 +2');

      fresh();
      x().chillStacks = 2;
      turnWith(b, 'frost', { x: 'attack', y: 'guard' });
      assert(E.isStunned(b, x()) && x().stunStatus.name === '빙결' && E.chillStacks(b, x()) === 0 && b.lastTurn.effects.x === 'freeze' && b.log.join().includes('🧊') && E.checkChoice(b, 'x', 'attack'), '3중첩이면(몬스터 기술 뒤) 빙결: 다음 턴 행동 불가, 냉기 0');
      x().chillStacks = 1;
      turnWith(b, 'attack', { y: 'attack' });
      assert(E.chillStacks(b, x()) === 1 && b.lastTurn.acts.x.label === '빙결', '빙결 중엔 냉기 그대로');

      fresh();
      x().chillStacks = 2;
      turnWith(b, 'frost', { x: 'attack', y: 'skill' });
      assert(E.chillStacks(b, x()) === 1 && !E.isStunned(b, x()) && b.log.join().includes('냉기 제거'), '치유사 스킬이 숨결 전에 냉기를 지우면 빙결 없음');

      fresh();
      x().chillStacks = 1;
      const pots = x().potions;
      const potionOk = E.checkChoice(b, 'x', 'potion') === null;
      turnWith(b, 'attack', { x: 'potion', y: 'attack' });
      assert(potionOk && E.chillStacks(b, x()) === 0 && x().potions === pots - 1 && b.log.join().includes('❄️냉기 제거'), '회복약: 본인 냉기 0, HP 가득해도 마실 수 있음');

      fresh();
      turnWith(b, 'armor', { x: 'attack', y: 'attack' });
      const armorLog = b.log.join();
      turnWith(b, 'attack', { x: 'attack', y: 'guard' });
      assert(armorLog.includes('때리면 ❄️냉기 +1') && E.chillStacks(b, x()) === 1 && E.chillStacks(b, y()) === 0 && b.lastTurn.acts.x.value === Math.round(100 * ice.moves.armor.effectRate), '얼음 갑옷: 다음 턴 때린 사람 냉기 +1, 방어한 사람은 그대로');

      fresh();
      turnWith(b, 'smash', { x: 'guard', y: 'attack' });
      assert(E.isStunned(b, y()) && y().stunStatus.name === '빙결' && !E.isStunned(b, x()), '필살 빙하 낙하: 방어 안 한 사람 🧊빙결');

      // Review Focus
      const bs = E.createBattle(slime, party, rng);
      bs.intent = 'attack'; E.choose(bs, 'x', 'guard'); E.choose(bs, 'y', 'guard'); E.resolveTurn(bs, rng);
      assert(bs.members.every(m => !m.chillStacks && E.chillStacks(bs, m) === 0), '슬라임은 방어해도 냉기 없음');

      fresh();
      delete x().chillStacks; delete y().chillStacks;
      const oldZero = E.chillStacks(b, x()) === 0;
      turnWith(b, 'frost', { x: 'attack', y: 'guard' });
      assert(oldZero && E.chillStacks(b, x()) === 1 && E.chillStacks(b, y()) === 0, '냉기 칸 없는 예전 기록은 0');

      fresh([...party, { userId: 'z', name: 'Z', role: 'tank' }]);
      y().hp = 0; x().hp = 1; x().chillStacks = 2;
      turnWith(b, 'frost', { x: 'attack', z: 'attack' });
      assert(x().hp === 0 && !x().chillStacks && !y().chillStacks && E.chillStacks(b, x()) === 0, '쓰러진 사람은 냉기 없음');

      fresh();
      turnWith(b, 'armor', { x: 'attack', y: 'attack' });
      x().chillStacks = 2;
      turnWith(b, 'smash', { x: 'attack', y: 'guard' });
      const frozenNow = E.isStunned(b, x()) && E.chillStacks(b, x()) === 0;
      turnWith(b, 'attack', { y: 'guard' });
      assert(frozenNow && !E.isStunned(b, x()), '필살기와 빙결이 겹쳐도 한 턴만');

      // 전투 화면 글자(effectLines)
      const lines = () => raidMod.effectLines(b).join('\n');
      fresh();
      x().chillStacks = 2; y().chillStacks = 1;
      assert(lines().includes('❄️ 냉기: X(×2), Y(×1) - **3중첩이면 🧊빙결(서리 숨결은 방어로 막음 · 치유사 스킬·회복약으로 제거)**'), '전투 화면: 냉기 중첩 줄');
      fresh();
      x().chillStacks = 2;
      turnWith(b, 'frost', { x: 'attack', y: 'guard' });
      assert(lines().includes('🧊 빙결: X - **이번 턴 행동 불가**') && !lines().includes('❄️ 냉기'), '전투 화면: 빙결 줄(냉기 0이면 냉기 줄 없음)');
      fresh();
      turnWith(b, 'armor', { x: 'attack', y: 'attack' });
      assert(lines().includes(`이번 턴 받는 피해 -${E.minusPct(ice.moves.armor.effectRate)}%** · 때리면 ❄️냉기 +1`), '전투 화면: 갑옷 턴 반격 안내');
    }
  }
  // 14-3) 유령(Monster-all): 표식(예고 때 대상 확정, 도발로 대신 맞기, 분노 2명) · 공포(스킬 봉인) · 투명화(일반 공격 무효)
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const all = E.loadMonsters(path.join(root, 'Monster-all'));
    const ghost = all.find(m => m.id === 'ghost');
    assert(ghost, '유령을 Monster 폴더에서 불러옴');
    if (ghost) {
      const party = [{ userId: 'x', name: 'X', role: 'sword' }, { userId: 't', name: 'T', role: 'tank' }, { userId: 'y', name: 'Y', role: 'healer' }];
      let roll = 0.5; const rng = () => roll;
      let b;
      const M = (u) => E.getMember(b, u);
      const setIntent = (intent) => { b.intent = intent; E.assignMarks(b, rng); };
      const turnWith = (intent, choices = {}) => { if (intent) setIntent(intent); for (const [u, a] of Object.entries(choices)) E.choose(b, u, a); return E.resolveTurn(b, rng); };
      b = E.createBattle(ghost, party, rng);
      setIntent('mark');
      const marked = b.marks.slice();
      assert(marked.length === 1 && E.telegraphText(b).includes(M(marked[0]).name) && !E.telegraphText(b).includes('{target}'), '표식: 예고 때 대상 한 명이 정해지고 예고 문구에 이름');
      const hpBefore = Object.fromEntries(b.members.map(m => [m.userId, m.hp]));
      turnWith(null, { x: 'attack', t: 'attack', y: 'attack' });
      const hitIds = Object.keys(b.lastTurn.hits);
      assert(hitIds.length === 1 && hitIds[0] === marked[0] && M(marked[0]).hp < hpBefore[marked[0]], '영혼 사냥: 표식 대상만 맞음');

      b = E.createBattle(ghost, party, rng);
      setIntent('mark'); b.marks = ['x'];
      M('x').name = '철수'; const t1 = E.telegraphText(b);
      M('x').name = '민혁'; const t2 = E.telegraphText(b);
      M('x').name = 'X';
      assert(t1.includes('철수를') && t2.includes('민혁을') && E.telegraphText(b).includes('X을(를)'), '표식 예고: 이름 받침에 맞춰 을/를');
      turnWith(null, { t: 'skill', x: 'attack', y: 'attack' });
      assert(Object.keys(b.lastTurn.hits).join() === 't' && M('x').hp === 100, '표식: 수호자가 도발하면 대신 맞음');

      b = E.createBattle(ghost, party, rng); b.rage = true;
      setIntent('mark');
      assert(b.marks.length === 2 && new Set(b.marks).size === 2, '분노: 표식 두 명');
      b.marks = ['x', 'y'];
      turnWith(null, { t: 'skill', x: 'attack', y: 'attack' });
      assert(Object.keys(b.lastTurn.hits).sort().join() === 't,y', '분노 2인 표식: 도발은 한 명 몫만 대신 맞음');
      b = E.createBattle(ghost, party, rng); b.rage = true;
      setIntent('mark'); b.marks = ['x', 't'];
      const tHp = M('t').hp;
      turnWith(null, { t: 'skill', x: 'attack', y: 'attack' });
      assert(Object.keys(b.lastTurn.hits).join() === 't' && M('x').hp === 100 && tHp - M('t').hp === b.lastTurn.hits.t && b.log.join().split('T -').length === 3, '분노 표식에 수호자도 걸렸을 때 도발하면 다른 사람 몫까지 대신 맞음(두 번, 피해 합산)');

      b = E.createBattle(ghost, party, rng);
      setIntent('mark'); b.marks = ['x']; M('x').hp = 0;
      turnWith(null, { t: 'attack', y: 'attack' });
      assert(Object.keys(b.lastTurn.hits).length === 1 && !b.lastTurn.hits.x, '표식 대상이 쓰러지면 다른 사람에게 옮김');

      b = E.createBattle(ghost, party, rng);
      turnWith('wail', { x: 'guard', t: 'attack', y: 'attack' });
      assert(!E.isFeared(b, M('x')) && E.isFeared(b, M('t')) && E.checkChoice(b, 't', 'skill') && E.checkChoice(b, 't', 'attack') === null && b.log.join().includes('😱'), '울부짖기: 방어 안 한 사람 😱공포 — 다음 턴 스킬 못 씀');
      turnWith('attack', { x: 'attack', t: 'attack', y: 'attack' });
      assert(!E.isFeared(b, M('t')), '공포는 한 턴만');

      b = E.createBattle(ghost, party, rng);
      turnWith('phase', { x: 'attack', t: 'attack', y: 'attack' });
      const hp0 = b.hp;
      turnWith('attack', { x: 'attack', t: 'attack', y: 'skill' });
      assert(b.hp === hp0 && b.lastTurn.acts.x.label === '빗나감' && b.log.join().includes('빗나'), '투명화: 다음 턴 일반 공격은 빗나감');
      b = E.createBattle(ghost, party, rng);
      turnWith('phase', {});
      const hp1 = b.hp;
      turnWith('attack', { x: 'skill', t: 'attack', y: 'attack' });
      assert(hp1 - b.hp === b.lastTurn.acts.x.value && b.lastTurn.acts.x.value > 0, '투명화: 스킬은 맞음');

      b = E.createBattle(ghost, party, rng);
      turnWith('smash', { x: 'guard', t: 'attack', y: 'attack' });
      assert(!E.isFeared(b, M('x')) && E.isFeared(b, M('t')), '필살 원혼 폭풍: 방어 안 한 사람 공포');
    }
  }
  // 14-3a) ???(Monster-all): 오류(행동 바뀜) · 취약(받는 피해 증가) · 즉사(다음 턴 확률로 쓰러짐)
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const voidM = E.loadMonsters(path.join(root, 'Monster-all')).find(m => m.id === 'void');
    assert(voidM?.theme === 'corrupt' && voidM.raid?.persistent && !voidM.moves.attack.mark && voidM.moves.attack.name === '데이터 크래시', '??? 몬스터를 불러옴(평타 없이 데이터 크래시가 기본 키, 오염 테마)');
    if (voidM) {
      // 고난이도(hard)는 인원과 상관없이 항상 4인 난이도(HP·피해 배율)
      { const R = require(path.join(root, 'handlers/레이드/규칙.js'));
        const solo = [{ userId: 's', name: 'S', role: 'sword' }];
        const four = E.ROLE_ORDER.map((role, i) => ({ userId: 'f' + i, name: 'F' + i, role }));
        const b1 = E.createBattle(voidM, solo, () => 0.5), b4 = E.createBattle(voidM, four, () => 0.5);
        assert(b1.maxHp === E.createBattle(voidM, solo, () => 0.5, { minParty: 4 }).maxHp && b1.hpSmallRate === (R.SMALL_PARTY_HP_RATE[4] ?? 1) && b1.hpWeight === R.ROLES.sword.hpWeight + 3, '고난이도: 혼자여도 4인 기준 HP');
        assert(R.monsterDamageRate(b1) === R.monsterDamageRate(b4), '고난이도: 혼자여도 4인 피해 배율(1인 보정 없음)'); }
      const party = [{ userId: 'x', name: 'X', role: 'sword' }, { userId: 'y', name: 'Y', role: 'healer' }];
      const mk = () => { const b = E.createBattle(voidM, party, () => 0.5); b.intent = 'attack'; return b; };
      // 오류: 고른 행동(공격)이 다른 행동으로 바뀐다
      let b = mk(); const st = voidM.moves.attack.status;
      Object.assign(E.getMember(b, 'x'), { errorUntil: b.turn, errorStatus: st });
      E.choose(b, 'x', 'attack'); E.choose(b, 'y', 'attack'); E.resolveTurn(b, () => 0.5);
      assert(b.lastTurn.acts.x.label !== '공격' && b.log.join().includes('오류로 행동이 바뀌었다') && b.lastTurn.acts.y.label === '공격', '오류: 걸린 사람의 행동만 무작위 다른 행동으로 바뀜');
      // 데이터 크래시: 방어 안 한 사람만 오류(2턴), 방어한 사람은 안 걸림
      b = mk(); E.choose(b, 'x', 'attack'); E.choose(b, 'y', 'guard'); E.resolveTurn(b, () => 0.5);
      assert(E.isErrored(b, E.getMember(b, 'x')) && E.errorTurnsLeft(b, E.getMember(b, 'x')) === 2 && !E.isErrored(b, E.getMember(b, 'y')), '데이터 크래시: 방어 안 한 사람만 오류 2턴');
      // 취약: 같은 공격도 더 아프다
      const hitOf = (vuln) => { const bb = mk(); if (vuln) Object.assign(E.getMember(bb, 'x'), { vulnUntil: bb.turn, vulnRate: 1.3, vulnStatus: voidM.moves.analyze.status }); E.choose(bb, 'x', 'attack'); E.choose(bb, 'y', 'attack'); E.resolveTurn(bb, () => 0.5); return bb.lastTurn.hits.x; };
      assert(hitOf(true) > hitOf(false), '취약: 받는 피해가 늘어남');
      // 취약점 분석(target none)은 살아 있는 전원에게
      b = mk(); b.intent = 'analyze'; E.choose(b, 'x', 'guard'); E.choose(b, 'y', 'guard'); E.resolveTurn(b, () => 0.5);
      assert(b.members.every(m => E.isVulnerable(b, m) && E.vulnTurnsLeft(b, m) === 2), '취약점 분석: 전원 취약 2턴');
      // 즉사: 다음 턴 확률 판정 — 100%면 쓰러지고 0%면 산다, 치유사 스킬이 이번 턴 씻어내면 안전
      const doomRun = (rate, healFirst) => {
        const bb = mk(); bb.intent = 'attack';
        Object.assign(E.getMember(bb, 'x'), { doomTurn: bb.turn, doomRate: rate, doomStatus: voidM.moves.killnine.status });
        E.choose(bb, 'x', 'guard'); E.choose(bb, 'y', healFirst ? 'skill' : 'guard'); E.resolveTurn(bb, () => 0.5);
        return E.getMember(bb, 'x').hp;
      };
      assert(doomRun(1, false) === 0 && doomRun(0, false) > 0 && doomRun(1, true) > 0, '즉사(kill -9): 확률 판정, 치유사 스킬로 해제');
      // 즉사 중첩: 판정을 넘긴 바로 그 턴에 kill -9 에 또 맞으면 확률이 stackRate(0.1)씩 오른다 — 끊기면 처음부터
      b = mk(); b.intent = 'killnine'; b.marks = ['x'];
      E.choose(b, 'x', 'attack'); E.choose(b, 'y', 'attack'); E.resolveTurn(b, () => 0.5);
      const m1 = E.getMember(b, 'x');
      assert(E.isDoomed(b, m1) && m1.doomTurn === b.turn && Math.abs(m1.doomRate - voidM.moves.killnine.effectRate) < 1e-9 && m1.doomStacks === 0, '즉사 첫 걸림: 기본 확률, 중첩 0');
      b.intent = 'killnine'; b.marks = ['x'];
      E.choose(b, 'x', 'attack'); E.choose(b, 'y', 'attack'); E.resolveTurn(b, () => 0.99); // 판정 통과(0.99 ≥ 확률) 후 또 걸림
      const m2 = E.getMember(b, 'x');
      assert(m2.hp > 0 && m2.doomStacks === 1 && Math.abs(m2.doomRate - (voidM.moves.killnine.effectRate + voidM.moves.killnine.stackRate)) < 1e-9, '즉사 연속으로 또 걸리면 중첩 +1, 확률 +10%p');
      // 블랙월 게이트웨이: 방어하지 않은 사람에게 오류·취약·즉사가 1턴씩 한꺼번에, 방어한 사람은 안 걸림
      b = mk(); b.intent = 'smash'; E.choose(b, 'x', 'attack'); E.choose(b, 'y', 'guard'); E.resolveTurn(b, () => 0.5);
      const gx = E.getMember(b, 'x'), gy = E.getMember(b, 'y');
      assert(E.isErrored(b, gx) && E.errorTurnsLeft(b, gx) === 1 && E.isVulnerable(b, gx) && E.vulnTurnsLeft(b, gx) === 1 && E.isDoomed(b, gx), '블랙월 게이트웨이: 방어 안 하면 오류·취약·즉사 1턴씩 한꺼번에');
      assert(!E.isErrored(b, gy) && !E.isVulnerable(b, gy) && !E.isDoomed(b, gy), '블랙월 게이트웨이: 방어한 사람은 아무것도 안 걸림');
    }
  }
  // 14-3b) 원숭이 대장(Monster-all): 부하 부르기(필살기 1) · 공격이 부하에게 먼저 · 바나나 투척 · 합동 필살기(필살기 2) · 우울 상태
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const monkey = E.loadMonsters(path.join(root, 'Monster-all')).find(m => m.id === 'monkey');
    assert(monkey, '원숭이 대장을 Monster 폴더에서 불러옴');
    if (monkey) {
      const party = [{ userId: 'x', name: 'X', role: 'sword' }, { userId: 't', name: 'T', role: 'tank' }, { userId: 'y', name: 'Y', role: 'healer' }];
      const rng = () => 0.5;
      const b = E.createBattle(monkey, party, rng);
      const M = (u) => E.getMember(b, u);
      const turnWith = (intent, choices = {}) => { if (intent) b.intent = intent; for (const [u, a] of Object.entries(choices)) E.choose(b, u, a); return E.resolveTurn(b, rng); };
      assert(E.isWarnIntent((b.intent = 'smash', b)), '부하 부르기는 빨간 경고(필살기 1)');
      turnWith('smash', { x: 'guard', t: 'guard', y: 'guard' });
      const mhp = Math.round(b.maxHp * monkey.minions.hpRate / 10) * 10;
      assert(E.minionsAlive(b).length === monkey.minions.count && b.minions[0].maxHp === mhp && !Object.keys(b.lastTurn.hits).length, '부하 부르기: 부하 두 마리(HP = 최대 HP × hpRate), 그 턴엔 피해 없음');
      const bossHp = b.hp;
      turnWith('attack', { x: 'attack', t: 'skill', y: 'attack' });
      assert(b.hp === bossHp - (b.lastTurn.reflect?.value || 0) && b.minions[0].hp < mhp && b.log.join().includes(monkey.minions.attack.name), '부하가 있으면 공격은 부하에게 먼저(도발 반격만 대장에게), 부하는 다음 턴부터 바나나 투척');
      assert(b.lastTurn.reflect?.value > 0 && b.lastTurn.acts.t.label === '반격', '도발한 수호자가 바나나에 맞으면 대장에게 반격');
      assert(b.lastTurn.minionTargets?.t && !b.lastTurn.minionTargets?.x, '도발하면 바나나도 수호자가 맞음');
      {
        // 부하가 살아 있는 동안은 다음 행동으로 부하 부르기가 나오지 않는다(무작위로 여러 턴)
        const saved = JSON.stringify({ minions: b.minions, members: b.members, hp: b.hp, turn: b.turn, sinceSmash: b.sinceSmash, rage: b.rage });
        let summonWhileAlive = 0;
        for (let i = 0; i < 300; i++) {
          b.minions.forEach(mi => { mi.hp = 999; }); b.members.forEach(m => { m.hp = 100; }); b.hp = b.maxHp; b.intent = 'attack';
          E.resolveTurn(b, Math.random);
          if (b.intent === 'smash') summonWhileAlive++;
        }
        assert(summonWhileAlive === 0, '부하가 살아 있으면 부하 부르기를 다시 고르지 않음(필살기 보장은 합동 필살기로)');
        Object.assign(b, JSON.parse(saved));
      }
      b.minions.forEach(mi => { if (mi.hp > 0) mi.hp = 30; });
      const before = b.hp;
      turnWith('attack', { x: 'attack', t: 'attack', y: 'attack' });
      assert(!E.minionsAlive(b).length && b.lastTurn.penalty && E.isWeak(b) && E.weakTurnsLeft(b) === monkey.minions.penalty.turns && b.lastTurn.monsterMove && b.hp < before, '부하를 다 처치하면 우울 상태(행동은 그대로, 남은 피해는 대장에게)');
      const w0 = b.hp; b.members.forEach(m => { m.hp = 100; });
      turnWith('attack', { x: 'attack', t: 'guard', y: 'guard' });
      assert(w0 - b.hp === Math.round(100 * monkey.minions.penalty.weakRate), '우울 상태: 받는 피해 × weakRate(검사 공격 100 → 120)');
      // 합동 필살기: 그 턴 부하는 따로 공격하지 않음
      b.minions = [{ hp: 100, maxHp: 100, born: 0 }, { hp: 100, maxHp: 100, born: 0 }];
      b.members.forEach(m => { m.hp = 100; });
      turnWith('combo', { x: 'guard', t: 'guard', y: 'guard' });
      assert(b.lastTurn.minionsJoined && !b.log.join().includes(monkey.minions.attack.name) && b.log.join().includes(monkey.moves.combo.name), '합동 필살기 턴엔 부하가 따로 바나나를 던지지 않음');
      // 바나나 껍질 → 다음 턴 반드시 구린 방귀 → 악취(회복약 못 씀, 치유사 회복 감소 · 씻어내지 못함)
      b.minions = []; b.members.forEach(m => { m.hp = 60; m.cooldown = 0; });
      turnWith('peel', { x: 'guard', t: 'guard', y: 'guard' });
      assert(b.intent === 'fart', '바나나 껍질 뿌리기 다음 행동은 반드시 구린 방귀(연계)');
      turnWith(null, { x: 'guard', t: 'guard', y: 'guard' });
      assert(E.isStenched(b, M('x')) && E.stenchTurnsLeft(b, M('x')) === monkey.moves.fart.effectTurns && E.checkChoice(b, 'x', 'potion')?.includes('악취'), '구린 방귀: 방어해도 악취, 회복약 사용 불가');
      const hx = M('x').hp;
      turnWith('attack', { y: 'skill', x: 'guard', t: 'guard' });
      assert(E.isStenched(b, M('x')) && b.log.join().includes('치유의 빛'), '치유사 스킬로 악취를 씻어내지 못함');
      void hx;
    }
  }
  // 14-4) 꼬마 폭탄(Monster-all): 점화 카운트다운(불끄기 성공 → 기절, 실패 → 대폭발) · 화상 · 연막
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const all = E.loadMonsters(path.join(root, 'Monster-all'));
    const bomb = all.find(m => m.id === 'bomb');
    assert(bomb, '꼬마 폭탄을 Monster 폴더에서 불러옴');
    if (bomb) {
      const party = [{ userId: 'x', name: 'X', role: 'sword' }, { userId: 'y', name: 'Y', role: 'healer' }];
      const rng = () => 0.5;
      let b;
      const M = (u) => E.getMember(b, u);
      const turnWith = (intent, choices = {}) => { if (intent) b.intent = intent; for (const [u, a] of Object.entries(choices)) E.choose(b, u, a); return E.resolveTurn(b, rng); };
      const fuse = bomb.moves.smash.fuse;
      b = E.createBattle(bomb, party, rng);
      turnWith('smash', { x: 'attack', y: 'attack' });
      const need2 = fuse.needByParty?.[2] ?? fuse.need;
      assert(b.fuse && b.fuse.need === Math.round(b.maxHp * need2) && b.fuse.dealt === 0 && !Object.keys(b.lastTurn.hits).length && b.log.join().includes('도화선'), '점화: 피해 없이 카운트다운 시작(기준 = 최대 HP × 인원별 need)');
      {
        // needByParty에 없는 인원(4인)은 기본 need
        const four = E.ROLE_ORDER.map((role, i) => ({ userId: 'f' + i, name: 'F' + i, role }));
        const b4 = E.createBattle(bomb, four, rng);
        b4.intent = 'smash'; E.resolveTurn(b4, rng);
        assert(b4.fuse && b4.fuse.need === Math.round(b4.maxHp * fuse.need) && (fuse.needByParty?.[4] === undefined), '점화: 4인은 기본 need');
      }
      const lit = b.turn - 1;
      let intents = [];
      for (let i = 1; i < fuse.turns; i++) { intents.push(b.intent); turnWith(null, { x: 'attack', y: 'attack' }); }
      assert(intents.every(k => k !== 'smash' && k !== fuse.boom) && b.intent === fuse.boom && E.isWarnIntent(b), `카운트다운 중엔 점화를 다시 안 쓰고, ${fuse.turns}턴째에 대폭발 예고(경고)`);
      assert(b.fuse.dealt > 0 && b.fuse.dealt < b.fuse.need, '불끄기: 파티 피해가 쌓임');
      const hpX = M('x').hp;
      turnWith(null, { x: 'guard', y: 'attack' });
      const boom = bomb.moves[fuse.boom];
      const mid = Math.floor(0.5 * (boom.damage[1] - boom.damage[0] + 1)) + boom.damage[0]; // rng 0.5일 때 피해
      assert(!b.fuse && b.lastTurn.monsterMoveKey === fuse.boom && b.lastTurn.hits.x === Math.max(1, Math.round(mid * 1.07 * bomb.damageRate * (bomb.partyDamageRate?.[2] ?? 1) * boom.guardRate)) && hpX - M('x').hp === b.lastTurn.hits.x + (b.lastTurn.poison.x || 0) && M('y').hp < M('x').hp && b.turn - 1 === lit + fuse.turns, '대폭발: 방어해도 guardRate만큼만 막음, 카운트다운 끝');
      assert(['x', 'y'].every(u => M(u).hp <= 0 || (M(u).poisonStatus?.name === '화상' && E.poisonStacks(b, M(u)) >= boom.stacks)) && b.log.join().includes('🔥화상'), '대폭발: 맞은 사람 전원 🔥화상(방어해도 걸림)');

      b = E.createBattle(bomb, party, rng);
      turnWith('smash', {});
      b.fuse.need = 150;
      b.intent = 'attack';
      const hpY = M('y').hp, hpXX = M('x').hp;
      turnWith(null, { x: 'skill', y: 'attack' });
      assert(!b.fuse && b.lastTurn.defused && !Object.keys(b.lastTurn.hits).length && M('y').hp === hpY && M('x').hp === hpXX && b.log.join().includes('불이 꺼졌다'), '불끄기 성공: 그 턴 폭탄 행동 없음(기절)');
      b = E.createBattle(bomb, party, rng);
      turnWith('smash', {});
      b.fuse.need = 1e9;
      for (let i = 1; i < fuse.turns; i++) turnWith(null, { x: 'guard', y: 'guard' });
      assert(b.intent === fuse.boom, '마지막 턴: 대폭발 예고');
      b.fuse.need = b.fuse.dealt + 150;
      const hpY2 = M('y').hp, hpX2 = M('x').hp;
      turnWith(null, { x: 'skill', y: 'attack' });
      assert(!b.fuse && b.lastTurn.defused && b.lastTurn.monsterMoveKey !== fuse.boom && !Object.keys(b.lastTurn.hits).length && M('y').hp === hpY2 - (b.lastTurn.poison.y || 0) && M('x').hp === hpX2 - (b.lastTurn.poison.x || 0), '대폭발 예고 턴(1턴 남음)에 불을 끄면 대폭발 취소');

      b = E.createBattle(bomb, party, rng);
      turnWith('ember', { x: 'attack', y: 'attack' });
      assert(E.poisonStacks(b, M('x')) === 1 && M('x').poisonStatus.name === '화상' && b.log.join().includes('🔥화상'), '분진 흩날리기: 🔥화상(독 규칙)');

      b = E.createBattle(bomb, party, rng);
      turnWith('smoke', { x: 'attack', y: 'attack' });
      assert(E.isIntentHidden(b) && E.telegraphText(b).includes('연막') && !E.telegraphText(b).includes(bomb.moves[b.intent].telegraph), '연막탄: 다음 예고가 가려짐');
      turnWith(null, { x: 'attack', y: 'attack' });
      assert(!E.isIntentHidden(b), '연막은 한 턴만');
      b = E.createBattle(bomb, party, rng);
      turnWith('smoke', {}); b.intent = fuse.boom;
      assert(!E.isIntentHidden(b), '대폭발 예고는 연막으로 가리지 않음');

      // 카운트다운이 끝나면(대폭발·불끄기) 필살기 7턴 카운트를 새로 세고, 끝난 직후 2턴은 다시 점화하지 않음
      let early = 0, resetBoom = true, resetDefuse = true;
      for (let i = 0; i < 200; i++) {
        b = E.createBattle(bomb, party, Math.random);
        turnWith('smash', {}); b.fuse.need = 1e9;
        while (b.intent !== fuse.boom) { E.resolveTurn(b, Math.random); }
        E.resolveTurn(b, Math.random); // 대폭발
        if (b.sinceSmash > 1) resetBoom = false;
        const k1 = b.intent; E.resolveTurn(b, Math.random); const k2 = b.intent;
        if (k1 === 'smash' || k2 === 'smash') early++;
        b = E.createBattle(bomb, party, Math.random);
        turnWith('smash', {}); b.fuse.need = 1; b.intent = 'attack';
        E.resolveTurn(b, Math.random); // 불끄기
        if (b.fuse || b.sinceSmash > 1 || b.intent === 'smash') resetDefuse = false;
      }
      assert(resetBoom && resetDefuse && early === 0, '카운트다운이 끝나면 필살기 카운트를 새로 세고 바로 다시 점화하지 않음');
    }
  }
  // 17) 재시작 후 이어가기: 저장된 모집·전투, 예전 기록, 기록 없는 메시지 / 전멸 벌칙
  {
    const E = require(path.join(root, 'handlers/레이드/전투.js'));
    const cfg = require(path.join(root, 'config.js'));
    const { ContainerBuilder, TextDisplayBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
    const statePath = path.join(root, 'DB/raid.json');
    const modPath = require.resolve(path.join(root, 'handlers/레이드/index.js'));
    const settle = async () => { for (let i = 0; i < 20; i++) { await new Promise(r => setImmediate(r)); await flushRender(); } };
    // 재시작 흉내: raid.json을 써 두고 레이드 모듈을 새로 불러 스케줄러를 켠다
    const restart = async (active) => {
      fs.writeFileSync(statePath, JSON.stringify({ autoSpawn: false, nextSpawnAt: null, active }));
      delete require.cache[modPath];
      const mod = require(modPath);
      mod.startRaidScheduler(rclient);
      await settle();
      return mod;
    };
    const channels = {};
    const mkChannel = (id, guildId) => {
      const msgs = new Map();
      const ch = {
        id, guildId, name: id, msgs, lastMessageId: null,
        messages: { fetch: async (q) => (typeof q === 'string' ? msgs.get(q) ?? Promise.reject(new Error('없음')) : new Map(msgs)) },
        send: async (p) => mkMsg(ch, 'new' + msgs.size, p),
      };
      channels[id] = ch;
      return ch;
    };
    const mkMsg = (ch, id, p, extra = {}) => {
      const m = {
        id, guildId: ch.guildId, channelId: ch.id, channel: ch, author: { id: 'bot' },
        createdTimestamp: Date.now(), editedTimestamp: null, components: p.components, last: p,
        edit: async (np) => { m.components = np.components; m.last = np; return m; },
        delete: async () => { ch.msgs.delete(id); },
        ...extra,
      };
      ch.msgs.set(id, m);
      ch.lastMessageId = id;
      return m;
    };
    const rclient = { user: { id: 'bot' }, channels: { fetch: async (id) => channels[id] ?? null }, guilds: { cache: new Map() } };
    const textOf = (m) => m.last.components.map(c => c.toJSON?.() ?? c).flatMap(c => (c.type === 17 ? c.components : [c])).filter(c => c.type === 10).map(c => c.content).join('\n');
    const btnsOf = (m) => m.last.components.map(c => c.toJSON?.() ?? c).flatMap(c => (c.type === 17 ? c.components : [c])).filter(c => c.type === 1).flatMap(r => r.components);
    const press = (mod, m, userId, customId) => {
      const it = fakeInteraction(userId, customId);
      it.message = m; it.guildId = m.guildId;
      return mod.handleRaidButton(it).then(() => flushRender()).then(() => it);
    };
    const legacyPayload = (text, customId) => ({ components: [new ContainerBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
      .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(customId).setLabel('x').setStyle(ButtonStyle.Primary)))] });

    // (가) 새 형식으로 저장된 모집(1명 참가)을 이어간다
    const chA = mkChannel('chA', 'gMain');
    const mA = mkMsg(chA, 'mA', legacyPayload('옛 화면', 'raid:role:sword'));
    let mod = await restart({ gMain: { channelId: 'chA', messageId: 'mA', monsterId: 'slime', phase: 'recruit', recruitEndsAt: Date.now() + 20 * 60_000, party: [{ userId: '7', name: '유저7', role: 'sword' }] } });
    assert(mod.isPlaygroundPaused('gMain') && lv.isRaidXpFrozen(), '재시작 후 모집 이어가기: 놀이터·XP 정지 유지');
    assert(/## ⏳ 00:(19|20):\d\d/.test(textOf(mA)) && textOf(mA).includes('파티 1 / 4') && btnsOf(mA).some(b => b.label?.includes('검사 · 유저7')), '같은 메시지에 남은 시간·참가자 그대로');
    await press(mod, mA, '8', 'raid:role:archer');
    assert(textOf(mA).includes('파티 2 / 4') && JSON.parse(fs.readFileSync(statePath, 'utf8')).active.gMain.party.length === 2, '이어간 레이드에 참가 가능 + 참가자 저장');
    await mod.forceEndRaid('gMain'); await flushRender();
    assert(!lv.isRaidXpFrozen() && !JSON.parse(fs.readFileSync(statePath, 'utf8')).active.gMain, '끝나면 기록·XP 정지 정리');

    // (나) 기록이 없어도 놀이터에 남은 예전 모집 메시지(⏳ 00:41:48, 10초 전에 고침)를 찾아 이어간다
    const chP = mkChannel(cfg.PLAYGROUND_CHANNEL_ID, cfg.GUILD_ID);
    const mP = mkMsg(chP, 'mP', legacyPayload('슬라임이 XP 시스템을 망가뜨려\n## ⏳ 00:41:48\n**파티 0 / 4**', 'raid:role:sword'), { editedTimestamp: Date.now() - 10_000 });
    mod = await restart({});
    assert(mod.isPlaygroundPaused(cfg.GUILD_ID) && lv.isRaidXpFrozen(), '기록 없이 남은 레이드 메시지도 찾아서 이어감');
    assert(/## ⏳ 00:41:(3\d|4\d)/.test(textOf(mP)) && textOf(mP).includes('파티 0 / 4'), '예전 화면의 남은 시간으로 마감 시각 복구');
    await press(mod, mP, '9', 'raid:role:healer');
    assert(textOf(mP).includes('파티 1 / 4'), '복구한 예전 모집에 참가 가능');
    await mod.forceEndRaid(cfg.GUILD_ID); await flushRender();

    // (다) 예전 형식 기록인데 전투 중이던 메시지 → 이어갈 수 없어 점검 중단으로 정리
    const chB = mkChannel('chB', 'gMain');
    const mB = mkMsg(chB, 'mB', legacyPayload('## ⚔️ TURN 3 · 행동을 고르세요', 'raid:act:attack'));
    mod = await restart({ gMain: { channelId: 'chB', messageId: 'mB' } });
    assert(!mod.isPlaygroundPaused('gMain') && !lv.isRaidXpFrozen() && textOf(mB).includes('봇 점검'), '예전 버전의 전투 메시지는 점검 중단으로 정리');

    // (다-2) 마지막 턴의 연출을 보여 주던 중에 꺼졌으면(몬스터 HP 0) 켜지자마자 토벌로 마무리
    {
      const { monster: _, ...won } = E.createBattle(E.MONSTERS[0], [{ userId: '6', name: '유저6', role: 'sword' }]);
      won.hp = 0; won.turn = 4; won.members[0].manualActions = 3;
      const chW = mkChannel('chW2', 'gMain'), mW = mkMsg(chW, 'mW2', legacyPayload('## 📜 TURN 3 종료', 'raid:act:attack')), xp = lv.getXp('gMain', '6');
      mod = await restart({ gMain: { channelId: 'chW2', messageId: 'mW2', monsterId: 'slime', phase: 'battle', recruitEndsAt: 0, party: [{ userId: '6', name: '유저6', role: 'sword' }], battle: won, battleStartedAt: Date.now() - 60_000, battleEndsAt: Date.now() + 600_000 } });
      assert(textOf(mW).includes('RAID CLEAR') && !mod.isPlaygroundPaused('gMain') && lv.getXp('gMain', '6') > xp, '마지막 턴 도중 재시작: 바로 토벌 결과와 보상');
    }

    // (라) 저장된 전투를 이어가고, 전멸하면 서버 모든 유저 -50~200 XP(무작위) + 문구
    lv.applyXp('gMain', 'p1', 200); lv.applyXp('gMain', 'p2', 60);
    const before = { p1: lv.getXp('gMain', 'p1'), p2: lv.getXp('gMain', 'p2') };
    const { monster, ...battle } = E.createBattle(E.MONSTERS[0], [{ userId: '5', name: '유저5', role: 'sword' }]);
    battle.members[0].hp = 1; battle.intent = 'sweep';
    const chC = mkChannel('chC', 'gMain');
    const mC = mkMsg(chC, 'mC', legacyPayload('옛 화면', 'raid:act:attack'));
    mod = await restart({ gMain: { channelId: 'chC', messageId: 'mC', monsterId: 'slime', phase: 'battle', recruitEndsAt: 0, party: [{ userId: '5', name: '유저5', role: 'sword' }], battle, battleStartedAt: Date.now() - 60_000, battleEndsAt: Date.now() - 1000 } });
    assert(mod.isPlaygroundPaused('gMain') && textOf(mC).includes('TURN 1 · 행동을 고르세요'), '재시작 후 전투 이어가기(전투 시간이 지났어도 한 턴은 줌)');
    const allBefore = lv.getLeaderboard('gMain', 1e9).map(x => x.xp).filter(xp => xp > 0);
    await press(mod, mC, '5', 'raid:act:attack');
    console.log('--- 전멸 결과 글자 ---\n' + textOf(mC));
    const chNotes = [...chC.msgs.values()].map(m => (m.last ? noteText(m.last) : '')).filter(Boolean);
    assert(!textOf(mC).includes('XP를 잃어') && !textOf(mC).includes('XP 시스템 복구됨'), '전멸 화면 작은 글씨엔 벌칙·복구 문구 없음');
    const amt = Number(chNotes.map(c => c.match(/모든 유저의 [*]{2}([0-9]+) XP[*]{2}를 잃어버렸습니다[.]{3}/)?.[1]).find(Boolean));
    assert(amt >= 50 && amt <= 200 && !chNotes.some(c => c.includes('복구 완료')), `전멸 시 채널 안내: 복구 완료 대신 XP 손실(${amt}, 50~200)`);
    const floorOf = xp => lv.xpForLevelStart(lv.levelFromXp(xp).level); // 차감은 지금 레벨의 시작 XP에서 멈춘다
    assert(lv.getXp('gMain', 'p1') === Math.max(floorOf(before.p1), before.p1 - amt) && lv.getXp('gMain', 'p2') === Math.max(floorOf(before.p2), before.p2 - amt), `전멸하면 서버 모든 유저 -${amt} XP(지금 레벨 시작점 밑으로는 안 내려감)`);
    assert(lv.levelFromXp(lv.getXp('gMain', 'p1')).level === lv.levelFromXp(before.p1).level, `차감으로 레벨이 떨어지지 않음(p1 ${before.p1} → ${lv.getXp('gMain', 'p1')})`);
    { // 안내의 인원·합계는 실제로 깎인 값이어야 한다(레벨 시작점에서 잘린 만큼은 합계에서 빠짐)
      const note = chNotes.find(c => c.includes('잃어버렸습니다')) ?? '';
      const m = note.match(/\n👥 \*\*영향 인원 :\*\* ([\d,]+)명\n📉 \*\*총 차감 XP :\*\* -([\d,]+) XP\n⏱️ \*\*중단 시간 :\*\* \d\d:\d\d~\d\d:\d\d\n-# \(.+\)$/);
      const num = s => Number(s.replace(/,/g, ''));
      const hit = allBefore.filter(xp => xp > floorOf(xp));
      const wantTotal = hit.reduce((s, xp) => s + Math.min(xp - floorOf(xp), amt), 0);
      console.log('--- 전멸 채널 안내 ---\n' + note);
      assert(m && num(m[1]) === hit.length && num(m[2]) === wantTotal, `전멸 안내 합계 N명 · -N XP / 다음 줄에 중단 시간 (실제 깎인 값 ${hit.length}명/${wantTotal})`);
    }
    assert(!lv.isRaidXpFrozen() && !mod.isPlaygroundPaused('gMain'), '전멸 후 XP 정지 해제');

    // (마) ??? 남아 있는 몬스터: 모집 마감 없음 · 대기 XP 차감 없음(알바트리온처럼) · 패배해도 도주 안 함(-200) · 승리 보상(MVP +아이템) · 주말 자동 출현
    {
      const voidM = E.loadMonsters(path.join(root, 'Monster-all')).find(m => m.id === 'void');
      E.HARD_MONSTERS.push(voidM); // 테스트용 Monster 폴더엔 슬라임만 있어 잠깐 등록한다(일반 후보 MONSTERS 에는 주말 확인 뒤에 넣는다)
      { // 주말(금요일 저녁 시간대 ~ 일요일 시간대, 한국 시간) 자동 출현은 고난이도, 그 밖은 일반 몬스터. 새벽(시간대가 넘어가는 때)은 전날 시간대
        const kst = (mo, d, h) => Date.UTC(2026, mo - 1, d, h) - 9 * 3600_000; // 2026-12-17 목 · 18 금 · 19 토 · 20 일 · 21 월
        const pick = mod.pickAutoMonsterId;
        assert([kst(12, 18, 20), kst(12, 19, 3), kst(12, 19, 15), kst(12, 20, 23), kst(12, 21, 2)].every(t => pick(t) === 'void'), '주말 자동 출현(금 저녁 ~ 일 시간대)은 고난이도');
        assert([kst(12, 17, 20), kst(12, 18, 2), kst(12, 21, 20)].every(t => [0, 1, 2, 3, 4, 5].every(() => pick(t) !== 'void')), '평일(목 저녁·목 밤에 이어진 금 새벽·월 저녁) 자동 출현은 일반 몬스터');
      }
      E.MONSTERS.push(voidM);
      const gw = require(path.join(root, 'handlers/게임/아이템.js'));
      const ht = require(path.join(root, 'handlers/게임/아이템.js'));
      const realNow = Date.now;
      const at = (ms, fn) => { Date.now = () => realNow() + ms; return Promise.resolve(fn()).finally(() => { Date.now = realNow; }); };
      try {
        // v1은 Lv.10(시작 4675) 안에서 여유가 1025라 대기·패배 차감이 그대로 다 들어가고,
        // v3은 Lv.10 시작점 바로 위(+25)라 차감이 4675에서 멈춰야 한다(레벨이 떨어지지 않음).
        lv.setXp('gMain', 'v1', 5700); lv.applyXp('gMain', 'v2', 50); lv.setXp('gMain', 'v3', 4700);
        const chV = mkChannel('chV', 'gMain');
        const errV = await mod.forceSpawnRaid({ guildId: 'other', channel: chV, client: rclient }, 'void');
        await settle();
        const raidMsg = () => [...chV.msgs.values()].filter(m => btnsOf(m).some(b => b.custom_id?.startsWith('raid:'))).pop();
        const mV = raidMsg();
        const t0 = mV ? textOf(mV) : '';
        assert(!errV && lv.isRaidXpFrozen(), '??? 출현 → XP 정지');
        assert(t0.includes('⚠️') && t0.includes('지금까지 잃은 XP :** ' + '`-0.0 XP`') && !/## ⏳ \d\d:\d\d:\d\d/.test(t0) && t0.includes('패배 0회') && t0.includes('보상** : +1000 XP') && !t0.includes('MVP는 여기에') && !t0.includes('기다리는 동안'), '??? 모집 화면: 전용 문구 · 잃은 XP · 깨진 시계(남은 시간 없음) · 보상은 +1000 XP · 해킹 툴 1개');
        await runTimers(); await settle();
        assert(mod.getRaidStatus('gMain').active && mod.getRaidStatus('gMain').monsterName === '블랙월 AI', '모집 시간이 지나도 도주하지 않음(마감 타이머 없음)');
        // 대기 차감 없음: 10분 흘러도 아무도 XP가 줄지 않는다
        const v1a = lv.getXp('gMain', 'v1'), v2a = lv.getXp('gMain', 'v2'), v3a = lv.getXp('gMain', 'v3');
        await at(10 * 60_000, async () => { await runTimers(); await settle(); });
        assert(lv.getXp('gMain', 'v1') === v1a && lv.getXp('gMain', 'v2') === v2a && lv.getXp('gMain', 'v3') === v3a, '대기 10분 → XP 차감 없음');
        assert(textOf(raidMsg()).includes('지금까지 잃은 XP :** ' + '`-0.0 XP`'), '대기창 잃은 XP는 그대로 0');
        // 전투 시작(차감 멈춤) → 시간 초과 패배 → 도주하지 않고 다시 모집 + 모든 유저 -200
        await press(mod, raidMsg(), '11', 'raid:role:sword'); await press(mod, raidMsg(), '12', 'raid:role:archer');
        const stV = await press(mod, raidMsg(), '11', 'raid:start'); await settle();
        assert(pText(stV.replied).includes('🔥') && pText(stV.replied).includes('2명이에요') && pText(stV.replied).includes('**4인 난이도**') && pText(stV.replied).includes('마감이 없') && !pText(stV.replied).includes('모집 시간이 남아') && JSON.stringify((stV.replied?.components || []).map(c => c.toJSON?.() ?? c)).includes('2명으로 도전'), '고난이도 바로 시작 확인 창: 전용 문구(4인 난이도 · 마감 없음) · 도전 버튼');
        { const y = fakeInteraction('11', 'raid:solo:yes'); y.guildId = raidMsg().guildId; y.deleteReply = async () => {}; await mod.handleRaidButton(y); await flushRender(); await settle(); } // 2명이라 확인 창 → 시작
        assert(textOf(raidMsg()).includes('TURN 1'), '??? 전투 시작');
        const v1b = lv.getXp('gMain', 'v1'), v2b = lv.getXp('gMain', 'v2');
        await at(25 * 60_000, async () => { await runTimers(); await settle(); });
        // (테스트용 가짜 채널은 새 메시지 id가 겹쳐 레이드 메시지를 덮어쓸 수 있어, 저장된 상태로 확인한다)
        const sv = () => JSON.parse(fs.readFileSync(statePath, 'utf8')).active.gMain;
        assert(mod.getRaidStatus('gMain').active && mod.getRaidStatus('gMain').phase === 'recruit' && sv().phase === 'recruit' && sv().defeatStacks === 1 && sv().party.length === 0 && sv().battle === undefined, '패배해도 도주하지 않고 다시 모집으로(패배 1회, 파티·전투 초기화)');
        assert(lv.getXp('gMain', 'v1') === v1b - 200 && lv.getXp('gMain', 'v2') === Math.max(0, v2b - 200), '패배 1회 → 모든 유저 -200 XP(고정)');
        assert(lv.getXp('gMain', 'v3') === lv.xpForLevelStart(10), '패배 차감도 레벨 시작점에 붙은 유저는 더 깎지 않음(v3 Lv.10 유지)');
        assert(Math.round(sv().lostPerUser) === 200 && lv.isRaidXpFrozen(), '잃은 XP는 패배 -200만, XP 정지는 그대로');
        const notes = [...chV.msgs.values()].map(m => (m.last ? noteText(m.last) : '')).filter(Boolean);
        assert(notes.some(c => c.includes('패배 1회') && c.includes('200 XP') && c.includes('도주하지 않았습니다')), '패배 채널 안내(도주하지 않음)');
        await mod.forceEndRaid('gMain'); await settle();
        assert(!lv.isRaidXpFrozen() && !mod.getRaidStatus('gMain').active, '관리자 종료로 끝낼 수 있음(XP 정지 해제)');
        // 승리 보상: 저장된 전투(보스 HP 1)를 이어서 한 방에 쓰러뜨림
        const before = { v1: lv.getXp('gMain', 'v1'), v2: lv.getXp('gMain', 'v2') };
        const { monster: _m, ...battle } = E.createBattle(voidM, [{ userId: 'v1', name: '유저v1', role: 'sword' }, { userId: 'v2', name: '유저v2', role: 'archer' }]);
        battle.hp = 1; battle.intent = 'analyze';
        const chW = mkChannel('chW', 'gMain');
        const mW = mkMsg(chW, 'mW', legacyPayload('옛 화면', 'raid:act:attack'));
        const modW = await restart({ gMain: { channelId: 'chW', messageId: 'mW', monsterId: 'void', phase: 'battle', recruitEndsAt: null, party: [{ userId: 'v1', name: '유저v1', role: 'sword' }, { userId: 'v2', name: '유저v2', role: 'archer' }], battle, battleStartedAt: Date.now() - 60_000, battleEndsAt: Date.now() + 600_000, waitedMs: 3600_000, lostPerUser: 70, defeatStacks: 0 } });
        assert(modW.isPlaygroundPaused('gMain') && textOf(mW).includes('TURN 1'), '재시작 후 ??? 전투 이어가기');
        await press(modW, mW, 'v1', 'raid:act:attack');
        await press(modW, mW, 'v2', 'raid:act:attack'); // 둘 다 골라야 턴이 진행된다(검사가 먼저 쓰러뜨리면 궁수는 행동하지 않아 보상 없음)
        assert(lv.getXp('gMain', 'v1') === before.v1 && lv.getXp('gMain', 'v2') === before.v2, '토벌 보상: ???의 MVP는 XP 없이 게이트웨이만(일반 파티원은 1000 XP, 직접 행동한 사람만)');
        assert(gw.getGateways('gMain', 'v1') === 1 && gw.getGateways('gMain', 'v2') === 0 && ht.getHackTools('gMain', 'v1') === 0 , 'MVP에게만 블랙월 게이트웨이(MVP는 해킹 툴 대신 게이트웨이)');
        assert(textOf(mW).includes('블랙월 게이트웨이') && !lv.isRaidXpFrozen(), '결과 화면에 아이템 표시 + XP 시스템 복구');
        // 블랙월 게이트웨이 아이템 사용은 개수만큼만(룰렛에서 발동하면 100% 잭팟 — 룰렛 쪽은 상호작용 테스트)
        assert(gw.useGateway('gMain', 'v1') && gw.getGateways('gMain', 'v1') === 0 && !gw.useGateway('gMain', 'v1'), '게이트웨이 아이템 사용은 개수만큼만');
      } finally {
        Date.now = realNow;
        const i = E.MONSTERS.indexOf(voidM); if (i >= 0) E.MONSTERS.splice(i, 1);
      }
    }
  }
  console.log('그림 업로드 횟수:', images.length, '· RSS', Math.round(process.memoryUsage().rss/1048576), 'MB');
})().catch(e => { console.error('테스트 실패', e); process.exitCode = 1; });
