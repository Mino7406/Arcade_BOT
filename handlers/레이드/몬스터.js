// 몬스터.js — 레이드 몬스터 읽기·검증. Monster/<이름>/데이터.json 을 읽고, 그 폴더의 코드(기믹.js·직업.js·아이콘.js·연출)는 필요할 때만 불러온다.
const fs = require('fs');
const path = require('path');
const { ROLE_SETS, ROLES } = require('./규칙');

// ── 몬스터 ──────────────────────────────────────────────────────
// 몬스터 데이터는 프로젝트 맨 위 Monster 폴더에 몬스터 하나당 폴더 하나로 둔다(예: Monster/슬라임/데이터.json).
// 봇이 켜질 때 폴더의 .json을 이름순으로 전부 읽어 출현 후보로 쓰고, 출현할 때 무작위로 고른다.
// 새 몬스터는 슬라임.json을 복사해 고치면 된다 — 파일 안 "_메모"에 각 칸 설명이 있다("_"로 시작하는 키는 무시).
// moves의 키는 몬스터마다 자유롭게 짓는다. 단 attack(기본 공격 — 재생을 못 쓸 때 대신 쓰는 기술)과
// smash(필살기 — 5턴 동안 없으면 반드시, 연속 없음, 첫 턴 없음)는 공통 규칙이 쓰므로 꼭 있어야 한다.
// - target: 'single'(한 명) | 'all'(전원) | 'none'(피해 없음, 효과만) | 'self'(자기 회복)
// - fx: 턴 결과 화면 연출 종류(MOVE_FX). 없으면 기술 키와 같은 이름을 쓴다(슬라임은 키 = 연출).
// - smash.readyPose: 필살기를 예고하는 동안 보여 줄 자세(sprite.poses 키). 없으면 평상시 모습.
// - sprite: 레이드 패널 그림(handlers/레이드/그림.js)에 그릴 픽셀 아트. rows의 각 글자가 palette 색 한 칸('.'은 투명),
//   rageColors는 분노 시 바꿔 칠할 색, poses는 기술별 자세(키는 moves와 같음).
const MONSTER_DIR = path.join(__dirname, '..', '..', 'Monster');
const REQUIRED_MOVES = ['attack', 'smash'];
// 그림(레이드그림.js)이 아는 연출 종류. 새 연출은 레이드그림.js의 monsterFx·hitFx에 그리고 여기에 이름을 더한다.
const MOVE_FX = ['attack', 'sweep', 'charge', 'smash', 'heal', 'spore', 'hypno', 'absorb', 'burst', 'frost', 'icefall',
  'curse', 'wail', 'phase', 'storm', 'dust', 'smoke', 'ignite', 'boom', 'summon', 'peel', 'fart', 'overclock', 'deadeye', 'vuln', 'killnine', 'crash', 'gateway', 'ambush', 'recharge', 'thump', 'chain', 'erode', 'lightning', 'release', 'comet', 'alflame', 'alwater', 'albolt', 'alice', 'aldragon'];
const EFFECTS = ['slow', 'stun', 'shield', 'poison', 'confuse', 'chill', 'fear', 'phase', 'smoke', 'summon', 'stench', 'error', 'vuln', 'doom'];
// stench(악취 — 원숭이 대장 구린 방귀): 맞은 사람(guardBlocks면 방어한 사람 제외)은 effectTurns턴 동안 회복약을 못 쓰고,
//   치유사 스킬 회복량 × effectRate(씻어내지 못함). followUp: 이 기술을 쓴 다음 턴엔 반드시 그 기술(바나나 껍질 → 구린 방귀).
// 부하(minions 블록이 있는 몬스터만 — 원숭이 대장):
//   summon(효과): 부하 count마리를 불러낸다(HP = 몬스터 최대 HP × hpRate). 살아 있는 부하가 있으면 그 기술은 고르지 않는다.
//   부하가 살아 있으면 아군 공격·스킬 피해는 자동으로 첫 번째 살아 있는 부하에게 가고, 넘친 피해는 사라진다.
//   부하는 불려 나온 다음 턴부터 몬스터 기술 뒤에 한 마리씩 minions.attack(한 명, 도발 중이면 수호자)을 한다.
//   아군 행동으로 부하를 다 처치하면 penalty(우울 상태): 다음 턴부터 turns턴 동안 몬스터가 받는 피해 × weakRate, 주는 피해 × dealRate(행동은 그대로).
//   needMinions 기술(부하 합동 필살기)은 부하가 살아 있을 때만 고르고, 살아 있는 부하 한 마리마다 perMinion 피해를 더한다(그 턴 부하는 따로 공격하지 않음).
//   ultimate: 필살기 2 — 필살기 1(smash)을 못 쓸 때 5턴 보장을 대신 채운다. 필살기끼리는 연속으로 나오지 않는다.
// 오류(error — 블랙월 데이터 크래시): 행동이 무작위로 바뀌고 받는 회복량이 50% 감소한다(치유사 스킬로 해제).
// 취약(vuln — 취약점 분석, target none이면 살아 있는 전원): effectTurns턴 동안 받는 몬스터 피해 × effectRate(치유사 스킬로 해제).
// 즉사(doom — kill -9): 다음 턴 아군 행동이 끝난 뒤 effectRate 확률로 HP 0(분노 중 rageRate). 방어한 사람은 안 걸리고(guardBlocks) 치유사 스킬로 해제.
const SUMMON_COOLDOWN = 2; // 부하를 다 잃은 뒤 이만큼은 다시 부르지 않는다(바로 또 불러서 벌칙이 의미 없어지지 않게)
const moveFx = (key, move) => move?.fx || key;

