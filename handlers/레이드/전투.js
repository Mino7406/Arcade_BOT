// 전투.js — 레이드의 턴 진행(전투 만들기·다음 행동 예고·턴 처리). 수치·직업은 규칙.js, 몬스터 읽기는 몬스터.js,
// 상태 판정은 상태.js 에 있고, 바깥(index.js·그림.js·테스트)은 예전처럼 이 파일 하나만 require 하면 된다(전부 다시 내보냄).
// 디스코드 객체를 전혀 모르는 순수 로직이라, 화면·버튼·타이머(handlers/레이드/index.js)와 떨어져서
// 시뮬레이션으로 밸런스를 따로 돌려볼 수 있다.
//
// 한 턴의 흐름: 살아있는 파티원이 각자 행동을 고른다(못 고르면 자동 공격) → 아군 행동 처리
// → 몬스터가 지난 턴에 예고한 행동 실행 → 다음 행동 예고. 몬스터 HP가 절반 밑이면 분노해 더 세진다.

const fs = require('fs');
const path = require('path');
const { PLAYER_MAX_HP, POTIONS_PER_BATTLE, POTION_HEAL, GUARD_DAMAGE_RATE, TAUNT_DAMAGE_RATE, TAUNT_REFLECT, HEALER_HEAL, monsterDamageRate, difficultySize, PARTY_BASE_SIZE, SMALL_PARTY_HP_RATE, HP_MIN_PARTY, ROLES, ROLE_ORDER, ROLE_SETS, rolesOfMonster, roleTitle, FROST_RATE, ACTIONS } = require('./규칙');
const { MOVE_FX, SUMMON_COOLDOWN, moveFx, monsterProblems, loadMonsters, findMonsterExport, monsterModule, ALL_MONSTERS, MONSTERS, HARD_MONSTERS, INTENT_WEIGHTS, alatOf } = require('./몬스터');
const { getMember, aliveMembers, isStunned, slowTurnsLeft, isShielded, isPowered, poisonTurnsLeft, poisonStacks, poisonDamage, isConfused, isFeared, isPhased, isErrored, errorTurnsLeft, isVulnerable, vulnTurnsLeft, applyDigital, isDoomed, isStenched, stenchTurnsLeft, minionsAlive, isWeak, weakTurnsLeft, isIntentHidden, isWarnIntent, telegraphText, objectJosa, assignMarks, markTargets, partyPoisonStacks, chillStacks, partyChillStacks } = require('./상태');

function randInt([min, max], rng) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function pickWeighted(weights, rng) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (const [key, w] of Object.entries(weights)) {
    if ((r -= w) < 0) return key;
  }
  return Object.keys(weights)[0];
}

// ── 위장·습격(흉성 같은 조커 몬스터: monster.ambush) ─────────────────────────────
// 모집·전투 앞부분은 일반 몬스터(위장)로 싸우다가 ambush.minTurn~maxTurn 턴째에 하늘에서 진짜 몬스터(boss)가 떨어진다.
// 위장 몬스터는 사라지고 boss 가 HP 를 가득 채워 나온다(앞 싸움은 준비 단계). 착지 다음 턴은 쉬는 턴(recharge — 용뢰를 모으는 중).
// battle.ambush 에는 저장해도 가벼운 값만 둔다: { bossId, turn, phase: 'pending' | 'forced' | 'landed', rested }.
const ambushBoss = (battle) => ALL_MONSTERS.find(m => m.id === battle.ambush?.bossId);
// 위장 몬스터가 습격 기술(boss.ambush.move)을 쓸 수 있게 기술 목록에만 끼운다(복사본 — 원본은 그대로)
const withAmbushMove = (base, boss) => ({ ...base, moves: { ...base.moves, ambush: boss.ambush.move } });
// 재시작 뒤 저장된 전투에 몬스터를 다시 붙인다(위장 중이면 습격 기술을 끼운 복사본, 착지 뒤면 boss).
function rebindAmbush(battle, baseMonster) {
  const boss = ambushBoss(battle);
  if (!boss) return baseMonster;
  return battle.ambush.phase === 'landed' ? boss : withAmbushMove(baseMonster, boss);
}
function calcMaxHp(monster, weight, smallRate) { return Math.max(500, Math.round((monster.baseHp * weight * smallRate) / PARTY_BASE_SIZE / 10) * 10); }

