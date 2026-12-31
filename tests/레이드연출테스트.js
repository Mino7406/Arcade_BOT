// 레이드 연출 테스트: node tests/레이드연출테스트.js — 한 턴의 움직이는 그림이 어느 경우에나 턴 결과 그림에서 끝나는지, 길이와 크기가 알맞은지, 일의 순서가 맞는지
const assert = require('assert');
const { ALL_MONSTERS, ACTIONS, ROLES, rolesOfMonster, createBattle, choose, resolveTurn } = require('../handlers/레이드/전투');
const { ART } = require('../handlers/레이드/기술연출');
const { battleFrame, kit } = require('../handlers/레이드/그림');
const { plan, turnMs, turn } = require('../handlers/레이드/턴연출');
const { readGif } = require('./움짤읽기');

const random = seed => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
// 몬스터가 key 기술을 쓰는 한 턴. acts: a 공격 s 스킬 g 방어 p 회복약, set: 턴 전에 전투를 손본다
function play(id, key, { acts = 'asgs', set = null, boss = null, seed = 777 } = {}) {
  const find = x => ALL_MONSTERS.find(m => m.id === x), monster = find(id), rng = random(seed);
  const party = rolesOfMonster(monster).slice(0, acts.length).map((role, i) => ({ userId: `u${i}`, name: ['민호', '지수', '하늘', '도윤'][i], role }));
  const battle = createBattle(monster, party, rng, { boss: boss && find(boss) });
  Object.assign(battle, { turn: 5, intent: key });
  if (monster.minions && (set?.minions || battle.monster.moves[key].needMinions)) battle.minions = Array.from({ length: monster.minions.count }, () => ({ hp: 300, maxHp: 300, born: 1 }));
  if (typeof set === 'function') set(battle);
  battle.members.forEach((m, i) => choose(battle, m.userId, { a: 'attack', s: 'skill', g: 'guard', p: 'potion' }[acts[i]]));
  const { monster: beast, lastTurn, log, ...rest } = battle, prev = { ...structuredClone(rest), monster: beast };
  const outcome = resolveTurn(battle, rng);
  return { r: { monster, party, battle, prev, showingResult: true }, outcome, last: battle.lastTurn };
}
// 두 그림(RGB)의 평균 차이
const gap = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };

// ── 일의 순서 ── 모든 몬스터의 모든 기술
let moves = 0;
for (const monster of ALL_MONSTERS) for (const key of Object.keys(monster.moves)) {
  const { r } = play(monster.id, key), T = plan(r), name = `${monster.name} ${key}`;
  assert.ok(Number.isFinite(T.ms) && T.ms > 1500 && T.ms < (T.scene ? 8000 : 7000), `${name}: 길이 ${T.ms}ms`);
  assert.strictEqual(T.beats.length, r.battle.lastTurn.steps.length, `${name}: 행동한 사람마다 한 번씩`);
  for (const [i, x] of T.beats.entries()) assert.ok(x.land > x.at && (i === 0 || x.at >= T.beats[i - 1].land) && x.land < T.party, `${name}: 차례대로 행동한다`);
  assert.ok(T.wind >= T.party && T.strike > T.wind && T.hit >= T.strike && T.end > T.hit, `${name}: 파티 다음에 몬스터가 모았다가 터뜨린다`);
  assert.strictEqual(turnMs(r), T.ms);
  for (const t of [0, T.beats[0].land, T.party, T.strike, T.end]) assert.ok(Math.abs(T.at(T.real(t)) - t) < 0.01, `${name}: 보이는 시각과 장면 안의 시각이 맞는다`);
  for (const x of T.beats.filter(x => x.kind === 'heal' && x.big)) assert.ok(T.real(x.next) - T.real(x.land) >= 1000, `${name}: 모두를 회복하는 빛이 다 걷힌 뒤에 넘어간다`);
  for (const x of T.beats.filter(x => x.kind === 'hit')) assert.ok(T.real(x.land) - T.real(x.at) >= (x.big ? 800 : 350), `${name}: 공격과 스킬이 눈으로 따라갈 만큼 천천히 지나간다`);
  assert.ok(ART[T.art] || T.scene, `${name}: 그 기술만의 효과가 있다(${T.art})`); // 혜성·에스카톤은 전용 장면
  moves++;
}