// 고칠 때 자주 틀리는 것만 확인한다. 문제가 있으면 사유 목록, 없으면 빈 배열.
function monsterProblems(m) {
  const problems = [];
  for (const key of ['id', 'name', 'emoji', 'rageName', 'lore']) if (typeof m[key] !== 'string' || !m[key]) problems.push(`${key} 없음`);
  if (!(m.baseHp > 0)) problems.push('baseHp는 0보다 큰 숫자');
  if (m.partyClasses !== undefined && !Object.keys(ROLE_SETS).includes(m.partyClasses)) problems.push(`partyClasses는 ${Object.keys(ROLE_SETS).join('/')} 중 하나`);
  if (m.alat !== undefined) { // 알바트리온식 속성 기믹: 속성과 상관없이 고르는 공격표(alat.attacks)와 에스카톤(smash)
    if (m.partyClasses !== 'elemental') problems.push('alat는 partyClasses가 elemental일 때만');
    const table = m.alat?.attacks;
    if (!table || !Object.keys(table).length) problems.push('alat.attacks 없음');
    else for (const [k, w] of Object.entries(table)) {
      if (!m.moves?.[k]) problems.push(`alat.attacks의 기술 "${k}"가 moves에 없음`);
      if (!(Number.isFinite(w) && w >= 0)) problems.push(`alat.attacks.${k} 가중치는 0 이상 숫자`);
    }
  }
  for (const [key, move] of Object.entries(m.moves ?? {})) if (move.element !== undefined && !(alatOf(m)?.ELEMENTS ?? []).includes(move.element)) problems.push(`moves.${key}.element는 ${(alatOf(m)?.ELEMENTS ?? []).join('/')} 중 하나`);
  if (m.enabled !== undefined && typeof m.enabled !== 'boolean') problems.push('enabled는 true/false');
  if (m.damageRate !== undefined && !(m.damageRate > 0)) problems.push('damageRate는 0보다 큰 숫자');
  if (m.soloDamageRate !== undefined && !(m.soloDamageRate > 0)) problems.push('soloDamageRate는 0보다 큰 숫자');
  if (m.soloRoleRate !== undefined && !(m.soloRoleRate && typeof m.soloRoleRate === 'object' && Object.values(m.soloRoleRate).every(v => v > 0))) problems.push('soloRoleRate는 { 역할: 0보다 큰 숫자 }');
  if (m.partyDamageRate !== undefined && !(m.partyDamageRate && typeof m.partyDamageRate === 'object' && Object.entries(m.partyDamageRate).every(([k, v]) => /^[2-4]$/.test(k) && v > 0))) problems.push('partyDamageRate는 { "2"~"4": 0보다 큰 숫자 }');
  const s = m.sprite;
  if (!Array.isArray(s?.rows) || !s.rows.length || !s.palette) problems.push('sprite.rows/palette 없음');
  else {
    const used = new Set([s.rows, ...Object.values(s.poses ?? {})].flat().join('').replace(/\./g, ''));
    const missing = [...used].filter(ch => !s.palette[ch]);
    if (missing.length) problems.push(`palette에 없는 글자: ${missing.join(' ')}`);
  }
  if (s?.scale !== undefined && !(s.scale >= 0.5 && s.scale <= 1.7)) problems.push('sprite.scale은 0.5~1.7');
  for (const key of REQUIRED_MOVES) if (!m.moves?.[key]) problems.push(`moves.${key} 없음`);
  for (const [key, mv] of Object.entries(m.moves ?? {})) {
    if (mv.readyPose && !s?.poses?.[mv.readyPose]) problems.push(`moves.${key}.readyPose "${mv.readyPose}"가 sprite.poses에 없음`);
  }
  const rate = (v) => typeof v === 'number' && v > 0 && v <= 1; // 0 초과 1 이하 비율
  if (!rate(m.rage?.hpRatio) || !(m.rage?.damageRate > 0)) problems.push('rage.hpRatio(0~1)·rage.damageRate 필요');
  if (m.rage?.afterPoison !== undefined && !m.moves?.[m.rage.afterPoison]) problems.push(`rage.afterPoison "${m.rage.afterPoison}"이 moves에 없음`);
  const int = (v, min) => Number.isInteger(v) && v >= min;
  const named = (st) => !!(st?.name && st?.emoji);
  if (m.chill !== undefined) {
    const c = m.chill;
    if (!int(c?.freezeAt, 2)) problems.push('chill.freezeAt는 2 이상 정수');
    for (const k of ['guardStacks', 'melt']) if (!int(c?.[k], 0)) problems.push(`chill.${k}는 0 이상 정수`);
    if (!named(c?.status) || !named(c?.freezeStatus)) problems.push('chill.status·freezeStatus의 name·emoji 필요');
  }
  if (m.minions !== undefined) {
    const mn = m.minions;
    if (!named(mn)) problems.push('minions.name·emoji 필요');
    if (!int(mn?.count, 1) || mn.count > 3) problems.push('minions.count는 1~3 정수');
    if (!rate(mn?.hpRate)) problems.push('minions.hpRate(0~1) 필요');
    const r = mn?.attack?.damage;
    if (!mn?.attack?.name || !(Array.isArray(r) && r.length === 2 && r[0] >= 0 && r[0] <= r[1])) problems.push('minions.attack.name·damage[최소, 최대] 필요');
    if (!mn?.penalty?.name || !(mn.penalty.weakRate >= 1)) problems.push('minions.penalty.name·weakRate(1 이상) 필요');
    const ms = mn?.sprite;
    if (!Array.isArray(ms?.rows) || !ms.palette) problems.push('minions.sprite.rows/palette 없음');
    else {
      const missing = [...new Set(ms.rows.join('').replace(/\./g, ''))].filter(ch => !ms.palette[ch]);
      if (missing.length) problems.push(`minions.sprite.palette에 없는 글자: ${missing.join(' ')}`);
    }
  }
  if (m.ui?.accent !== undefined && !/^#[0-9a-fA-F]{6}$/.test(m.ui.accent)) problems.push('ui.accent는 "#RRGGBB" 색');
  if (m.raid !== undefined) {
    const rd = m.raid;
    if (rd?.persistent !== undefined && typeof rd.persistent !== 'boolean') problems.push('raid.persistent는 true/false');
    for (const k of ['defeatPenaltyXp', 'clearXp', 'mvpBonusXp']) if (rd?.[k] !== undefined && !(Number.isInteger(rd[k]) && rd[k] >= 0)) problems.push(`raid.${k}는 0 이상 정수`);
    const dr = rd?.drain;
    if (dr !== undefined && !(dr.intervalMs > 0 && dr.minPerMin >= 0 && dr.maxPerMin >= dr.minPerMin && dr.maxPerMin > 0)) problems.push('raid.drain은 intervalMs(0 초과), minPerMin(0 이상), maxPerMin(minPerMin 이상, 0 초과) 필요');
  }
  const TARGETS = ['single', 'all', 'none', 'self'];
  const range = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] >= 0 && v[0] <= v[1];
  for (const [key, move] of Object.entries(m.moves ?? {})) {
    if (typeof move.name !== 'string' || !move.name) problems.push(`moves.${key}.name 없음`);
    if (!MOVE_FX.includes(moveFx(key, move))) problems.push(`moves.${key}.fx는 ${MOVE_FX.join('/')} 중 하나`);
    if (move.effect && !EFFECTS.includes(move.effect)) problems.push(`moves.${key}.effect는 ${EFFECTS.join('/')} 중 하나`);
    if (!TARGETS.includes(move.target)) problems.push(`moves.${key}.target은 single/all/none/self 중 하나`);
    if (typeof move.telegraph !== 'string' || !move.telegraph) problems.push(`moves.${key}.telegraph 없음`);
    if ((move.target === 'single' || move.target === 'all') && !range(move.damage)) problems.push(`moves.${key}.damage는 [최소, 최대] 숫자`);
    if ((move.effect === 'slow' || move.effect === 'shield') && !rate(move.effectRate)) problems.push(`moves.${key}.effectRate(0~1) 필요`);
    if (move.effect === 'slow' && !(Number.isInteger(move.effectTurns) && move.effectTurns >= 1)) problems.push(`moves.${key}.effectTurns(1 이상 정수) 필요`);
    if (['slow', 'stun', 'poison', 'confuse'].includes(move.effect) && !(move.status?.name && move.status?.emoji)) problems.push(`moves.${key}.status.name·emoji 필요`);
    if (move.effect === 'poison') {
      if (!(Number.isInteger(move.effectTurns) && move.effectTurns >= 1)) problems.push(`moves.${key}.effectTurns(1 이상 정수) 필요`);
      if (!(move.tickDamage > 0)) problems.push(`moves.${key}.tickDamage(0보다 큰 숫자) 필요`);
      for (const k of ['stacks', 'maxStacks']) if (move[k] !== undefined && !(Number.isInteger(move[k]) && move[k] >= 1)) problems.push(`moves.${key}.${k}는 1 이상 정수`);
    }
    if (move.effect === 'confuse' && !rate(move.effectRate)) problems.push(`moves.${key}.effectRate(빗나갈 확률 0~1) 필요`);
    if (move.effect === 'poison' || move.effect === 'confuse') {
      if (move.target !== 'single' && move.target !== 'all') problems.push(`moves.${key}: ${move.effect}는 target이 single/all인 기술에만`);
    }
    if (move.effect === 'chill') {
      if (!m.chill) problems.push(`moves.${key}: chill 효과는 몬스터에 chill 블록이 있어야 함`);
      if (move.target !== 'single' && move.target !== 'all') problems.push(`moves.${key}: chill은 target이 single/all인 기술에만`);
      if (!int(move.stacks, 1)) problems.push(`moves.${key}.stacks는 1 이상 정수`);
      if (move.rageStacks !== undefined && !int(move.rageStacks, 1)) problems.push(`moves.${key}.rageStacks는 1 이상 정수`);
    }
    if (move.effect === 'fear' && !named(move.status)) problems.push(`moves.${key}.status.name·emoji 필요`);
    if (move.effect === 'stench' && (!named(move.status) || !int(move.effectTurns, 1) || !rate(move.effectRate))) problems.push(`moves.${key}: stench는 status.name·emoji, effectTurns(1 이상), effectRate(치유사 회복 배율 0~1) 필요`);
    if (move.followUp !== undefined && !m.moves?.[move.followUp]) problems.push(`moves.${key}.followUp "${move.followUp}"이 moves에 없음`);
    if (move.effect === 'error' && (!named(move.status) || !int(move.effectTurns, 1))) problems.push(`moves.${key}: error는 status.name·emoji, effectTurns(1 이상) 필요`);
    if (move.effect === 'vuln' && (!named(move.status) || !int(move.effectTurns, 1) || !(move.effectRate > 1 && move.effectRate <= 3))) problems.push(`moves.${key}: vuln은 status.name·emoji, effectTurns(1 이상), effectRate(1 초과 3 이하) 필요`);
    if (move.also !== undefined && !(Array.isArray(move.also) && move.also.every(e => ['error', 'vuln', 'doom', 'poison'].includes(e.effect) && named(e.status)))) problems.push(`moves.${key}.also는 error/vuln/doom/poison 상태이상 목록(각각 status.name·emoji)`);
    if (move.stackRate !== undefined && !rate(move.stackRate)) problems.push(`moves.${key}.stackRate는 0~1`);
    if (move.effect === 'doom' && (!named(move.status) || !rate(move.effectRate) || (move.rageRate !== undefined && !rate(move.rageRate)))) problems.push(`moves.${key}: doom은 status.name·emoji, effectRate(0~1), rageRate(0~1) 필요`);
    if (move.effect === 'summon' && (!m.minions || move.target !== 'none')) problems.push(`moves.${key}: summon은 target none 기술에만, minions 블록 필요`);
    if (move.needMinions && !m.minions) problems.push(`moves.${key}: needMinions는 minions 블록 필요`);
    if (move.perMinion !== undefined && !range(move.perMinion)) problems.push(`moves.${key}.perMinion은 [최소, 최대] 숫자`);
    if (move.mark && move.target !== 'single') problems.push(`moves.${key}: mark(표식)는 target single 기술에만`);
    if (move.rageTargets !== undefined && !int(move.rageTargets, 1)) problems.push(`moves.${key}.rageTargets는 1 이상 정수`);
    if (move.guardRate !== undefined && !rate(move.guardRate)) problems.push(`moves.${key}.guardRate(0~1) 필요`);
    if (move.fuse !== undefined) {
      const f = move.fuse;
      if (!int(f?.turns, 1) || (f.rageTurns !== undefined && !int(f.rageTurns, 1)) || !rate(f?.need)) problems.push(`moves.${key}.fuse는 turns(1 이상)·need(0~1) 필요`);
      if (m.moves?.[f?.boom]?.target !== 'all') problems.push(`moves.${key}.fuse.boom "${f?.boom}"은 target all 기술이어야 함`);
      if (f?.needByParty !== undefined && (typeof f.needByParty !== 'object' || !Object.entries(f.needByParty).every(([n, v]) => int(Number(n), 1) && rate(v)))) problems.push(`moves.${key}.fuse.needByParty는 { 인원: need(0~1) }`);
    }
    if (move.chillOnHit !== undefined) {
      if (move.effect !== 'shield' || !m.chill || !int(move.chillOnHit, 1)) problems.push(`moves.${key}.chillOnHit은 shield 기술에만, 1 이상 정수, chill 블록 필요`);
    }
    if (move.target === 'self' && (!rate(move.healRate) || !rate(move.useBelowHp))) problems.push(`moves.${key}.healRate·useBelowHp(0~1) 필요`);
    if (move.healPerStack !== undefined && !rate(move.healPerStack)) problems.push(`moves.${key}.healPerStack(0~1) 필요`);
    if (move.buffRate !== undefined && !(move.buffRate > 1 && move.buffRate <= 3)) problems.push(`moves.${key}.buffRate는 1 초과 3 이하(다음 공격 피해 배율)`);
  }
  for (const mode of ['normal', 'rage']) {
    const w = m.intentWeights?.[mode];
    if (!w || !Object.keys(w).length) problems.push(`intentWeights.${mode} 없음`);
    else {
      for (const key of Object.keys(w)) if (!m.moves?.[key]) problems.push(`intentWeights.${mode}에 모르는 기술: ${key}`);
      if (!Object.values(w).every(v => Number.isFinite(v) && v >= 0) || !(Object.values(w).reduce((a, b) => a + b, 0) > 0)) problems.push(`intentWeights.${mode}는 0 이상 숫자, 합이 0보다 커야 함`);
    }
  }
  return problems;
}

