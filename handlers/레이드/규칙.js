// 규칙.js — 레이드 전투의 고정 수치(파티원 HP·회복약·방어·인원별 배율)와 직업(ROLES)·행동(ACTIONS) 정의.
// 다른 모듈을 require 하지 않는다(몬스터.js · 상태.js · 전투.js 가 여기서 가져간다). 몬스터 전용 직업은 몬스터 폴더의 직업.js 가 더한다.

const PLAYER_MAX_HP = 100;
const POTIONS_PER_BATTLE = 2;
const POTION_HEAL = 45;
const GUARD_DAMAGE_RATE = 0.3;   // 방어: 받는 피해 70% 감소
const TAUNT_DAMAGE_RATE = 0.3;   // 도발 중인 수호자: 받는 피해 70% 감소
const TAUNT_REFLECT = 5;         // 도발 반격: 도발한 턴에 맞은 원래 피해(줄이기 전) × 이만큼 몬스터에게 되돌려준다(부하가 있어도 대장에게)
const HEALER_HEAL = 20;          // 치유의 빛 회복량(30에서 너프)
// 분노 조건(rage.hpRatio · rage.damageRate)과 기술 효과의 세기(effectRate · effectTurns · useBelowHp),
// 상태이상의 이름·이모지(status — 슬라임은 💧점액·💫기절, 다른 몬스터는 🔥화상·❄️빙결처럼 전용으로)는
// 몬스터마다 다르게 줄 수 있게 몬스터 파일(Monster/<이름>/데이터.json)이 정한다. 효과 종류의 규칙만 여기 있다.
//   slow: 맞은 사람이 effectTurns턴 동안 주는 피해 × effectRate (치유사 스킬로 해제)
//   stun: 방어하지 않은 사람은 다음 턴 행동 불가
//   shield: 다음 턴 동안 몬스터가 받는 피해 × effectRate
//   poison: 맞은 사람에게 독 stacks중첩(최대 maxStacks)을 쌓고 남은 턴을 effectTurns로 새로 맞춘다.
//           다음 턴부터 아군 행동이 끝날 때마다 중첩 × tickDamage × 몬스터 피해 배율만큼 HP가 준다(쓰러질 수 있음).
//           치유사 스킬(전원)이나 회복약(본인)으로 해제.
//   confuse: 다음 턴 고른 행동이 effectRate 확률로 빗나간다(헛손질 — 회복약·쿨타임은 쓰지 않음). 방어는 빗나가지 않는다.
//           치유사 스킬로 해제.
//   guardBlocks: true면 방어한 사람에게는 그 기술의 상태이상이 걸리지 않는다(stun은 원래 그렇다).
//   healPerStack(재생 기술): 파티에 쌓인 독 중첩 하나당 최대 HP × healPerStack을 더 회복한다(중첩 합 × 4 ÷ 인원으로 4인 기준 환산).
//   buffRate: 이 기술을 쓰면 공격력 증가 — 다음 피해 기술 1회의 피해 × buffRate(쓰면 사라짐, 화면에 '공격력 증가' 배지).
//   냉기(몬스터 파일 최상위 chill 블록이 있을 때만 — 얼음 큐브): 파티원마다 냉기 중첩(chillStacks).
//           행동하는 즉시 방어 +guardStacks · 공격·스킬 -melt(0 밑으로 안 감) · 치유사 스킬은 전원 0 · 회복약은 본인 0.
//           아군 행동이 다 끝난 뒤와 몬스터 기술로 쌓인 뒤 freezeAt 이상이면 빙결(freezeStatus — 다음 턴 행동 불가, 기절 규칙), 냉기 0.
//   chill(효과): 맞은 사람 냉기 +stacks(분노 중 rageStacks). 방어해도 걸린다.
//   chillOnHit(보호막 기술): 그 보호막이 켜진 턴에 몬스터에게 피해를 준 사람은 녹는 대신 냉기 +chillOnHit(얼음 갑옷).
// 인원별 몬스터 피해 배율. 보통 플레이 승률이 인원과 상관없이 80~90%가 되게 맞춘 값(치유사·수호자가 다 있는 4인은 훨씬 버티므로 크게).
// 1인: 본서버 1인 난이도로 HP를 늘리며(0.75 → 1.25, 약 11턴 → 19턴) 1.35 → 0.72. 수호자·치유사 차이는 ROLES[역할].solo, 몬스터 차이는 soloDamageRate.
const PARTY_DAMAGE_RATE = { 1: 0.72, 2: 1.07, 3: 1.28, 4: 1.8 }; // 4인: 치유사 회복 30 → 20 너프로 어려워져 1.92 → 1.8 // 3인은 궁수 차지 샷을 올리면서 1.25 → 1.28, 4인은 전투를 줄이며(HP ×0.8) 2.0 → 1.92
// 몬스터가 주는 피해(기술·독) 배율 = 인원별 배율 × 몬스터 파일의 damageRate(없으면 1).
// damageRate는 baseHp를 줄여 전투를 짧게 하면서 승률은 그대로 두려고 몬스터마다 맞춘 값.
// 혼자면 몬스터별 1인 보정(soloDamageRate)과 역할별 1인 보정(ROLES[역할].solo.damageRate)을 더 곱한다.
// 몬스터 파일의 partyDamageRate { 인원: 배율 }(2~4인)은 그 인원일 때만 더 곱한다 — 몬스터마다 인원별 승률을 따로 맞추는 값.
// 고난이도 몬스터(hard)는 인원과 상관없이 항상 4인 난이도(HP·피해 배율 모두 4인 기준, 1인 보정 없음).
const HARD_PARTY_SIZE = 4;
const difficultySize = (monster, n) => (monster?.hard ? HARD_PARTY_SIZE : n);
function monsterDamageRate(battle) {
  const n = difficultySize(battle.monster, battle.members.length);
  const role = n === 1 ? battle.members[0].role : null; // 혼자일 때만: 몬스터 1인 배율 × 역할 공통 보정 × 몬스터별 역할 보정(soloRoleRate)
  const soloRate = n === 1 ? (battle.monster.soloDamageRate ?? 1) * (ROLES[role]?.solo?.damageRate ?? 1) * (battle.monster.soloRoleRate?.[role] ?? 1) : 1;
  const partyRate = battle.monster.partyDamageRate?.[n] ?? 1;
  return (PARTY_DAMAGE_RATE[n] ?? 1) * (battle.monster.damageRate ?? 1) * soloRate * partyRate;
}
const PARTY_BASE_SIZE = 4;       // 몬스터 baseHp가 기준으로 삼는 인원(역할 4종 한 명씩).
// 인원수별 HP 보정. 목표는 2~4인 모두 약 19~20턴(예전 24턴에서 줄임 — 실측 턴당 혼자 5~7초, 여럿이면 더 걸려 3~5분).
// (몬스터 재생·보호막과 파티 점액·기절까지 넣은 상태로 맞춘 값 — tests/raid/밸런스시뮬.js)
// 수호자·치유사는 피해가 적어 인원이 줄어도 턴 수가 크게 안 줄기 때문에 2·3인은 HP를 오히려 늘린다.
// 1인은 혼자 시작한 레이드(서버 구분 없음)용 — 1인 HP·1인 피해 배율로 따로 맞춘다.
const SMALL_PARTY_HP_RATE = { 1: 1.25, 2: 1.25, 3: 1.1 };
// HP를 맞출 때 기준으로 삼는 최소 인원. 1이면 실제 인원대로(혼자면 1인 HP). 더 크게 주면 빈 자리는 평균 가중치 1.0으로 채운다.
const HP_MIN_PARTY = 1;