const SMASH_PITY_TURNS = 5; // 이만큼 큰 한 방(smash)이 없었으면 다음엔 반드시 예고 — 짧은 판에서도 필살기를 보게
function pickNextIntent(battle, rng) {
  if (battle.alat) return alatOf(battle.monster).pickIntent(battle.alat, battle.monster, rng); // 속성 순환·에스카톤 몬스터는 자기 규칙만 쓴다
  // 습격: 정해 둔 턴이 되면 예고(위장 중이었던 몬스터가 쓰는 기술), 착지 다음 턴은 쉬는 턴(boss.moves.recharge)
  const am = battle.ambush;
  if (am && am.phase === 'pending' && battle.turn + 1 >= am.turn) return 'ambush';
  if (am && am.phase === 'landed' && !am.rested && battle.monster.moves.recharge) { am.rested = true; return 'recharge'; }
  // 큰 기술 뒤 쉬는 턴(monster.restAfter — 흉성: 필살 혜성 낙하 뒤 돌덩이가 되어 용뢰를 모은다)
  const ra = battle.monster.restAfter;
  if (ra && battle.lastTurn?.monsterMoveKey === ra && battle.monster.moves.recharge) return 'recharge';
  battle.sinceSmash = (battle.sinceSmash || 0) + 1;
  // 분노 연계(rage.afterPoison): 분노 중 이번 턴에 독을 걸었으면 다음 행동은 반드시 그 기술(독버섯: 독기 흡수).
  // 필살기 보장(5턴)보다 먼저 — 필살기는 그다음 턴으로 밀린다.
  const combo = battle.rage && battle.monster.rage?.afterPoison;
  if (combo && battle.monster.moves[combo] && Object.values(battle.lastTurn?.effects ?? {}).includes('poison')) return combo;
  // 점화 카운트다운(꼬마 폭탄): 마지막 턴엔 대폭발, 그 전엔 점화를 다시 고르지 않는다(필살기 보장도 쉼)
  // 연계(followUp): 방금 쓴 기술에 이어지는 기술이 있으면 다음은 반드시 그것(원숭이 대장: 바나나 껍질 → 구린 방귀)
  const follow = battle.monster.moves[battle.lastTurn?.monsterMoveKey]?.followUp;
  if (follow && battle.monster.moves[follow]) return follow;
  const fz = battle.fuse;
  if (fz && battle.turn + 1 >= fz.until && battle.monster.moves[fz.boom]) return fz.boom;
  // 부하 몬스터: 필살기 1(smash = 부하 부르기)을 못 쓰는 때(부하가 살아 있음)는 필살기 2(ultimate — 부하 합동 필살기)로 보장한다
  const usable = (key) => {
    const mv = battle.monster.moves[key];
    if (!mv) return false;
    if (mv.effect === 'summon' && (minionsAlive(battle).length || (battle.turn + 1) - (battle.minionsLostTurn ?? -99) <= SUMMON_COOLDOWN)) return false;
    if (mv.needMinions && !minionsAlive(battle).length) return false;
    return true;
  };
  if (!fz && battle.sinceSmash >= SMASH_PITY_TURNS && battle.monster.moves.smash && battle.intent !== 'smash') {
    const ult = usable('smash') ? 'smash' : Object.keys(battle.monster.moves).find(k => battle.monster.moves[k].ultimate && usable(k) && k !== battle.intent);
    if (ult) { battle.sinceSmash = 0; return ult; }
  }
  const weights = battle.monster.intentWeights || INTENT_WEIGHTS;
  let pool = battle.rage ? weights.rage : weights.normal;
  if (battle.monster.id === 'void') {
    // 블랙월은 파티 상태와 직전 오버클록에 맞춰 기존 기술의 선택 확률을 조정한다.
    pool = { ...pool };
    const alive = aliveMembers(battle);
    const half = Math.ceil(alive.length / 2);
    const errored = alive.filter(m => isErrored(battle, m)).length;
    const vulnerable = alive.filter(m => isVulnerable(battle, m)).length;
    const hurt = alive.filter(m => m.hp <= PLAYER_MAX_HP * 0.65).length;
    const doomed = alive.some(m => (m.doomTurn ?? 0) > battle.turn);

    // 취약을 이미 걸어 둔 동안엔 분석을 반복하지 않는다. 취약이 비면 다시 분석 기회를 노린다.
    pool.analyze *= vulnerable >= half ? 0 : 1.8;
    // 회복이 필요한 파티에 오류를 걸고, 절반 이상이 이미 오류면 데이터 크래시를 아낀다.
    pool.attack *= errored >= half ? 0.2 : hurt ? 1.8 : 1;
    // 오버클록 뒤에는 바로 재충전하지 않고 기존 공격 기술로 강화 효과를 사용한다.
    if (battle.powerRate > 1) {
      pool.overclock = 0;
      pool.attack *= 0.6;
      pool.deadeye *= 1.8;
      pool.killnine *= 1.4;
      pool.smash *= 1.5;
    }
    // 낮은 체력의 표적이 있고 즉사 판정이 대기 중이지 않으면 kill -9를 더 노린다.
    if (!doomed && alive.some(m => m.hp <= PLAYER_MAX_HP * 0.45)) pool.killnine *= 1.8;
  }
  // 부하 부르기(summon)는 부하가 살아 있거나 다 잃은 지 얼마 안 됐으면, 합동 기술(needMinions)은 부하가 없으면 고르지 않는다
  if (battle.monster.minions) {
    const allowed = Object.fromEntries(Object.entries(pool).filter(([key]) => usable(key)));
    if (Object.values(allowed).some(w => w > 0)) pool = allowed;
  }
  // 카운트다운 중, 또는 카운트다운이 막 끝난 뒤 2턴(필살기 카운트 sinceSmash가 새로 시작됨)은 점화를 고르지 않는다 —
  // 대폭발 바로 다음 턴에 또 점화해서 쉴 틈이 없던 문제(최종 검토)
  const justEnded = battle.monster.moves.smash?.fuse && battle.sinceSmash <= 2 && battle.fuseEnded;
  if (fz || justEnded) {
    const withoutSmash = Object.fromEntries(Object.entries(pool).filter(([key]) => key !== 'smash'));
    if (Object.values(withoutSmash).some(w => w > 0)) pool = withoutSmash;
  }
  // 독기 흡수(healPerStack)는 파티에 독이 하나도 없으면 고르지 않는다 — 그 기술을 빼고 나머지 비중으로 다시 고른다
  if (partyPoisonStacks(battle) === 0) {
    const withoutAbsorb = Object.fromEntries(Object.entries(pool).filter(([key]) => !battle.monster.moves[key]?.healPerStack));
    if (Object.values(withoutAbsorb).some(w => w > 0)) pool = withoutAbsorb;
  }
  // 회복 기술(target self — 재생·독기 흡수)은 두 턴 연속 쓰지 않는다(슬라임이 재생을 3연속 쓴 일이 있어 사용자 결정)
  if (battle.monster.moves[battle.intent]?.target === 'self') {
    const withoutHeal = Object.fromEntries(Object.entries(pool).filter(([key]) => battle.monster.moves[key]?.target !== 'self'));
    if (Object.values(withoutHeal).some(w => w > 0)) pool = withoutHeal;
  }
  let next = pickWeighted(pool, rng);
  // 재생은 HP가 useBelowHp 이하일 때만, 그보다 많으면 대신 공격
  const nextMove = battle.monster.moves[next];
  if (nextMove?.target === 'self' && battle.hp > battle.maxHp * nextMove.useBelowHp) next = 'attack';
  const isUlt = (k) => k === 'smash' || battle.monster.moves[k]?.ultimate;
  if (isUlt(next) && isUlt(battle.intent)) next = 'attack'; // 필살기(1·2) 두 번 연속은 없게
  if (isUlt(next)) battle.sinceSmash = 0;
  return next;
}

// party: [{ userId, name, role }]
// minParty: HP를 맞출 최소 인원(기본 HP_MIN_PARTY = 1, 실제 인원대로). 시뮬·테스트에서 인원을 고정할 때만 넘긴다.
function createBattle(monster, party, rng = Math.random, { minParty = HP_MIN_PARTY, boss = null } = {}) {
  const counted = Math.max(party.length, minParty, difficultySize(monster, 0)); // 고난이도는 항상 4인 기준 HP
  const weight = party.reduce((sum, p) => sum + ROLES[p.role].hpWeight, 0) + (counted - party.length) * 1.0;
  // 혼자면 역할별 1인 HP 보정(ROLES[역할].solo.hpRate)을 더 곱한다 — 공격이 약한 수호자·치유사도 비슷한 턴에 끝나게.
  const soloHpRate = party.length === 1 && counted === 1 ? (ROLES[party[0].role]?.solo?.hpRate ?? 1) : 1;
  const smallPartyRate = (SMALL_PARTY_HP_RATE[counted] ?? 1) * soloHpRate;
  const maxHp = calcMaxHp(monster, weight, smallPartyRate);
  const battle = {
    monster,
    roleOrder: rolesOfMonster(monster),
    hpWeight: weight, hpSmallRate: smallPartyRate, // 습격으로 boss 가 나올 때 HP 를 같은 식으로 구하려고 남긴다
    maxHp,
    hp: maxHp,
    rage: false,
    turn: 1,
    intent: null,
    shieldTurn: 0,   // 이 턴 동안 몬스터 보호막(받는 피해 감소)
    shieldRate: 1,   // 보호막 중 몬스터가 받는 피해 배율(보호막 기술의 effectRate)
    powerRate: 0,    // 공격력 증가(buffRate 기술): 다음 피해 기술 1회의 피해 배율(0이면 없음)
    shieldChill: 0,  // 보호막 턴에 몬스터를 때린 사람에게 쌓을 냉기(chillOnHit, 0이면 없음)
    marks: [],       // 표식 대상 userId(예고할 때 정함 — 유령 영혼 사냥)
    phaseTurn: 0,    // 이 턴 동안 투명화(일반 공격 빗나감)
    hiddenTurn: 0,   // 이 턴 동안 다음 행동 예고가 연막으로 가려짐
    fuse: null,      // 점화 카운트다운 { until, need, dealt, boom }(꼬마 폭탄)
    minions: [],     // 부하 [{ hp, maxHp, born }](원숭이 대장 — born: 불려 나온 턴, 그다음 턴부터 공격)
    weakUntil: 0,    // 이 턴까지 체면 구김(부하를 다 잃음 — 받는 피해 × weakRate)
    weakRate: 1,
    weakDealRate: 1, // 우울 상태 중 몬스터가 주는 피해 배율
    incoming: 0,     // 몬스터가 파티에게 날린 피해 합(방어·도발로 줄이기 전) — 기여도용
    log: [],
    members: party.map(p => ({
      userId: p.userId,
      name: p.name,
      role: p.role,
      hp: PLAYER_MAX_HP,
      cooldown: 0,
      potions: POTIONS_PER_BATTLE,
      choice: null,
      damage: 0,
      healing: 0,
      support: 0,    // 치유사 스킬로 아군을 회복한 양(회복약 자기 회복은 빼고) — 기여도용
      revives: 0,    // 치유사 스킬로 일으킨 아군 수 — 기여도용
      protected: 0,  // 수호자가 도발로 아군 대신 맞아 준 공격의 원래 피해 — 기여도용
      blocked: 0,    // 방어로 줄인 피해 + 도발로 대신 맞아 준 공격의 원래 피해 — 종료 화면 '방어' 칸
      manualActions: 0,
      slowUntil: 0,  // 이 턴까지 점액
      slowRate: 1,   // 점액 중 주는 피해 배율(점액 기술의 effectRate)
      slowStatus: null, // 걸린 slow 상태이상의 이름·이모지(기술의 status, 예: 💧점액)
      stunTurn: 0,   // 이 턴에 기절(행동 불가)
      stunStatus: null, // 걸린 stun 상태이상의 이름·이모지(예: 💫기절)
      poisonStacks: 0,  // 독 중첩
      poisonUntil: 0,   // 이 턴까지 독 피해
      poisonTick: 0,    // 중첩 하나당 턴마다 받는 피해(인원별 배율 적용 전, 독 기술의 tickDamage)
      poisonStatus: null, // 걸린 poison 상태이상의 이름·이모지(예: ☠️독)
      confuseTurn: 0,   // 이 턴에 환각(행동이 빗나갈 수 있음)
      confuseRate: 0,   // 빗나갈 확률
      confuseStatus: null, // 걸린 confuse 상태이상의 이름·이모지(예: 🌀환각)
      chillStacks: 0,   // 냉기 중첩(chill 블록이 있는 몬스터만)
      fearTurn: 0,      // 이 턴에 공포(스킬 못 씀)
      fearStatus: null, // 걸린 fear 상태이상의 이름·이모지(예: 😱공포)
      stenchUntil: 0,   // 이 턴까지 악취(회복약 못 씀, 치유사 회복 감소)
      stenchRate: 1,    // 악취 중 치유사 스킬 회복 배율
      stenchStatus: null,
      errorUntil: 0,    // 이 턴까지 오류(행동이 무작위로 바뀜)
      errorStatus: null,
      vulnUntil: 0,     // 이 턴까지 취약(받는 피해 증가)
      vulnRate: 1,
      vulnStatus: null,
      doomStacks: 0,    // 즉사 중첩(연속으로 또 걸린 횟수 — 확률이 stackRate 씩 오름)
      doomSurvivedTurn: 0, // 즉사 판정을 넘긴 턴(그 턴에 또 걸려야 중첩)
      doomTurn: 0,      // 이 턴에 즉사 판정
      doomRate: 0,
      doomStatus: null,
    })),
  };
  if (boss?.ambush) { // 위장: 이 판은 monster 로 싸우다 boss 가 습격한다
    const { minTurn, maxTurn } = boss.ambush;
    battle.ambush = { bossId: boss.id, turn: minTurn + Math.floor(rng() * (maxTurn - minTurn + 1)), phase: 'pending', rested: false };
    battle.monster = withAmbushMove(monster, boss);
  }
  if (monster.alat) battle.alat = alatOf(monster).initState(rng);
  battle.intent = pickNextIntent(battle, rng);
  if (battle.intent === 'smash') battle.intent = 'attack'; // 첫 턴부터 필살기는 없게(시작하자마자 전원 기절 방지)
  assignMarks(battle, rng);
  return battle;
}