// 파일 하나가 깨져도 봇 전체가 멈추지 않게, 그 파일만 빼고 콘솔에 사유를 남긴다.
// 몬스터 하나당 폴더 하나: Monster/<이름>/데이터.json(필수) + 그 몬스터만 쓰는 코드(기믹.js·그림 연출·아이콘 등, 선택).
// 예전처럼 폴더 바로 아래 <이름>.json 파일 하나만 둬도 읽는다(코드 없는 간단한 몬스터·테스트용).
// 읽은 몬스터 id → 그 폴더를 기억해 두었다가 monsterModule(id, '기믹') 처럼 필요할 때만 그 몬스터의 코드를 불러온다
// (그 몬스터가 없는 서버·테스트에서는 코드도 불러오지 않는다). 몬스터 객체 자체는 JSON 그대로라 raid.json 저장에 영향이 없다.
const MONSTER_DIRS = new Map(); // id → 몬스터 폴더(폴더형만)
// 몬스터 폴더의 기믹.js(알바트리온의 속성 순환·에스카톤 등). 그 몬스터가 쓰일 때만 불러온다.
const alatOf = (monster) => monsterModule(monster.id, '기믹');
function loadMonsters(dir = MONSTER_DIR) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
      .map(e => (e.isDirectory() ? { label: e.name, file: path.join(dir, e.name, '데이터.json'), folder: path.join(dir, e.name) }
        : e.name.endsWith('.json') ? { label: e.name, file: path.join(dir, e.name), folder: null } : null))
      .filter(Boolean)
      .sort((x, y) => (x.label < y.label ? -1 : x.label > y.label ? 1 : 0));
  } catch (err) {
    console.error(`👾 몬스터 폴더를 읽지 못함(${dir}) — 레이드가 출현하지 않습니다:`, err.message);
    return [];
  }
  const list = [];
  for (const { label, file, folder } of entries) {
    try {
      if (folder && !fs.existsSync(file)) continue; // 데이터.json 이 없는 폴더는 몬스터가 아님
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const monster = Object.fromEntries(Object.entries(data).filter(([key]) => !key.startsWith('_')));
      if (list.some(m => m.id === monster.id)) throw new Error(`id "${monster.id}"가 다른 몬스터와 겹침`);
      if (folder) MONSTER_DIRS.set(monster.id, folder); // 검증(monsterProblems)이 그 몬스터의 기믹.js 를 읽을 수 있게 먼저 등록
      const jobs = folder ? monsterModule(monster.id, '직업') : null; // 몬스터 전용 직업(알바트리온의 속성 직업 등)
      if (jobs) { Object.assign(ROLES, jobs.ROLES); ROLE_SETS[jobs.SET] = jobs.ORDER; }
      const problems = monsterProblems(monster);
      if (problems.length) { MONSTER_DIRS.delete(monster.id); throw new Error(problems.join(', ')); }
      list.push(monster);
    } catch (err) {
      console.error(`👾 몬스터 ${label}을 건너뜀 — ${err.message}`);
    }
  }
  if (!list.length) console.error('👾 쓸 수 있는 몬스터가 없습니다 — 레이드가 출현하지 않습니다.');
  return list;
}
// 읽은 몬스터 폴더들 중 name 파일이 key 를 내보내면 그 값(예: 속성 직업 아이콘은 Monster/알바트리온/아이콘.js 에 있다). 없으면 null.
function findMonsterExport(name, key) {
  for (const id of MONSTER_DIRS.keys()) { const v = monsterModule(id, name)?.[key]; if (v != null) return v; }
  return null;
}
// 몬스터 폴더 안의 코드 파일(예: '기믹' → Monster/알바트리온/기믹.js)을 불러온다. 없으면 null.
function monsterModule(id, name) {
  const folder = MONSTER_DIRS.get(id);
  if (!folder) return null;
  const file = path.join(folder, name + '.js');
  return fs.existsSync(file) ? require(file) : null;
}
// enabled: false 인 몬스터(아직 공개 전)는 레이드 후보에서 뺀다 — 자동 출현·관리자 선택 모두. 켜려면 몬스터 파일에서 "enabled": false 를 지운다.
// loadMonsters()는 전부 돌려주므로 테스트·시뮬레이션·예시 페이지는 꺼진 몬스터도 loadMonsters()로 볼 수 있다.
const ALL_MONSTERS = loadMonsters(); // 꺼 둔 몬스터 포함(테스트 서버에서만 소환 가능)
// hard: true 인 고난이도 몬스터는 무작위·평일 자동 출현 후보(MONSTERS)에서 빠지고(HARD_MONSTERS), 주말 자동 출현(index.js pickAutoMonsterId)과 관리자 직접 선택으로 나온다. 인원과 상관없이 항상 4인 난이도(규칙.js difficultySize).
const MONSTERS = ALL_MONSTERS.filter(m => m.enabled !== false && !m.hard);
const HARD_MONSTERS = ALL_MONSTERS.filter(m => m.enabled !== false && m.hard);

// 몬스터 데이터에 intentWeights가 없을 때 쓰는 기본 가중치.
const INTENT_WEIGHTS = {
  normal: { attack: 5, sweep: 3, charge: 2, smash: 2 },
  rage:   { attack: 4, sweep: 3, charge: 2, smash: 3 },
};

module.exports = {
  MONSTER_DIR,
  REQUIRED_MOVES,
  MOVE_FX,
  EFFECTS,
  SUMMON_COOLDOWN,
  moveFx,
  monsterProblems,
  MONSTER_DIRS,
  loadMonsters,
  findMonsterExport,
  monsterModule,
  ALL_MONSTERS,
  MONSTERS,
  HARD_MONSTERS,
  INTENT_WEIGHTS,
  alatOf,
};
