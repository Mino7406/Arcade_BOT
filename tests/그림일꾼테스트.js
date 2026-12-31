// 그림 일꾼 테스트: node tests/그림일꾼테스트.js — 일꾼이 그린 그림이 직접 그린 것과 같은지, 일꾼이 죽어도 그림이 나오는지, 그리는 동안 봇이 멈추지 않는지
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..');
const painter = require(path.join(root, 'handlers', '공통', '그림일꾼.js'));
const { renderLol } = require(path.join(root, 'handlers', '전적', '롤그림.js'));
const { summarize } = require(path.join(root, 'handlers', '전적', '집계.js'));
const { ALL_MONSTERS, ROLE_ORDER, createBattle, choose, resolveTurn } = require(path.join(root, 'handlers', '레이드', '전투.js'));
const { turn } = require(path.join(root, 'handlers', '레이드', '턴연출.js'));

const NOW = 1.8e12;
const matches = [0, 1, 2, 3, 4].map(i => ({ id: `M${i}`, ts: NOW - (i + 1) * 5e6, dur: 1500, queue: 420, win: i % 2 === 0, champ: 'Ahri', champId: 1, k: 5, d: 3, a: 6, cs: 200, lvl: 16, items: [0, 0, 0, 0, 0, 0, 0], spells: [4, 14], keystone: 0, subStyle: 0, vision: 1, pos: 'MIDDLE', multi: 0, teamKills: 20 }));
const view = { name: '일꾼', tag: 'KR1', level: 10, queue: 'all', now: NOW, solo: null, flex: null, summary: summarize(matches), matches, form: matches.map(m => m.win), icons: {}, names: {} };
const isPng = b => Buffer.isBuffer(b) && b.subarray(1, 4).toString() === 'PNG';

(async () => {
  assert.ok((await painter.paint('lol', view)).equals(renderLol(view)), '일꾼을 띄우기 전에는 직접 그린다');
  painter.start();
  const drawn = await painter.paint('lol', view);
  assert.ok(drawn.equals(renderLol(view)), '일꾼이 그린 그림도 직접 그린 것과 같다');

  // 모든 몬스터의 모집·전투·결과: 넘길 수 없는 값(메시지·타이머·함수)이 섞여 있어도 일꾼이 그린다
  const complaints = [], { error } = console;
  console.error = (...a) => complaints.push(a.join(' '));
  for (const monster of ALL_MONSTERS) {
    const party = ROLE_ORDER.map((role, i) => ({ userId: `u${i}`, name: `유저${i}`, role }));
    const battle = createBattle(monster, party, () => 0.5);
    const r = { monster, party, battle, battleStartedAt: NOW, endedAt: NOW + 60_000, showingResult: false, message: { edit() {} }, timer: setTimeout(() => {}, 0), flushWaiters: [() => {}] };
    assert.ok(isPng(await painter.paint('raidRecruit', r)), `${monster.name} 모집`);
    battle.members.forEach(m => choose(battle, m.userId, 'attack'));
    resolveTurn(battle);
    r.showingResult = true;
    assert.ok(isPng(await painter.paint('raidBattle', r)), `${monster.name} 전투`);
    assert.ok(isPng(await painter.paint('raidEnd', r, 'clear', party.map(m => ({ userId: m.userId, xp: 100, mvp: false })))), `${monster.name} 결과`);
  }
  assert.deepStrictEqual(complaints, [], '직접 그리기로 넘어간 적이 없어야 한다');

  // 레이드 한 턴의 움직이는 그림: 턴을 계산하기 전의 전투까지 넘어간다. 위장 중에만 있는 습격 기술도 일꾼이 알아본다
  const boss = ALL_MONSTERS.find(m => m.ambush), slime = ALL_MONSTERS.find(m => m.id === 'slime');
  for (const [name, options, intent] of [['보통', {}, 'attack'], ['습격', { boss }, 'ambush']]) {
    const party = ROLE_ORDER.map((role, i) => ({ userId: `u${i}`, name: `유저${i}`, role })), battle = createBattle(slime, party, () => 0.5, options);
    battle.intent = intent;
    const { monster, ...rest } = battle, prev = { ...structuredClone(rest), monster };
    resolveTurn(battle, () => 0.5);
    const r = { monster: battle.monster, party, battle, prev, showingResult: true, message: { edit() {} } };
    assert.ok((await painter.paint('raidTurn', r)).equals(Buffer.concat([0, 1, 2].map(k => turn(r, [k, 3])))), `${name} 턴: 세 일꾼이 나눠 그린 것과 직접 그린 것이 같다`);
  }

  // 그리는 동안 봇 스레드가 돌아간다
  let ticks = 0, last = performance.now(), worst = 0;
  const beat = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; ticks++; }, 5);
  const maps = require('../handlers/매치/맵'), spin = () => painter.paint('mapSpin', 'valorant', maps.reelPlan('valorant', 'ascent'));
  const [gif] = await Promise.all([spin(), ...Array.from({ length: 10 }, () => painter.paint('lol', view))]);
  clearInterval(beat);
  assert.strictEqual(gif.toString('latin1', 0, 6), 'GIF89a', '움직이는 그림도 일꾼이 그린다');
  for (const args of [['mapSpin', 'valorant', null], ['compareSpin', null]]) await assert.rejects(painter.paint(...args), '움직이는 그림은 못 그리면 봇 스레드에서 다시 그리지 않고 오류를 돌려준다');
  assert.ok(ticks > 5 && worst < 100, `그리는 동안 봇이 멈추지 않아야 함(최대 ${worst.toFixed(0)}ms, ${ticks}번)`);

  // 일꾼이 그리다 오류를 내거나 죽으면 직접 그린다
  assert.ok(isPng(await painter.paint('lol', { ...view, toJSON() {} })), '넘길 수 없는 값이 있으면 직접 그린다');
  const pending = painter.paint('lol', view);
  painter.stop();
  assert.ok(isPng(await pending), '그리던 일꾼이 꺼져도 그림이 나온다');
  assert.ok(complaints.length >= 2, '직접 그린 이유를 남긴다');
  console.error = error;
  console.log(`통과 — 몬스터 ${ALL_MONSTERS.length}종, 그리는 동안 최대 멈춤 ${worst.toFixed(0)}ms`);
  process.exit(0);
})().catch(err => { process.stderr.write(`${err.stack}\n`); process.exit(1); });