// 기여도(MVP를 고르는 점수). 피해만 보면 딜러만 MVP가 돼서, 치유사의 회복·부활과 수호자가 도발로 대신 맞아 준
// 피해를 피해와 같은 단위로 바꿔 더한다. 회복·막아 준 피해는 몬스터가 세게 때릴수록(인원별 몬스터 피해 배율)
// 커지므로 그 배율로 나누고, 회복은 인원이 적을수록 작게 나와서 (4 ÷ 인원)의 네제곱근만큼 보정했다.
// 가중치는 시뮬레이션(보통 플레이)으로 맞춘 값 — 목표는 4인에서 네 역할이 25%씩:
// 4인 검사 24%·궁수 25%·수호자 25%·치유사 26%, 3인 구성은 역할마다 26~38%, 딜러+치유사 2인은 약 69:31.
const CONTRIB_HEAL = 9.75;   // 아군 회복 + 부활 × CONTRIB_REVIVE 에 곱함
const CONTRIB_REVIVE = 25;   // 부활 1번을 회복 몇으로 칠지(부활로 채운 HP 25와 별도로 더함)
const CONTRIB_PROTECT = 39;  // 막아 준 피해에 곱함
function contribution(battle, m) {
  const n = battle.members.length;
  const rate = monsterDamageRate(battle); // 몬스터가 세면 막고 치료한 양도 늘어나므로 그만큼 나눠 몫을 맞춘다
  const heal = CONTRIB_HEAL * (m.support + m.revives * CONTRIB_REVIVE) * Math.pow(PARTY_BASE_SIZE / n, 0.25);
  return m.damage + (heal + CONTRIB_PROTECT * m.protected) / rate;
}
// 피해 배율 → 줄어드는 퍼센트(0.75 → 25). 화면 문구용.
function minusPct(rate) { return Math.round((1 - rate) * 100); }
// 몬스터가 가진 기술 중 이 효과(slow·shield·stun)나 대상(self)을 가진 첫 기술. 도움말 문구용.
function findMove(monster, { effect, target }) {
  return Object.values(monster?.moves ?? {}).find(mv => (effect ? mv.effect === effect : mv.target === target)) || null;
}

// 이 행동을 지금 고를 수 있는지. 안 되면 사유 문구, 되면 null.
function checkChoice(battle, userId, action) {
  const m = getMember(battle, userId);
  if (!m) return '이번 토벌 파티원만 행동할 수 있어요.';
  if (m.hp <= 0) return '쓰러진 상태라 행동할 수 없어요. 치유사의 부활을 기다리세요!';
  if (isStunned(battle, m)) return `${m.stunStatus.emoji} ${m.stunStatus.name} 상태라 이번 턴엔 움직일 수 없어요.`;
  if (!ACTIONS[action]) return '알 수 없는 행동이에요.';
  if (action === 'skill' && isFeared(battle, m)) return `${m.fearStatus.emoji} ${m.fearStatus.name} 상태라 이번 턴엔 스킬을 쓸 수 없어요.`;
  if (action === 'skill' && m.cooldown > 0) return `스킬은 ${m.cooldown}턴 뒤에 다시 쓸 수 있어요.`;
  if (action === 'potion' && isStenched(battle, m)) return `${m.stenchStatus.emoji} ${m.stenchStatus.name} 때문에 회복약을 쓸 수 없어요.`;
  if (action === 'potion' && m.potions <= 0) return '회복약을 다 썼어요.';
  // HP가 가득해도 독에 걸렸으면 해독하려고 마실 수 있다
  if (action === 'potion' && m.hp >= PLAYER_MAX_HP && !poisonStacks(battle, m) && !chillStacks(battle, m)) return '이미 HP가 가득 차 있어요.';
  return null;
}

function choose(battle, userId, action) {
  getMember(battle, userId).choice = action;
}

// 기절한 사람은 고를 수 없으니 빼고 센다(모두 기절이면 바로 true).
function allChosen(battle) {
  return aliveMembers(battle).every(m => m.choice || isStunned(battle, m));
}

function heal(battle, member, amount) {
  const before = member.hp;
  const received = isErrored(battle, member) ? Math.round(amount * 0.5) : amount;
  member.hp = Math.min(PLAYER_MAX_HP, member.hp + received);
  return member.hp - before;
}