// 역할은 파티당 한 명씩만 고를 수 있다. 공격력이 낮은 역할일수록 팀을 지키는 스킬을 가진다.
// hpWeight: 몬스터 HP를 인원에 맞출 때 그 역할 한 명이 늘리는 몫(4종 합 4.0). 딜러가 빠지면 HP도 더 줄어든다.
// solo: 그 역할로 혼자 할 때만 쓰는 보정 — hpRate(몬스터 HP 배율, 공격이 약하면 낮춰 턴 수를 맞춤) · damageRate(받는 피해 배율).
//       없으면 1. 수호자·치유사 혼자도 비슷한 턴(약 19턴)에 끝나게 맞춘 값.
// 밸런스 목표(일반 몬스터): 1~4인 모두 smart(잘하는 플레이) 승률 약 85%(1인은 역할 4개 평균) — tests/raid/밸런스시뮬.js의 smart 줄.
//   실제 유저는 시뮬 normal보다 훨씬 잘해서(normal 30~40%도 실제 4인은 쉽게 깸) smart로 맞춘다.
//   몬스터·인원별 차이는 몬스터 파일의 soloDamageRate(1인)·partyDamageRate({인원: 배율}, 2~4인),
//   혼자일 때 역할별 차이는 몬스터 파일의 soloRoleRate({역할: 배율}) — 역할 4개 각각 smart 약 85%.
const ROLES = {
  sword: {
    kind: 'sword',
    // 딜러 둘은 3턴 주기 기대 피해를 같게(검사 약 475 · 궁수 약 475, 치명타 포함). HP 가중치도 같게 1.15.
    // 궁수가 약 455로 조금 낮을 때는 기여도 MVP를 검사가 3배 더 자주 가져가서 차지 샷을 200~240 → 220~260으로 올림.
    name: '검사', emoji: '⚔️', attack: [90, 110], hpWeight: 1.15,
    skill: { name: '회전베기', cooldown: 3, damage: [250, 300], desc: '250~300 피해' },
  },
  archer: {
    kind: 'archer',
    name: '궁수', emoji: '🏹', attack: [80, 100], critChance: 0.25, critMultiplier: 1.5, hpWeight: 1.15,
    skill: { name: '차지 샷', cooldown: 3, damage: [220, 260], critChance: 0.3, desc: '220~260 피해, 치명타 확률 30%' },
  },
  tank: {
    kind: 'tank',
    name: '수호자', emoji: '🛡️', attack: [60, 80], hpWeight: 1.0, solo: { hpRate: 0.45, damageRate: 1.2 },
    skill: { name: '수호의 태세', cooldown: 2, desc: '이번 턴 단일 공격을 대신 맞고 받는 피해 70% 감소, 맞은 피해 ×5 반격' }, // 예전 이름 '도발'(사용자 요청으로 변경 — 코드·주석의 '도발'은 이 스킬)
  },
  healer: {
    kind: 'healer',
    name: '치유사', emoji: '💚', attack: [40, 60], hpWeight: 0.9, solo: { hpRate: 0.3, damageRate: 1.05 },
    skill: { name: '치유의 빛', cooldown: 3, desc: '아군 전원 HP +20, 쓰러진 아군은 HP 25로 부활' },
  },
};
const ROLE_ORDER = ['sword', 'archer', 'tank', 'healer'];