// ── 그림 ── 몸을 쓰는 방식과 효과마다 하나씩, 그리고 특별한 장면
const rage = b => { b.hp = Math.round(b.maxHp * b.monster.rage.hpRatio) + 60; }, weak = b => b.members.forEach(m => { m.hp = 5; });
const poison = b => b.members.forEach(m => Object.assign(m, { poisonStacks: 2, poisonUntil: 9, poisonTick: 3, poisonStatus: { name: '중독', emoji: '☠️' } }));
const CASES = {
  '돌진(몸통 박치기)': play('slime', 'attack'),
  '뛰어내리기(짓누르기)': play('slime', 'smash'),
  '맞은편 앞에 나타나기(영혼 사냥)': play('ghost', 'mark'),
  '몸이 바뀌는 기술(투명화)': play('ghost', 'phase'),
  '화면을 덮는 폭발(대폭발)': play('bomb', 'boom'),
  '글리치(블랙월 게이트웨이)': play('void', 'smash'),
  '브레스(화염)': play('alatreon', 'flame'),
  '회복': play('slime', 'heal', { set: b => { b.hp -= 900; } }),
  '분노': play('slime', 'attack', { acts: 'aaaa', set: rage }),
  '토벌': play('slime', 'attack', { acts: 'aaaa', set: b => { b.hp = 150; } }),
  '전멸': play('slime', 'sweep', { acts: 'aaaa', set: weak }),
  '독': play('mushroom', 'spore', { acts: 'aaaa', set: poison }),
  '부하의 바나나': play('monkey', 'attack', { acts: 'aaaa', set: { minions: true } }),
  '반격': play('slime', 'sweep', { acts: 'aasa' }),
  '혼자': play('slime', 'attack', { acts: 's' }),
  '습격': play('slime', 'ambush', { boss: 'heungseong' }),
  '예고 없는 습격': play('ghost', 'attack', { acts: 'ssss', boss: 'heungseong', set: b => { b.hp = 150; } }),
  '혜성': play('heungseong', 'smash'),
  '혜성을 반격': play('heungseong', 'smash', { acts: 'aasa' }),
  '에스카톤': play('alatreon', 'smash'),
};
assert.ok(CASES.분노.r.battle.rage && CASES.토벌.outcome === 'clear' && CASES.전멸.outcome === 'wipe' && CASES.에스카톤.last.escaton && CASES.혜성.last.cometLanded, '시험하려던 장면이 맞다');
assert.ok(CASES.습격.last.ambushLanded && CASES['예고 없는 습격'].last.ambushForced && CASES.반격.last.reflect && Object.keys(CASES.독.last.poison).length === 4 && CASES['부하의 바나나'].last.minionTargets, '시험하려던 장면이 맞다');