// 한 턴을 처리한다. battle.log를 이번 턴 기록으로 바꾸고 결과를 돌려준다:
// 'clear'(토벌) | 'wipe'(전멸) | null(계속).
// battle.lastTurn에는 같은 내용을 그림용 데이터로 남긴다(카드 위 행동 말풍선·받은 피해 숫자 등):
//   { turn, acts: { userId: { label, value, crit, heal, auto } }, hits: { userId: 피해 }, effects: { userId: 'slow'|'stun' },
//     monsterDamage, monsterMove, monsterMoveKey, shielded(이번 턴 보호막으로 피해가 줄었는지),
//     steps: 파티원이 한 명 행동할 때마다의 모습, mid: 독·즉사까지 끝난 뒤(몬스터가 움직이기 직전) 파티원 HP — 움직이는 그림(턴연출.js)이 차례대로 보여 줄 때 쓴다 }
// 위장 몬스터가 습격 전에 쓰러지려 하면 HP 1로 붙들고 곧바로 습격을 예고 없이 쓴다. 이미 가로챘으면(forced) 계속 붙든다. 가로챘으면 true.
function interceptDisguiseDeath(battle, last, log) {
  const am = battle.ambush;
  if (!am || (am.phase !== 'pending' && am.phase !== 'forced')) return false;
  battle.hp = 1;
  if (am.phase === 'pending') {
    am.phase = 'forced';
    battle.intent = 'ambush';
    last.ambushForced = true;
    log.push(`💥 **${battle.monster.name}**을(를) 쓰러뜨렸다…고 생각한 순간, 하늘이 갈라진다!`);
  }
  return true;
}
function landAmbush(battle, last, log) {
  const boss = ambushBoss(battle);
  if (!boss) return;
  last.ambushLanded = true;
  last.disguiseName = battle.monster.name;
  last.disguiseHp = battle.hp; last.disguiseMaxHp = battle.maxHp; // 연기에 덮인 첫 화면의 이름·HP 바용
  battle.ambush.phase = 'landed';
  battle.monster = boss;
  battle.maxHp = calcMaxHp(boss, battle.hpWeight, battle.hpSmallRate);
  battle.hp = battle.maxHp;
  Object.assign(battle, { rage: false, shieldTurn: 0, shieldRate: 1, powerRate: 0, shieldChill: 0, marks: [], phaseTurn: 0, hiddenTurn: 0, fuse: null, minions: [], weakUntil: 0, weakRate: 1, weakDealRate: 1, sinceSmash: 0, fuseEnded: false });
  log.push(`☄️ 하늘에서 떨어진 것은 **${boss.name}**이었다! **${last.disguiseName}**은(는) 어디론가 사라졌다…`);
}

