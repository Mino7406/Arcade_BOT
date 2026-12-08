// 상태.js — 전투 중 파티원·몬스터 상태 판정(기절·둔화·독·환각·공포·오류·취약·즉사·악취·냉기·표식·부하 등)과 예고 문구.
// 상태를 바꾸는 처리는 전투.js(resolveTurn)에 있고, 여기는 "지금 그 상태인가"를 묻는 작은 함수들만 둔다.
const { PLAYER_MAX_HP, monsterDamageRate } = require('./규칙');

function getMember(battle, userId) {
  return battle.members.find(m => m.userId === userId) || null;
}

function aliveMembers(battle) {
  return battle.members.filter(m => m.hp > 0);
}

// 지금 턴 기준 상태 효과. 점액 남은 턴은 이번 턴 포함.
function isStunned(battle, m) { return m.stunTurn === battle.turn; }
function slowTurnsLeft(battle, m) { return Math.max(0, m.slowUntil - battle.turn + 1); }
function isShielded(battle) { return battle.shieldTurn === battle.turn; }
function isPowered(battle) { return battle.powerRate > 1; }
// 독: 남은 턴(이번 턴 포함)이 있을 때만 중첩을 센다. 재시작 전 기록엔 칸이 없을 수 있어 0으로 본다.
function poisonTurnsLeft(battle, m) { return m.poisonStacks > 0 ? Math.max(0, (m.poisonUntil || 0) - battle.turn + 1) : 0; }
function poisonStacks(battle, m) { return poisonTurnsLeft(battle, m) > 0 ? m.poisonStacks : 0; }
// 이번 턴 독 피해(인원별 몬스터 피해 배율 적용). 화면 안내와 실제 피해가 같은 식을 쓴다.
function poisonDamage(battle, m) {
  const n = poisonStacks(battle, m);
  return n ? Math.max(1, Math.round(n * m.poisonTick * monsterDamageRate(battle))) : 0;
}
function isConfused(battle, m) { return m.confuseTurn === battle.turn; }
function isFeared(battle, m) { return m.fearTurn === battle.turn; }
function isPhased(battle) { return battle.phaseTurn === battle.turn; }
function isErrored(battle, m) { return m.hp > 0 && battle.turn <= (m.errorUntil ?? 0); }
function errorTurnsLeft(battle, m) { return isErrored(battle, m) ? m.errorUntil - battle.turn + 1 : 0; }
function isVulnerable(battle, m) { return m.hp > 0 && battle.turn <= (m.vulnUntil ?? 0); }
function vulnTurnsLeft(battle, m) { return isVulnerable(battle, m) ? m.vulnUntil - battle.turn + 1 : 0; }
// 오류·취약·즉사 한 가지를 t 에게 건다(src 는 기술 또는 also 항목). 걸린 상태 표시 글자를 돌려준다.
function applyDigital(battle, t, src, last) {
  if (src.effect === 'error') { t.errorUntil = battle.turn + src.effectTurns; t.errorStatus = src.status; }
  else if (src.effect === 'vuln') { t.vulnUntil = battle.turn + src.effectTurns; t.vulnRate = src.effectRate; t.vulnStatus = src.status; }
  else if (src.effect === 'doom') {
    t.doomStacks = t.doomSurvivedTurn === battle.turn ? (t.doomStacks || 0) + 1 : 0;
    const baseRate = battle.rage ? (src.rageRate ?? src.effectRate) : src.effectRate;
    t.doomTurn = battle.turn + 1; t.doomRate = Math.min(0.95, baseRate + (src.stackRate ?? 0) * t.doomStacks); t.doomStatus = src.status;
  } else return '';
  last.effects[t.userId] = src.effect;
  return " " + src.status.emoji + src.status.name;
}
function isDoomed(battle, m) { return m.hp > 0 && m.doomTurn === battle.turn; }
function isStenched(battle, m) { return m.hp > 0 && battle.turn <= (m.stenchUntil ?? 0); }
function stenchTurnsLeft(battle, m) { return isStenched(battle, m) ? m.stenchUntil - battle.turn + 1 : 0; }
// 부하(원숭이 대장): 살아 있는 부하 목록 · 체면 구김(부하를 다 잃은 다음 턴 받는 피해 증가). 예전 기록엔 칸이 없을 수 있다.
function minionsAlive(battle) { return (battle.minions ?? []).filter(x => x.hp > 0); }
function isWeak(battle) { return battle.turn <= (battle.weakUntil ?? 0); }
function weakTurnsLeft(battle) { return Math.max(0, (battle.weakUntil ?? 0) - battle.turn + 1); }
// 연막(꼬마 폭탄): 이번 턴 예고가 가려졌는지. 경고 기술(대폭발 등 warn)은 가리지 않는다.
function isIntentHidden(battle) { return battle.hiddenTurn === battle.turn && !battle.monster.moves[battle.intent]?.warn; }
// 다음 행동이 '방어하세요' 경고(빨간 예고 상자)인지: 기술의 warn, 없으면 smash면 경고
function isWarnIntent(battle) {
  if (isIntentHidden(battle)) return false;
  const move = battle.monster.moves[battle.intent];
  return move?.warn ?? battle.intent === 'smash';
}
// 화면에 보일 예고 문구: 연막이면 가림, 표식 기술이면 {target}에 대상 이름
function telegraphText(battle) {
  if (isIntentHidden(battle)) return '💨 연막 때문에 다음 행동이 보이지 않는다...';
  const move = battle.monster.moves[battle.intent];
  const names = (battle.marks ?? []).map(id => getMember(battle, id)?.name).filter(Boolean).join(', ') || '누군가';
  // '{target}을(를)'은 마지막 이름의 받침에 맞춰 을/를로(한글이 아니면 그대로 '을(를)')
  return (move?.telegraph ?? '').replace('{target}을(를)', names + objectJosa(names)).replace('{target}', names);
}
function objectJosa(name) {
  const code = String(name).trim().slice(-1).charCodeAt(0) - 0xAC00;
  if (code < 0 || code > 11171) return '을(를)';
  return code % 28 ? '을' : '를';
}
// 표식 기술(mark)을 예고하면 대상을 지금 정한다(분노 중 rageTargets명). 표식 기술이 아니면 비운다.
function assignMarks(battle, rng = Math.random) {
  const move = battle.monster.moves[battle.intent];
  if (!move?.mark) { battle.marks = []; return; }
  const pool = aliveMembers(battle).slice();
  const n = Math.min(battle.rage ? (move.rageTargets ?? 1) : 1, pool.length);
  const out = [];
  while (out.length < n) {
    if (battle.monster.id === 'void') {
      // 블랙월은 kill -9·데드아이로 위험한 대상을 우선 압박한다. 체력이 낮은 사람을 노리되,
      // 비슷한 체력이면 치유사를 우선해 전투 흐름을 끊는다.
      pool.sort((a, b) => {
        const hpDiff = a.hp / PLAYER_MAX_HP - b.hp / PLAYER_MAX_HP;
        if (Math.abs(hpDiff) > 0.1) return hpDiff;
        return Number(b.role === 'healer') - Number(a.role === 'healer');
      });
      const tied = pool.filter(m => Math.abs(m.hp / PLAYER_MAX_HP - pool[0].hp / PLAYER_MAX_HP) <= 0.1);
      const target = tied[Math.floor(rng() * tied.length)];
      out.push(target.userId);
      pool.splice(pool.indexOf(target), 1);
    } else {
      out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0].userId);
    }
  }
  battle.marks = out;
}
// 표식 공격을 맞을 사람: 표식 대상(쓰러졌으면 표식 없는 다른 사람에게 옮김). 수호자가 도발하면 한 명 몫을 대신 맞는다.
function markTargets(battle, taunter, rng) {
  const alive = aliveMembers(battle);
  const marks = battle.marks ?? [];
  const list = [];
  for (const id of marks) {
    let t = getMember(battle, id);
    if (!t || t.hp <= 0 || list.includes(t)) {
      const rest = alive.filter(m => !list.includes(m) && !marks.includes(m.userId));
      t = rest.length ? rest[Math.floor(rng() * rest.length)] : null;
    }
    if (t && !list.includes(t)) list.push(t);
  }
  if (!list.length && alive.length) list.push(alive[Math.floor(rng() * alive.length)]);
  // 도발: 수호자가 표식 공격 한 명 몫을 대신 맞는다. 수호자 자신도 표식이면 다른 사람 몫까지 대신 맞는다(두 번 — 최종 검토).
  if (taunter && taunter.hp > 0) {
    const other = list.findIndex(t => t !== taunter);
    if (other >= 0) list[other] = taunter;
  }
  return list;
}
// 지금 파티에 쌓인 독 중첩 합(살아 있는 사람만). 독기 흡수(healPerStack) 회복량에 쓴다.
function partyPoisonStacks(battle) { return aliveMembers(battle).reduce((sum, m) => sum + poisonStacks(battle, m), 0); }
// 냉기 중첩(쓰러진 사람은 0). 재시작 전 기록엔 칸이 없을 수 있어 0으로 본다.
function chillStacks(battle, m) { return m.hp > 0 ? m.chillStacks || 0 : 0; }
function partyChillStacks(battle) { return aliveMembers(battle).reduce((sum, m) => sum + chillStacks(battle, m), 0); }

module.exports = {
  getMember,
  aliveMembers,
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
  isErrored,
  errorTurnsLeft,
  isVulnerable,
  vulnTurnsLeft,
  applyDigital,
  isDoomed,
  isStenched,
  stenchTurnsLeft,
  minionsAlive,
  isWeak,
  weakTurnsLeft,
  isIntentHidden,
  isWarnIntent,
  telegraphText,
  objectJosa,
  assignMarks,
  markTargets,
  partyPoisonStacks,
  chillStacks,
  partyChillStacks,
};