assert.ok(kit.load(), '글꼴을 읽는다');
const before = battleFrame(CASES['브레스(화염)'].r, { tick: 1 });
let slow = 0, big = 0;
for (const [name, { r }] of Object.entries(CASES)) {
  const T = plan(r), started = performance.now(), gif = turn(r), took = performance.now() - started, { w, h, loops, frames } = readGif(gif);
  assert.ok(!loops && w === 675 && h === 480, `${name}: ${w}×${h}, 한 번만 돈다`);
  assert.ok(gif.length < (T.scene ? 4 : 2) * 1024 * 1024, `${name}: ${Math.round(gif.length / 1024)}KB`);
  const total = frames.slice(0, -1).reduce((t, f) => t + f.ms, 0);
  assert.ok(total <= T.ms + 40 && total > T.ms - 900, `${name}: 길이 ${total}ms(알린 길이 ${T.ms}ms)`); // 끝에 움직임이 없는 만큼은 마지막 장면에 합쳐져 조금 짧다
  assert.ok(frames.at(-1).ms >= 30_000, `${name}: 마지막 장면에서 멈춘다`);
  if (T.death == null) {
    const still = battleFrame({ ...r, escStage: 3, ambushStage: 3 }, { turn: 5, tick: 1, fx: false }), off = gap(frames.at(-1).rgb, still); // 기술의 효과는 다 걷힌다
    assert.ok(off < 3, `${name}: 마지막 장면이 턴 결과 그림과 같다(차이 ${off.toFixed(2)})`);
  }
  assert.ok(gap(frames[0].rgb, frames.at(-1).rgb) > 0.5, `${name}: 처음부터 결과를 보여 주지 않는다`);
  slow = Math.max(slow, took); big = Math.max(big, gif.length);
}
// 습격의 별과 필살 혜성은 파티의 차례 내내, 떨어진 자리는 걷힐 때까지 한 번도 멈춰 있지 않는다
for (const name of ['습격', '혜성']) {
  const { r } = CASES[name], T = plan(r), { w, frames } = readGif(turn(r)), sky = f => Buffer.concat(Array.from({ length: 250 }, (_, y) => f.rgb.subarray(y * w * 3, (y + 1) * w * 3)));
  let at = 0, still = 0, longest = 0;
  frames.slice(0, -1).forEach((f, i) => { const next = frames[i + 1]; if (at + f.ms < T.real(T.strike) + 1600) { still = gap(sky(f), sky(next)) < 0.02 ? still + f.ms : f.ms; longest = Math.max(longest, still); } at += f.ms; });
  assert.ok(longest <= 120, `${name}: 가장 오래 멈춘 시간 ${longest}ms`);
}
assert.ok(Object.values(ROLES).every(x => x.emoji !== ACTIONS.guard.emoji), '방어 버튼은 직업 그림과 헷갈리지 않는다');
// 도발한 수호자의 반격: 받아 낸 충격이 금빛으로 몬스터에게 되돌아간다. 떨어진 혜성도 마찬가지다
for (const name of ['반격', '혜성을 반격']) {
  const { r, last } = CASES[name], T = plan(r), { w, frames } = readGif(turn(r));
  assert.ok(last.reflect && T.counter != null, '시험하려던 장면이 맞다');
  const at = ms => { let sum = 0; return frames.find(f => (sum += f.ms) > ms).rgb; }, gold = rgb => { let n = 0; for (let y = 100; y < 200; y++) for (let x = 260; x < 415; x++) { const i = (y * w + x) * 3; if (rgb[i] > 240 && rgb[i + 1] > 190 && rgb[i + 2] < 190) n++; } return n; };
  assert.ok(gold(at(T.real(T.counter) + 60)) > gold(at(T.real(T.counter - 420) - 20)) + 1000, `${name}: 금빛 광선이 닿는다`);
}
// 연출을 그린 뒤에도 정지 그림은 그대로이고, 같은 턴은 언제 그려도 같은 그림이다
assert.ok(before.equals(battleFrame(CASES['브레스(화염)'].r, { tick: 1 })), '연출이 다른 그림을 바꾸지 않는다');
assert.ok(turn(CASES.반격.r).equals(turn(CASES.반격.r)), '같은 턴은 같은 그림');
// 토벌 장면은 몬스터가 사라진 채로 끝난다
{ const { r } = CASES.토벌, last = readGif(turn(r)).frames.at(-1).rgb, at = ((200 * 0.8 | 0) * 675 + (337)) * 3; assert.ok(last[at] < 60 && last[at + 1] < 60, '토벌: 몬스터가 부서져 사라진다'); }
// 턴을 계산하기 전의 전투를 모르면(예전 기록) 그리지 않는다 — 부른 쪽이 멈춘 그림으로 보여 준다
assert.strictEqual(turn({ ...CASES.반격.r, prev: null }), null);
console.log(`레이드 연출 테스트 통과 — 기술 ${moves}개의 순서, 그림 ${Object.keys(CASES).length}장(가장 큰 것 ${Math.round(big / 1024)}KB, 가장 오래 걸린 것 ${Math.round(slow)}ms)`);