function resolveTurn(battle, rng = Math.random) {
  const log = [];
  const last = { turn: battle.turn, acts: {}, hits: {}, effects: {}, poison: {}, monsterDamage: 0, monsterMove: null, shielded: isShielded(battle), steps: [] };
  battle.lastTurn = last;
  const note = (m) => last.steps.push({ by: m.userId, act: last.acts[m.userId], hp: Math.max(0, battle.hp), members: battle.members.map(x => x.hp), minions: (battle.minions ?? []).map(x => x.hp), ...(battle.alat ? { gauge: battle.alat.gauge } : {}) });
  const ordered = (battle.roleOrder ?? ROLE_ORDER).map(r => battle.members.find(m => m.role === r)).filter(Boolean);
  const acting = ordered.filter(m => m.hp > 0);
  // 냉기(chill 블록이 있는 몬스터만): 행동하는 즉시 늘거나 줄고, 빙결은 아군 행동 뒤·몬스터 기술 뒤에 판정한다
  const chill = battle.monster.chill;
  const addChill = (m, n) => { if (chill) m.chillStacks = Math.max(0, (m.chillStacks || 0) + n); };
  const melt = -(chill?.melt ?? 0);
  // 몬스터를 때린 행동: 보통은 녹고, 얼음 갑옷(보호막 + chillOnHit) 턴이면 오히려 냉기가 쌓인다
  const hitChill = () => (last.shielded && battle.shieldChill ? battle.shieldChill : melt);
  const freezeCheck = () => {
    if (!chill) return;
    for (const m of ordered) {
      if (m.hp <= 0) { m.chillStacks = 0; continue; }
      if ((m.chillStacks || 0) < chill.freezeAt) continue;
      m.chillStacks = 0;
      if (m.stunTurn === battle.turn + 1) continue; // 이미 다음 턴 행동 불가(같은 턴 필살기 기절 등)
      m.stunTurn = battle.turn + 1;
      m.stunStatus = chill.freezeStatus;
      last.effects[m.userId] = 'freeze';
      log.push(`${chill.freezeStatus.emoji} **${m.name}** ${chill.freezeStatus.name}! 다음 턴 행동 불가`);
    }
  };
  // 파티가 몬스터에게 주는 피해: 점액(본인)·보호막(몬스터) 보정
  const dealt = (m, dmg) => {
    if (slowTurnsLeft(battle, m) > 0) dmg *= m.slowRate;
    if (last.shielded) dmg *= battle.shieldRate;
    if (isWeak(battle)) dmg *= battle.weakRate ?? 1; // 체면 구김(부하를 다 잃음)
    return Math.max(1, Math.round(dmg));
  };
  // 아군 피해가 들어가는 곳: 부하가 살아 있으면 첫 번째 살아 있는 부하(넘친 피해는 사라짐), 아니면 몬스터.
  // 실제로 들어간 피해를 돌려준다(기여도·화면 숫자).
  const hadMinions = minionsAlive(battle).length > 0;
  last.minionHits = {};   // 부하 칸 번호 → 이번 턴 받은 피해
  const untouchable = !!battle.monster.moves[battle.intent]?.untouchable; // 필살 혜성 낙하 준비 중(공중)엔 어떤 공격도 닿지 않는다
  const land = (dmg) => {
    if (untouchable) return { dmg: 0, minion: false };
    const i = (battle.minions ?? []).findIndex(x => x.hp > 0);
    if (i < 0) { battle.hp -= dmg; last.monsterDamage += dmg; return { dmg, minion: false }; }
    const mn = battle.minions[i];
    const d = Math.min(dmg, mn.hp);
    mn.hp -= d;
    last.minionHits[i] = (last.minionHits[i] || 0) + d;
    return { dmg: d, minion: true };
  };
  const minionTag = (hitMinion) => (hitMinion ? ` (${battle.monster.minions.emoji}${battle.monster.minions.name})` : '');
  if (last.shielded) log.push(`🛡️ **${battle.monster.name}**의 몸이 단단해 ${battle.shieldRate === 0.5 ? '피해가 절반만 들어간다' : `주는 피해 -${minusPct(battle.shieldRate)}%`}!`);

  // 1) 아군 행동
  let taunter = null;
  let reflectRaw = 0; // 도발한 수호자가 이번 턴 맞은 원래 피해 합(반격용)
  for (const m of acting) {
    const role = ROLES[m.role];
    if (isStunned(battle, m)) {
      m.choice = null;
      m.guarding = false;
      last.acts[m.userId] = { label: m.stunStatus.name };
      log.push(`${role.emoji} **${m.name}** ${m.stunStatus.emoji}${m.stunStatus.name} 상태라 움직이지 못했다`);
      note(m);
      continue;
    }
    const auto = !m.choice;
    // 공포 중 스킬은 고를 수 없다(checkChoice) — 혹시 들어오면 공격으로
    let action = (m.choice === 'skill' && isFeared(battle, m) ? 'attack' : m.choice) || 'attack';
    if (!auto) m.manualActions++;
    // 오류: 고른 행동이 무작위 다른 행동으로 바뀐다(쓸 수 없는 행동은 후보에서 뺀다)
    let errored = false;
    if (isErrored(battle, m)) {
      const pool = ['attack', 'guard'];
      if (m.cooldown <= 0 && !isFeared(battle, m)) pool.push('skill');
      if (m.potions > 0 && m.hp < PLAYER_MAX_HP) pool.push('potion');
      const others = pool.filter(a => a !== action);
      if (others.length) {
        const before = action;
        action = others[Math.floor(rng() * others.length)];
        errored = true;
        log.push(`${m.errorStatus.emoji} **${m.name}** ${m.errorStatus.name}로 행동이 바뀌었다 (${ACTIONS[before].name} → ${ACTIONS[action].name})`);
      }
    }
    m.guarding = action === 'guard';
    const tag = (auto ? ' *(자동)*' : '') + (errored ? ` *(${m.errorStatus.emoji}${m.errorStatus.name}로 바뀜)*` : '');
    // 환각: 방어가 아닌 행동은 확률로 빗나간다(회복약·쿨타임은 쓰지 않음)
    if (action !== 'guard' && isConfused(battle, m) && rng() < m.confuseRate) {
      m.guarding = false;
      last.acts[m.userId] = { label: '헛손질', auto };
      log.push(`${role.emoji} **${m.name}** ${m.confuseStatus.emoji}${m.confuseStatus.name} 때문에 헛손질했다${tag}`);
      note(m);
      continue;
    }

    if (action === 'attack' && isPhased(battle)) {
      // 투명화(유령): 일반 공격은 빗나간다(스킬은 맞음)
      last.acts[m.userId] = { label: '빗나감', auto };
      log.push(`${role.emoji} **${m.name}** 공격${tag} → 투명한 몸을 그대로 빗나갔다`);
    } else if (action === 'attack') {
      let dmg = randInt(role.attack, rng);
      const crit = role.critChance && rng() < role.critChance;
      if (crit) dmg *= role.critMultiplier;
      const hitRes = land(dealt(m, dmg));
      dmg = hitRes.dmg;
      m.damage += dmg;
      addChill(m, hitChill());
      last.acts[m.userId] = { label: '공격', value: dmg, crit, auto };
      log.push(`${role.emoji} **${m.name}** 공격${tag} → **${dmg}**${crit ? ' 💥치명타!' : ''}${minionTag(hitRes.minion)}`);
    } else if (action === 'skill') {
      m.cooldown = role.skill.cooldown;
      if (role.kind === 'sword') {
        const hitRes = land(dealt(m, randInt(role.skill.damage, rng)));
        const dmg = hitRes.dmg;
        m.damage += dmg;
        addChill(m, hitChill());
        last.acts[m.userId] = { label: role.skill.name, value: dmg, skill: true };
        log.push(`${role.emoji} **${m.name}** ✨${role.skill.name} → **${dmg}**${minionTag(hitRes.minion)}`);
      } else if (role.kind === 'archer') {
        let dmg = randInt(role.skill.damage, rng);
        const crit = rng() < role.skill.critChance;
        if (crit) dmg *= role.critMultiplier;
        const hitRes = land(dealt(m, dmg));
        dmg = hitRes.dmg;
        m.damage += dmg;
        addChill(m, hitChill());
        last.acts[m.userId] = { label: role.skill.name, value: dmg, crit, skill: true };
        log.push(`${role.emoji} **${m.name}** ✨${role.skill.name} → **${dmg}**${crit ? ' 💥치명타!' : ''}${minionTag(hitRes.minion)}`);
      } else if (role.kind === 'tank') {
        taunter = m;
        addChill(m, melt);
        last.acts[m.userId] = { label: role.skill.name, skill: true };
        log.push(`${role.emoji} **${m.name}** ✨${role.skill.name}! 몬스터의 시선을 끈다`);
      } else if (role.kind === 'frost') {
        battle.frostTurn = battle.turn;
        battle.frostBy = m.userId;
        addChill(m, melt);
        last.acts[m.userId] = { label: role.skill.name, skill: true };
        log.push(`${role.emoji} **${m.name}** ✨${role.skill.name}! 아군 전원이 받는 피해가 줄어든다`);
      } else if (role.kind === 'healer') {
        let healed = 0;
        const revived = [];
        const cleansed = new Set(); // 씻어낸 상태이상 이름(점액 등)
        for (const t of battle.members) {
          if (t.hp > 0) healed += heal(battle, t, isStenched(battle, t) ? Math.round(HEALER_HEAL * (t.stenchRate ?? 1)) : HEALER_HEAL); // 악취 중엔 회복 감소(씻어내지 못함)
          else { t.hp = 25; healed += 25; revived.push(t.name); (last.revivedIds ??= []).push(t.userId); }
          if (slowTurnsLeft(battle, t) > 0) { t.slowUntil = 0; cleansed.add(t.slowStatus.name); } // 점액(slow)도 씻어낸다
          if (poisonStacks(battle, t) > 0) { t.poisonStacks = 0; t.poisonUntil = 0; cleansed.add(t.poisonStatus.name); } // 독도 씻어낸다
          if (chill && (t.chillStacks || 0) > 0) { t.chillStacks = 0; cleansed.add(chill.status.name); } // 냉기도 녹인다
          if (isErrored(battle, t)) { t.errorUntil = 0; cleansed.add(t.errorStatus.name); } // 오류·취약·즉사도 씻어낸다
          if (isVulnerable(battle, t)) { t.vulnUntil = 0; cleansed.add(t.vulnStatus.name); }
          if (isDoomed(battle, t)) { t.doomTurn = 0; t.doomStacks = 0; cleansed.add(t.doomStatus.name); }
        }
        m.healing += healed;
        m.support += healed;
        m.revives += revived.length;
        last.acts[m.userId] = { label: role.skill.name, value: healed, heal: true, skill: true, revived: revived.length > 0 };
        last.healed = battle.members.filter(t => t.hp > 0).map(t => t.userId); // 치유의 빛 연출용(회복·부활받은 사람)
        log.push(`${role.emoji} **${m.name}** ✨${role.skill.name} → 아군 회복${cleansed.size ? ` · ${[...cleansed].join('·')} 제거` : ''}${revived.length ? ` · **${revived.join(', ')}** 부활!` : ''}`);
      }
    } else if (action === 'guard') {
      addChill(m, chill?.guardStacks ?? 0); // 웅크리면 얼어붙는다
      last.acts[m.userId] = { label: '방어' };
      log.push(`${role.emoji} **${m.name}** 방어 태세`);
    } else if (action === 'potion') {
      m.potions--;
      const healed = heal(battle, m, POTION_HEAL);
      m.healing += healed;
      // 회복약은 독도 푼다(이번 턴 독 피해 전에 마시므로 그 턴 독 피해도 없음)
      const cured = poisonStacks(battle, m) > 0 ? m.poisonStatus : null;
      if (cured) { m.poisonStacks = 0; m.poisonUntil = 0; }
      const thawed = chill && (m.chillStacks || 0) > 0; // 회복약은 본인 냉기도 녹인다
      if (thawed) m.chillStacks = 0;
      last.acts[m.userId] = { label: '회복약', value: healed, heal: true };
      log.push(`${role.emoji} **${m.name}** 🍖회복약 → HP +${healed}${cured ? ` · ${cured.emoji}${cured.name} 해독` : ''}${thawed ? ` · ${chill.status.emoji}${chill.status.name} 제거` : ''}`);
    }

    if (battle.alat && (action === 'attack' || action === 'skill')) alatOf(battle.monster).addGauge(battle.alat, alatOf(battle.monster).gaugeGain(battle.alat, m.role, action)); // 상성 직업이 억제 게이지를 올린다
    note(m);
    if (battle.hp <= 0 && interceptDisguiseDeath(battle, last, log)) continue; // 위장 몬스터가 먼저 쓰러져도 승리가 아니라 습격
    if (battle.hp <= 0) {
      battle.hp = 0;
      log.push(`🎉 **${battle.monster.name}**을(를) 쓰러뜨렸다!`);
      battle.log = log;
      return 'clear';
    }
  }

  // 1-1) 부하를 이번 턴에 다 처치했으면 체면 구김: 다음 턴부터 turns턴 동안 몬스터가 받는 피해 × weakRate(행동은 그대로 — 사용자 결정)
  if (hadMinions && !minionsAlive(battle).length) {
    const pen = battle.monster.minions.penalty;
    const turns = pen.turns ?? 2;
    battle.weakUntil = battle.turn + turns;
    battle.weakRate = pen.weakRate;
    battle.weakDealRate = pen.dealRate ?? 1;
    battle.minionsLostTurn = battle.turn;
    last.penalty = true;
    log.push(`😭 ${battle.monster.minions.name}${objectJosa(battle.monster.minions.name)} 모두 잃은 **${battle.monster.name}**이(가) ${pen.emoji ?? ''}${pen.name}! **${turns}턴** 동안 받는 피해 **+${Math.round((pen.weakRate - 1) * 100)}%**${pen.dealRate ? ` · 주는 피해 **-${minusPct(pen.dealRate)}%**` : ''}`);
  }

  // 1-2) 독: 아군 행동이 끝날 때 중첩만큼 피해(이번 턴 치유사가 씻어냈으면 없음). 마지막 턴이 지나면 사라진다.
  const poisonLog = [];
  // 독기 흡수가 셀 중첩: 이번 턴이 마지막인 독도 몬스터 행동 전엔 아직 몸에 있으니 지우기 전에 센다(살아 있는 사람만)
  let absorbStacks = 0;
  for (const m of ordered) {
    if (m.hp > 0) {
      const dmg = poisonDamage(battle, m);
      if (dmg) {
        m.hp = Math.max(0, m.hp - dmg);
        last.poison[m.userId] = dmg;
        poisonLog.push(`${m.poisonStatus.emoji}${m.poisonStatus.name}: ${m.name} -${dmg}${m.hp <= 0 ? ' 💀' : ''}`);
      }
      if (m.hp > 0) absorbStacks += poisonStacks(battle, m);
    }
    if (m.poisonStacks && (m.hp <= 0 || (m.poisonUntil || 0) <= battle.turn)) m.poisonStacks = 0;
  }
  if (poisonLog.length) log.push(poisonLog.join(' · '));
  // 1-2b) 즉사(kill -9): 이번 턴 즉사 판정을 받은 사람은 확률로 HP 0 — 치유사가 이번 턴 씻어냈으면 이미 해제됨
  for (const m of ordered) {
    if (!isDoomed(battle, m)) continue;
    const dead = rng() < m.doomRate;
    last.effects[m.userId] = dead ? 'doomed' : last.effects[m.userId];
    if (dead) { m.hp = 0; log.push(`${m.doomStatus.emoji} **${m.name}** ${m.doomStatus.name}! 💀`); last.doomedIds = [...(last.doomedIds ?? []), m.userId]; }
    else { log.push(`${m.doomStatus.emoji} **${m.name}** ${m.doomStatus.name} 판정을 넘겼다`); m.doomSurvivedTurn = battle.turn; }
    m.doomTurn = 0;
  }
  last.mid = battle.members.map(x => x.hp);
  if (aliveMembers(battle).length === 0) {
    for (const m of battle.members) { m.choice = null; m.guarding = false; }
    log.push('☠️ 파티가 전멸했다…');
    battle.log = log;
    return 'wipe';
  }
  // 빙결 판정은 몬스터 기술 뒤에만 한다(기절처럼 몬스터에게 맞은 순간 걸리게 — 아군 행동 직후 조용히 걸려 선택 화면에서야
  // 차례가 넘어가는 느낌이라 걸린 줄 몰랐음, 사용자 지적)

  // 1-3) 점화 카운트다운(꼬마 폭탄): 이번 턴 파티 피해를 쌓고, 기준을 넘으면 불이 꺼져 이번 턴 폭탄은 행동하지 못한다(기절)
  let defused = false;
  if (battle.fuse) {
    battle.fuse.dealt += last.monsterDamage;
    if (battle.fuse.dealt >= battle.fuse.need) {
      defused = true;
      last.defused = true;
      battle.fuse = null;
      battle.sinceSmash = 0; // 필살기 5턴 카운트를 새로(기획서)
      battle.fuseEnded = true;
      log.push(`😵 불이 꺼졌다! **${battle.monster.name}**이(가) 어지러워 이번 턴 행동하지 못한다`);
    }
  }

  // 2) 몬스터 행동 (지난 턴에 예고한 것)
  const move = defused ? null : battle.monster.moves[battle.intent];
  if (move) {
    // 공격력 증가(buffRate 기술을 쓴 뒤 첫 피해 기술 1회): 이번 공격 피해 × powerRate, 쓰고 나면 사라진다
    const powered = (move.target === 'single' || move.target === 'all') && battle.powerRate > 1 ? battle.powerRate : 0;
    // 우울 상태(부하를 다 잃음, dealRate): 주는 피해도 줄어든다
    const mult = (battle.rage ? battle.monster.rage.damageRate : 1) * monsterDamageRate(battle) * (powered || 1) * (isWeak(battle) ? battle.weakDealRate ?? 1 : 1);
    // 부하 합동 필살기(needMinions): 살아 있는 부하 한 마리마다 perMinion 피해를 더한다
    const joined = move.needMinions ? minionsAlive(battle).length : 0;
    if (joined) last.minionsJoined = true;
    const hit = (target) => {
      let base = randInt(move.damage, rng);
      for (let i = 0; i < joined && move.perMinion; i++) base += randInt(move.perMinion, rng);
      let dmg = base * mult;
      battle.incoming += Math.round(dmg);
      // 도발로 아군 대신 맞은 한 명 공격은 줄이기 전 피해를 수호자의 기여(막아 준 피해)로 센다
      if (target === taunter && move.target === 'single') target.protected += Math.round(dmg);
      const rawDmg = Math.round(dmg);
      if (isVulnerable(battle, target)) dmg *= target.vulnRate; // 취약
      if (battle.alat && move.element) dmg *= alatOf(battle.monster).elementRate(move.element, target.role); // 알바트리온: 기술 속성 대 유저 속성(반감·약점)
      if (battle.frostTurn === battle.turn) { // 프로스트 월: 막아 준 양은 시전자 기여
        const caster = battle.members.find(x => x.userId === battle.frostBy);
        if (caster) caster.protected += Math.round(dmg * (1 - FROST_RATE));
        dmg *= FROST_RATE;
      }
      if (target.guarding) dmg *= move.guardRate ?? GUARD_DAMAGE_RATE; // 대폭발처럼 방어가 덜 먹히는 기술은 guardRate
      if (target === taunter) { dmg *= TAUNT_DAMAGE_RATE; reflectRaw += rawDmg; }
      dmg = Math.max(1, Math.round(dmg));
      // 종료 화면 '방어' 칸: 도발로 대신 맞아 준 공격은 원래 피해 전부(아군이 맞을 걸 대신 받음), 방어는 줄인 만큼
      target.blocked += target === taunter && move.target === 'single' ? rawDmg : Math.max(0, rawDmg - dmg);
      target.hp = Math.max(0, target.hp - dmg);
      return dmg;
    };
    const monsterName = battle.rage ? battle.monster.rageName : battle.monster.name;
    last.monsterMove = move.name;
    last.monsterMoveKey = battle.intent; // 그림이 기술별 자세(sprite.poses)를 고를 때 쓴다
    last.monsterFx = moveFx(battle.intent, move); // 그림이 연출(monsterFx·hitFx)을 고를 때 쓴다
    if (move.skyDot) last.cometLanded = true; // 하늘에서 내려와 착지(습격과 같은 폭발·돌덩이 연출)
    if (battle.alat && battle.intent === 'smash') {
      // 에스카톤 저지먼트: 게이지가 가득이면 고정 피해(방어·프로스트 월 적용), 아니면 살아 있는 전원 즉사
      const alive = aliveMembers(battle);
      const gaugeBefore = battle.alat.gauge; // 터지기 직전의 억제 게이지
      const res = alatOf(battle.monster).resolveEscaton(battle.alat, alive.map(t => ({ hp: t.hp, guarding: !!t.guarding })), { maxHp: PLAYER_MAX_HP, frost: battle.frostTurn === battle.turn }, rng);
      alive.forEach((t, i) => {
        const dmg = res.damage[i];
        battle.incoming += dmg;
        if (t.guarding && res.suppressed) t.blocked += Math.max(0, Math.round(PLAYER_MAX_HP * alatOf(battle.monster).K.ESCATON_HIT_RATE) - dmg);
        t.hp = Math.max(0, t.hp - dmg);
        last.hits[t.userId] = (last.hits[t.userId] || 0) + dmg;
      });
      last.escaton = { suppressed: res.suppressed, element: battle.alat.prev, gauge: gaugeBefore }; // element: 터뜨린 순간의 속성(그림이 전장을 그 색으로 물들인다)
      log.push(`${battle.monster.emoji} **${monsterName}**의 **${move.name}**! ${res.suppressed ? '억제 성공 — 모두 버텨냈다!' : '억제 실패 — 하늘이 모든 것을 삼킨다…'}`);
    } else if (move.target === 'self') {
      const before = battle.hp;
      const stacks = absorbStacks;
      // 독기 흡수(healPerStack): 예고 뒤 파티가 독을 다 지웠으면 빨아들일 독기가 없어 실패 — 회복 0, 공격력 증가도 없음
      last.fizzled = !!move.healPerStack && stacks === 0;
      // 중첩은 4인 기준으로 환산(합 × 4 ÷ 인원) — 인원이 적으면 쌓일 독 자체가 적어 1~2인에서 회복이 너무 작았다
      const rate = last.fizzled ? 0 : (move.healRate || 0) + (move.healPerStack || 0) * stacks * PARTY_BASE_SIZE / battle.members.length;
      battle.hp = Math.min(battle.maxHp, battle.hp + Math.round(battle.maxHp * rate));
      last.monsterHeal = battle.hp - before;
      log.push(last.fizzled
        ? `${battle.monster.emoji} **${monsterName}**의 **${move.name}**! 빨아들일 독기가 없다… HP **+0**`
        : `${battle.monster.emoji} **${monsterName}**의 **${move.name}**! HP **+${last.monsterHeal.toLocaleString()}**`);
    } else if (move.target === 'none') {
      log.push(`${battle.monster.emoji} **${monsterName}**의 **${move.name}**!`);
      if (move.effect === 'vuln') {
        for (const t of aliveMembers(battle)) { t.vulnUntil = battle.turn + move.effectTurns; t.vulnRate = move.effectRate; t.vulnStatus = move.status; last.effects[t.userId] = 'vuln'; }
        log.push(`${move.status.emoji} 전원 **${move.status.name}** — ${move.effectTurns}턴 동안 받는 피해 **+${Math.round((move.effectRate - 1) * 100)}%**`);
      }
    } else {
      const targets = move.target === 'all'
        ? aliveMembers(battle)
        : move.mark
          ? markTargets(battle, taunter, rng)
          : [taunter && taunter.hp > 0 ? taunter : aliveMembers(battle)[Math.floor(rng() * aliveMembers(battle).length)]];
      const parts = targets.map(t => {
        const dmg = hit(t);
        last.hits[t.userId] = (last.hits[t.userId] || 0) + dmg; // 수호자가 표식 두 몫을 맞으면 합산
        const er = battle.alat && move.element ? alatOf(battle.monster).elementRate(move.element, t.role) : 1;
        let tag = er < 1 ? ' 🛡️반감' : er > 1 ? ' 💥약점' : '';
        // 기술 효과: 점액·독은 맞은 사람 전원(guardBlocks면 방어한 사람 제외), 기절은 방어하지 않은 사람만(쓰러진 사람 제외)
        const blocked = !!move.guardBlocks && t.guarding;
        if (t.hp > 0 && move.effect === 'poison' && !blocked) {
          t.poisonStacks = Math.min(move.maxStacks ?? 3, poisonStacks(battle, t) + (move.stacks ?? 1));
          t.poisonUntil = battle.turn + move.effectTurns;
          t.poisonTick = move.tickDamage;
          t.poisonStatus = move.status;
          last.effects[t.userId] = 'poison';
          tag = ` ${move.status.emoji}${move.status.name}${t.poisonStacks > 1 ? `×${t.poisonStacks}` : ''}`;
        }
        if (t.hp > 0 && move.effect === 'confuse' && !blocked) { t.confuseTurn = battle.turn + 1; t.confuseRate = move.effectRate; t.confuseStatus = move.status; last.effects[t.userId] = 'confuse'; tag = ` ${move.status.emoji}${move.status.name}`; }
        if (t.hp > 0 && move.effect === 'slow' && !blocked) { t.slowUntil = battle.turn + move.effectTurns; t.slowRate = move.effectRate; t.slowStatus = move.status; last.effects[t.userId] = 'slow'; tag = ` ${move.status.emoji}${move.status.name}`; }
        if (t.hp > 0 && move.effect === 'chill' && !blocked) { // guardBlocks면 방어한 사람은 냉기를 막는다
          addChill(t, battle.rage ? (move.rageStacks ?? move.stacks) : move.stacks);
          const st = move.status ?? chill.status;
          last.effects[t.userId] = 'chill';
          tag = ` ${st.emoji}${st.name}×${t.chillStacks}`;
        }
        if (t.hp > 0 && !blocked && ['error', 'vuln', 'doom'].includes(move.effect)) tag = applyDigital(battle, t, move, last);
        for (const ex of move.also ?? []) if (t.hp > 0 && !blocked) { // 한 기술이 상태이상을 여럿 거는 경우(블랙월 게이트웨이, 흉성 습격의 화상)
          if (ex.effect === 'poison') { // also 의 독(화상): 방어하지 않은 사람에게 건다(guardBlocks)
            t.poisonStacks = Math.min(ex.maxStacks ?? 3, poisonStacks(battle, t) + (ex.stacks ?? 1));
            t.poisonUntil = battle.turn + ex.effectTurns;
            t.poisonTick = ex.tickDamage;
            t.poisonStatus = ex.status;
            last.effects[t.userId] = 'poison';
            tag += ` ${ex.status.emoji}${ex.status.name}${t.poisonStacks > 1 ? `×${t.poisonStacks}` : ''}`;
          } else tag += applyDigital(battle, t, ex, last);
        }
        if (t.hp > 0 && move.effect === 'stench' && !blocked) { t.stenchUntil = battle.turn + move.effectTurns; t.stenchRate = move.effectRate; t.stenchStatus = move.status; last.effects[t.userId] = 'stench'; tag = ` ${move.status.emoji}${move.status.name}`; }
        if (t.hp > 0 && move.effect === 'fear' && !blocked) { t.fearTurn = battle.turn + 1; t.fearStatus = move.status; last.effects[t.userId] = 'fear'; tag = ` ${move.status.emoji}${move.status.name}`; }
        if (t.hp > 0 && move.effect === 'stun' && !t.guarding) { t.stunTurn = battle.turn + 1; t.stunStatus = move.status; last.effects[t.userId] = 'stun'; tag += ` ${move.status.emoji}${move.status.name}`; }
        return `${t.name} -${dmg}${t.hp <= 0 ? ' 💀' : tag}`;
      });
      log.push(`${battle.monster.emoji} **${monsterName}**의 **${move.name}**!${powered ? ` ⚔️피해 +${Math.round((powered - 1) * 100)}%` : ''} → ${parts.join(' · ')}`);
      if (powered) { last.powered = powered; battle.powerRate = 0; }
    }
    if (move.buffRate > 1 && !last.fizzled) {
      battle.powerRate = move.buffRate;
      log.push(`⚔️ **${monsterName}**의 공격력이 올랐다! 다음 공격 피해 **+${Math.round((move.buffRate - 1) * 100)}%**`);
    }
    if (move.effect === 'shield') {
      battle.shieldTurn = battle.turn + 1;
      battle.shieldRate = move.effectRate;
      battle.shieldChill = move.chillOnHit ?? 0;
      const spikes = battle.shieldChill ? ` · 때리면 ${chill.status.emoji}${chill.status.name} +${battle.shieldChill}` : '';
      log.push(`🛡️ **${monsterName}**의 몸이 단단해졌다! 다음 턴 받는 피해 **-${minusPct(move.effectRate)}%**${spikes}`);
    }
    if (move.effect === 'phase') {
      battle.phaseTurn = battle.turn + 1;
      log.push(`👻 **${monsterName}**의 몸이 투명해졌다! 다음 턴 일반 공격은 빗나간다(스킬은 맞음)`);
    }
    if (move.effect === 'smoke') {
      battle.hiddenTurn = battle.turn + 1;
      log.push(`💨 연막이 퍼졌다! 다음 행동이 보이지 않는다`);
    }
    if (move.effect === 'summon') {
      const mn = battle.monster.minions;
      const hp = Math.max(10, Math.round((battle.maxHp * mn.hpRate) / 10) * 10);
      battle.minions = Array.from({ length: mn.count }, () => ({ hp, maxHp: hp, born: battle.turn }));
      last.summoned = true;
      log.push(`${mn.emoji} ${mn.name} **${mn.count}마리**가 뛰어나왔다! 부하가 있는 동안 공격은 부하에게 먼저 간다`);
    }
    if (battle.fuse && battle.intent === battle.fuse.boom) { battle.fuse = null; battle.sinceSmash = 0; battle.fuseEnded = true; } // 대폭발로 카운트다운 끝 — 필살기 카운트 새로
    if (move.fuse) {
      const turns = battle.rage ? (move.fuse.rageTurns ?? move.fuse.turns) : move.fuse.turns;
      // needByParty: 인원별 불발 기준(없는 인원은 need) — 2~3인은 치유사가 없어 불을 못 끄면 너무 자주 전멸해서 낮춘다
      const need = move.fuse.needByParty?.[battle.members.length] ?? move.fuse.need;
      battle.fuse = { until: battle.turn + turns, need: Math.round(battle.maxHp * need), dealt: 0, boom: move.fuse.boom };
      log.push(`🔥 도화선에 불이 붙었다! **${turns}턴** 안에 **${battle.fuse.need.toLocaleString()}** 피해를 넣어 불을 꺼라!`);
    }
  }
  // 2-1) 습격 착지: 위장 몬스터가 사라지고 boss 가 새 HP 로 나온다(이번 턴 파티가 입힌 피해는 위장 몬스터에게 들어간 것이라 버려진다)
  if (battle.ambush && battle.intent === 'ambush' && battle.ambush.phase !== 'landed' && move) {
    landAmbush(battle, last, log);
    reflectRaw = 0; // 새 몬스터에게 도발 반격이 새어 들어가지 않게
  }
  // 2-2) 부하 공격: 지난 턴까지 불려 나온 살아 있는 부하가 한 마리씩 한 명을 때린다(도발 중이면 수호자).
  // 합동 필살기를 쓴 턴은 부하도 거기에 힘을 보탰으니 따로 공격하지 않는다.
  if (!last.minionsJoined && !defused) {
    const mn = battle.monster.minions;
    // 공격력 증가(우두머리 호령 등)를 이번 턴 대장 공격에 썼으면 부하 투척도 같은 배율
    const mult = (battle.rage ? battle.monster.rage.damageRate : 1) * monsterDamageRate(battle) * (last.powered || 1);
    const parts = [];
    if (battle.minions?.length) last.struck = Object.keys(last.hits); // 대장이 직접 때린 사람(같은 사람이 부하의 바나나까지 맞을 수 있다)
    for (const minion of battle.minions ?? []) {
      if (minion.hp <= 0 || minion.born >= battle.turn) continue;
      const alive = aliveMembers(battle);
      if (!alive.length) break;
      const t = taunter && taunter.hp > 0 ? taunter : alive[Math.floor(rng() * alive.length)];
      let dmg = randInt(mn.attack.damage, rng) * mult;
      const raw = Math.round(dmg);
      battle.incoming += raw;
      if (t === taunter) t.protected += raw;
      if (battle.frostTurn === battle.turn) dmg *= FROST_RATE;
      if (t.guarding) dmg *= GUARD_DAMAGE_RATE;
      if (t === taunter) { dmg *= TAUNT_DAMAGE_RATE; reflectRaw += raw; }
      dmg = Math.max(1, Math.round(dmg));
      t.blocked += t === taunter ? raw : Math.max(0, raw - dmg);
      t.hp = Math.max(0, t.hp - dmg);
      last.hits[t.userId] = (last.hits[t.userId] || 0) + dmg;
      (last.minionTargets ??= {})[t.userId] = true;
      parts.push(`${t.name} -${dmg}${t.hp <= 0 ? ' 💀' : ''}`);
    }
    if (parts.length) log.push(`${mn.emoji} **${mn.name}**의 **${mn.attack.name}**! → ${parts.join(' · ')}`);
  }
  // 2-3) 도발 반격: 도발한 수호자가 맞은 원래 피해 × TAUNT_REFLECT 를 대장에게(살아 있을 때만, 점액·보호막·우울 보정은 공격과 같게)
  if (taunter && taunter.hp > 0 && reflectRaw > 0) {
    const dmg = dealt(taunter, reflectRaw * TAUNT_REFLECT);
    battle.hp -= dmg;
    taunter.damage += dmg;
    last.monsterDamage += dmg;
    last.reflect = { userId: taunter.userId, value: dmg };
    last.acts[taunter.userId] = { label: '반격', value: dmg, skill: true };
    log.push(`🛡️ **${taunter.name}** 반격! → **${dmg}**`);
    if (battle.hp <= 0 && interceptDisguiseDeath(battle, last, log)) { /* 반격으로 쓰러져도 습격 */ } else if (battle.hp <= 0) {
      battle.hp = 0;
      for (const m of battle.members) { m.choice = null; m.guarding = false; }
      log.push(`🎉 **${battle.monster.name}**을(를) 쓰러뜨렸다!`);
      battle.log = log;
      return 'clear';
    }
  }
  freezeCheck();

  for (const m of battle.members) { m.choice = null; m.guarding = false; }

  if (aliveMembers(battle).length === 0) {
    log.push('☠️ 파티가 전멸했다…');
    battle.log = log;
    return 'wipe';
  }

  // 3) 분노 전환 · 다음 행동 예고 · 턴 넘김
  if (!battle.rage && battle.hp <= battle.maxHp * battle.monster.rage.hpRatio) {
    battle.rage = true;
    log.push(`🔥 **${battle.monster.rageName}**(으)로 변했다! 공격이 더 강해진다!`);
  }
  if (battle.alat) alatOf(battle.monster).advanceTurn(battle.alat, rng);
  battle.intent = pickNextIntent(battle, rng);
  assignMarks(battle, rng);
  for (const m of battle.members) if (m.cooldown > 0) m.cooldown--;
  battle.turn++;
  battle.log = log;
  return null;
}