// 직업 묶음: 기본 4직업 + 몬스터 폴더의 직업.js 가 더하는 묶음(알바트리온의 elemental 등, 몬스터.js loadMonsters 가 등록)
const ROLE_SETS = { default: ROLE_ORDER };
const rolesOfMonster = (monster) => (monster?.partyClasses && ROLE_SETS[monster.partyClasses]) || ROLE_ORDER;
const roleTitle = (roleKey) => { const r = ROLES[roleKey]; return r.hideName ? r.emoji : `${r.emoji} **${r.name}**`; };
// 프로스트 월: 아군 전원이 받는 피해 배율. 알바트리온.js 의 K.FROST_RATE 와 같은 값(서로 require 하지 않는다).
const FROST_RATE = 0.6;

const ACTIONS = {
  attack: { name: '공격', emoji: '⚔️' },
  skill:  { name: '스킬', emoji: '✨' },
  guard:  { name: '방어', emoji: '🧱' }, // 🛡️ 는 수호자의 그림이라 쓰지 않는다
  potion: { name: '회복약', emoji: '🍖' },
};

module.exports = {
  PLAYER_MAX_HP,
  POTIONS_PER_BATTLE,
  POTION_HEAL,
  GUARD_DAMAGE_RATE,
  TAUNT_DAMAGE_RATE,
  TAUNT_REFLECT,
  HEALER_HEAL,
  PARTY_DAMAGE_RATE,
  monsterDamageRate, HARD_PARTY_SIZE, difficultySize,
  PARTY_BASE_SIZE,
  SMALL_PARTY_HP_RATE,
  HP_MIN_PARTY,
  ROLES,
  ROLE_ORDER,
  ROLE_SETS,
  rolesOfMonster,
  roleTitle,
  FROST_RATE,
  ACTIONS,
};