module.exports = {
  monsterModule,
  findMonsterExport,
  rebindAmbush,
  PLAYER_MAX_HP,
  POTIONS_PER_BATTLE,
  POTION_HEAL,
  GUARD_DAMAGE_RATE,
  ROLES,
  ROLE_ORDER,
  ROLE_SETS,
  rolesOfMonster,
  roleTitle,
  ACTIONS,
  MONSTERS,
  HARD_MONSTERS,
  ALL_MONSTERS,
  loadMonsters,
  monsterProblems,
  createBattle,
  getMember,
  aliveMembers,
  checkChoice,
  choose,
  allChosen,
  isStunned,
  slowTurnsLeft,
  isShielded,
  isPowered,
  poisonTurnsLeft,
  poisonStacks,
  poisonDamage,
  isConfused,
  isFeared,
  isPhased,
  isStenched,
  stenchTurnsLeft,
  isErrored,
  errorTurnsLeft,
  isVulnerable,
  vulnTurnsLeft,
  isDoomed,
  minionsAlive,
  isWeak,
  weakTurnsLeft,
  isIntentHidden,
  isWarnIntent,
  telegraphText,
  assignMarks,
  partyPoisonStacks,
  chillStacks,
  partyChillStacks,
  moveFx,
  MOVE_FX,
  minusPct,
  findMove,
  contribution,
  resolveTurn,
};
