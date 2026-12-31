// 턴연출.js — 레이드 한 턴을 움직이는 그림(GIF) 한 장으로 그린다.
// 파티원이 차례로 때리고(맞은 몬스터가 번쩍이고 HP 막대가 깎인다), 몬스터가 웅크렸다가 기술을 터뜨리고, 맞은 카드가 번쩍이며 흔들린다.
// 장면은 모두 그림.js 의 전투 화면을 배경·몸·효과로 나눠 받아 겹치므로, 마지막 장면은 턴 결과 그림과 같다.
//
// 필요한 것: r.prev(이 턴을 계산하기 전의 전투) · battle.lastTurn.steps·mid(전투.js 가 남기는 행동 순서). 없으면 null
const { battleFrame, kit } = require('./그림');
const { rolesOfMonster, moveFx } = require('./전투');
const { record } = require('../공통/움짤');
const { WHITE, clamp01, smooth, easeOut, mix, wash, shake, frameLight, rays } = require('../공통/연출');
const {
  W, H, S, PW, PH, CARD, STEP, MX, MY, BOX, cardX, cardMid, rgb, painter,
  cut, stand, spreadOut, patch, same, reveal, tear, fade,
  label, pop, trail, HP_BAR, ALAT_BAR, memberBar, cardLight, stampOf, stamp, oval, gather, crumble,
} = require('./연출도구');
const { RAMP, chips, flare, ring, strike: blow, tapsOf, heal, shield, meteor } = require('./타격연출');

const LEAD = 160;                            // 첫 장면(고르던 화면 그대로)을 보여 주는 시간
// 파티원 한 명의 차례: [준비하는 시간, 다음 사람까지의 시간]. 맞은 뒤의 여운은 다음 사람의 준비와 겹친다
const BEAT = { hit: [200, 340], big: [400, 640], miss: [200, 300], heal: [160, 440], guard: [80, 240], cast: [160, 440], idle: [40, 160] };
const POISON = 380;                          // 독·즉사 피해가 뜨는 시간
const SETTLE = 560, RAGE = 760, DEATH = 1200;

// 몸을 쓰는 방식 → 기술을 쓰기까지의 시간. 큰 기술은 WARN 만큼 더 뜸을 들인다
//  tackle 맞는 사람의 카드까지 날아가 부딪친다 · leap 화면 밖으로 뛰어올랐다가 내려찍는다 · blink 사라졌다가 맞는 사람 앞에 나타나 벤다
//  burst 제자리에서 부풀며 터뜨린다 · glitch 몸이 깨지며 터뜨린다 · self 자기에게 쓴다
const WIND = { tackle: 300, leap: 520, blink: 360, burst: 300, glitch: 300, self: 200 }, WARN = 220;
const MOTION = { attack: 'tackle', thump: 'tackle', smash: 'leap', curse: 'blink' };
// 효과가 퍼지는 모양 → 카드에 닿기까지의 시간
//  zoom 몬스터에게서 터져 나간다 · inhale 빨려 든다 · fall 위에서 떨어진다 · wave 둥글게 화면을 덮는다 · glitch 화면이 찢기며 바뀐다
const REACH = { zoom: 80, inhale: 120, fall: 160, wave: 160, glitch: 160 };
const SPREAD = {
  absorb: 'inhale', icefall: 'fall', boom: 'wave',
  crash: 'glitch', overclock: 'glitch', deadeye: 'glitch', vuln: 'glitch', killnine: 'glitch', gateway: 'glitch',
  alflame: 'wave', alwater: 'wave', albolt: 'wave', alice: 'wave', aldragon: 'wave',
};
const WAVE = { boom: '#ffe08a', alflame: '#ffd070', alwater: '#d8f4ff', albolt: '#fff6a0', alice: '#f0fbff', aldragon: '#ffd0f0' };
// 화면 전체를 쓰는 큰 장면: 터지기까지 · 터진 뒤 끝까지
const SCENE = { ambush: [680, 2100], comet: [680, 2100], escaton: [1080, 3000] };

// ── 언제 무엇이 일어나는지 ─────────────────────────────────────
function plan(r) {
  const { battle: b, prev } = r, last = b.lastTurn, order = rolesOfMonster(prev.monster), beats = [];
  let t = LEAD, was = { hp: prev.hp, members: prev.members.map(m => m.hp), minions: (prev.minions ?? []).map(m => m.hp) };
  (last.steps ?? []).forEach((now, i) => {
    const me = prev.members.findIndex(m => m.userId === now.by), { role } = prev.members[me], act = now.act ?? {};
    const minion = now.minions.findIndex((hp, k) => hp < was.minions[k]), dealt = minion >= 0 ? was.minions[minion] - now.minions[minion] : Math.max(0, was.hp - now.hp);
    const kind = act.heal ? 'heal' : dealt ? 'hit' : act.label === '방어' ? 'guard' : act.value === 0 || ['빗나감', '헛손질'].includes(act.label) ? 'miss' : act.skill ? 'cast' : 'idle';
    const [lead, next] = BEAT[kind === 'hit' && act.skill ? 'big' : kind];
    beats.push({ at: t, land: t + lead, kind, big: !!act.skill, crit: !!act.crit, step: i + 1, who: me, col: order.indexOf(role), role, minion, value: dealt, was, now });
    t += next;
    was = now;
  });
  const out = { beats, party: t, scene: last.escaton ? 'escaton' : last.ambushLanded ? 'ambush' : last.cometLanded ? 'comet' : null, poison: null, wind: null, strike: null, hit: null, counter: null, rage: null, death: null };
  const key = last.monsterMoveKey, move = key ? prev.monster.moves[key] ?? b.monster.moves[key] : null;
  if (Object.keys(last.poison ?? {}).length || last.doomedIds?.length) { out.poison = t; t += POISON; }
  if (out.scene) {
    const [before, rest] = SCENE[out.scene];
    Object.assign(out, { heavy: true, hits: true, wind: t + 60 });
    out.strike = out.wind + before; out.hit = out.strike + 120; t = out.strike + rest;
  } else if (move || last.defused) {
    out.art = move ? last.monsterFx || moveFx(key, move) : 'dizzy';
    out.spread = SPREAD[out.art] ?? 'zoom';
    out.hits = Object.keys(last.hits).length > 0;
    out.heavy = !!(move?.warn ?? key === 'smash');
    out.motion = !out.hits ? 'self' : MOTION[out.art] ?? (out.spread === 'glitch' ? 'glitch' : 'burst');
    out.wind = t + 60;
    out.strike = out.wind + WIND[out.motion] + (out.heavy && out.motion !== 'leap' ? WARN : 0);
    out.hit = out.strike + (out.motion === 'leap' ? STEP : REACH[out.spread]);
    t = out.hit + SETTLE;
  }
  if (last.reflect && out.hit != null) { out.counter = out.hit + 260; t = Math.max(t, out.counter + 480); }
  if (!prev.rage && b.rage && b.monster.id === prev.monster.id) { out.rage = t; t += RAGE; }
  if (b.hp <= 0) { out.death = t; t += DEATH; }
  out.end = t;
  return out;
}
const turnMs = r => plan(r).end;

// ── 한 턴 ─────────────────────────────────────────────────────
const CURED = { poisonStacks: 0, poisonUntil: 0, chillStacks: 0 }, WASHED = { ...CURED, slowUntil: 0, errorUntil: 0, vulnUntil: 0, doomTurn: 0, doomStacks: 0 }; // 회복약(마신 사람)과 치유의 빛(모두)이 씻어 내는 것들
const FLOAT_AT = [[-150, -8], [150, -34], [-140, 44], [146, 44]]; // 피해 숫자가 뜨는 자리(몬스터 기준)
const MINION_AT = [-172, 172, -262];                              // 부하가 서 있는 자리(몬스터 기준)
const LOST = [255, 232, 196], GAINED = [226, 255, 232], RED = [255, 44, 28];

function turn(r, part) {
  const { prev, battle: b } = r, last = b?.lastTurn;
  if (!prev || !last?.steps || !kit.load()) return null;
  const T = plan(r), p = painter(), n = last.steps.length, order = rolesOfMonster(prev.monster), N = last.turn;
  const alat = prev.monster.theme === 'alat', hpBar = alat ? ALAT_BAR : HP_BAR, energy = prev.monster.theme === 'energy' ? 3 : 1; // energy: 몸에 두른 번개를 몇 가지 모양으로 바꿔 가며 그릴지
  const tint = (c => [c.h ?? '#ffffff', c.o ?? '#ffd070'])(prev.monster.sprite?.palette ?? {}), ramp = [0.35, 0.7, 1].map(k => rgb(tint[1]).map(v => v * k)).concat([rgb(tint[0]), WHITE]); // 몬스터의 색으로 만든 색 단계

  // ── 장면 ── 한 번 그린 것은 기억해 두고 다시 쓴다
  const kept = new Map(), once = (key, make) => { if (!kept.has(key)) kept.set(key, make()); return kept.get(key); };
  const draw = (battle, showingResult, opt, stage = 3) => battleFrame({ ...r, battle, showingResult, escStage: stage, ambushStage: stage }, { turn: N, tick: 1, ...opt });
  // 파티원 k 명이 행동한 뒤의 전투
  const state = (k) => {
    const did = last.steps.slice(0, k), now = did.at(-1), acted = new Set(did.map(s => s.by)), washed = did.some(s => s.act?.heal && s.act.skill), drank = new Set(did.filter(s => s.act?.heal && !s.act.skill).map(s => s.by));
    return {
      ...prev, hp: now?.hp ?? prev.hp,
      members: prev.members.map((m, i) => ({ ...m, hp: now?.members[i] ?? m.hp, ...(washed ? WASHED : drank.has(m.userId) ? CURED : {}), ...(acted.has(m.userId) ? { cooldown: b.members[i].cooldown, potions: b.members[i].potions } : {}) })),
      minions: (prev.minions ?? []).map((m, i) => ({ ...m, hp: now?.minions[i] ?? m.hp })),
      ...(prev.alat && now?.gauge !== undefined ? { alat: { ...prev.alat, gauge: now.gauge } } : {}),
      lastTurn: { turn: N, acts: Object.fromEntries(did.map(s => [s.by, s.act])), hits: {}, effects: {}, poison: {}, monsterDamage: 0 },
    };
  };
  const dealt = prev.hp - (last.steps.at(-1)?.hp ?? prev.hp);
  const mid = () => ({ ...state(n), members: state(n).members.map((m, i) => ({ ...m, hp: last.mid?.[i] ?? m.hp })) }); // 독까지 끝난 뒤
  const casting = () => ({ ...mid(), lastTurn: { ...last, hits: {}, effects: {}, minionTargets: null, monsterHeal: 0, fizzled: false } }); // 몬스터가 기술을 쓰려는 순간
  const ended = T.rage != null ? { ...b, rage: false } : b;        // 턴이 끝난 뒤(분노는 따로 보여 준다)
  // 배경(몬스터의 몸 없이)
  const party = k => once(`party${k}`, () => draw(state(k), false, { clean: true, body: false, count: prev.hp - (last.steps[k - 1]?.hp ?? prev.hp) }));
  const sick = () => (T.poison == null ? party(n) : once('sick', () => draw(mid(), false, { clean: true, body: false, count: dealt })));
  const ready = () => once('ready', () => draw(casting(), true, { fx: false, body: false, count: dealt }));
  const calm = () => once('calm', () => draw(ended, true, { fx: false, body: false }));
  const waiting = () => once('waiting', () => draw(ended, true, { fx: false, body: false, count: dealt })); // 반격이 닿기 전
  // 마지막 모습
  const after = (tick = 1) => once(`after${tick}`, () => draw(ended, true, { tick }));
  const final = () => (T.rage == null ? after() : once('final', () => draw(b, true, { fx: false })));
  // 몸만 오린 것: 파티의 차례 · 기술을 쓰는 자세 · 기술을 쓴 뒤
  const shape = (name, t, make, back) => { const tick = 1 + Math.floor(t / 80) % energy; return once(`${name}${tick}`, () => cut(make(tick), back())); };
  const body = t => shape('body', t, tick => draw(state(0), false, { clean: true, count: 0, tick }), () => party(0));
  const pose = t => shape('pose', t, tick => draw(casting(), true, { fx: false, count: dealt, tick }), ready);
  const calmFull = tick => once(`calmFull${tick}`, () => draw(ended, true, { fx: false, tick }));
  const late = t => shape('late', t, calmFull, calm);
  const morph = () => once('morph', () => !same(pose(0), late(0)));  // 기술을 쓰면 몸이 바뀌는지(투명화 등)
  const cardTop = Math.round((CARD.y - 6) * S);
  const fx = () => once('fx', () => cut(after(), calmFull(1), 0, cardTop)); // 효과만
  const bob = t => Math.sin(t / 900 * Math.PI * 2) * 2;

  // ── 1) 파티의 차례 ──
  function partyTurn(t) {
    const done = T.beats.filter(x => t >= x.land), k = done.at(-1)?.step ?? 0;
    party(k).copy(p.buf);
    let dx = 0, dy = bob(t), flash = 0, squash = 0;
    for (const x of T.beats) for (const tap of tapsOf(x)) { const age = t - tap; if (age >= 0 && age < 120) { flash = Math.max(flash, age < STEP ? 0.6 : 0.15); dx += Math.cos(age / 18) * 5 * (1 - age / 120); } } // 큰 기술의 잔타
    for (const x of done) {
      const age = t - x.land, q = age / 420;
      if (x.now.hp < x.was.hp) trail(p, party(x.step - 1), party(x.step), hpBar, q, LOST);
      if (x.kind === 'heal') x.now.members.forEach((hp, i) => { if (hp > x.was.members[i]) trail(p, party(x.step - 1), party(x.step), memberBar(order.indexOf(prev.members[i].role)), q, GAINED); });
      if (x.kind !== 'hit' || x.minion >= 0) continue;
      const k2 = Math.max(0, 1 - age / 240) * (x.big ? 1.5 : 1);
      flash = Math.max(flash, age < STEP ? 0.9 : age < STEP * 2 ? 0.45 : age < STEP * 3 ? 0.18 : 0); dx += Math.cos(age / 20) * 8 * k2; dy -= 7 * k2;
      squash = Math.max(squash, (x.big ? 0.13 : 0.07) * Math.max(0, 1 - age / 160));
    }
    for (const x of T.beats) if (x.kind === 'hit' || x.kind === 'miss') blow(p, x, t, spotOf(x), 'back');
    stand(p, body(t), { dx, dy, flash, sx: 1 + squash, sy: 1 - squash });
    for (const x of T.beats) act(x, t);
  }
  const spotOf = x => (x.kind === 'miss' ? [MX + 128, MY - 30] : x.minion >= 0 ? [MX + MINION_AT[x.minion % 3], 218] : [MX + [-16, 14, 0, 20][x.step % 4], MY + [6, -10, 12, -4][x.step % 4]]);
  function act(x, t) {
    if (t < x.at || t >= x.land + 700) return;
    const age = t - x.land, i = x.who, spot = spotOf(x);
    if (x.kind === 'hit') {
      blow(p, x, t, spot);
      const [fx0, fy0] = x.minion >= 0 ? [[-46, -34], [46, -34], [-50, 6], [50, 6]][(x.step - 1) % 4] : FLOAT_AT[(x.step - 1) % 4];
      pop(p, x.value.toLocaleString(), spot[0] + fx0, spot[1] + fy0, age, { size: x.crit ? 46 : x.big ? 42 : 34, color: x.crit ? '#ffd23f' : '#ffffff', life: 700 });
      if (x.crit) pop(p, '치명타!', spot[0] + fx0, spot[1] + fy0 - 36, age, { size: 22, color: '#ff9a3c', life: 700 });
    } else if (x.kind === 'miss') {
      const clumsy = x.now.act?.label === '헛손질', at = clumsy ? [cardMid(x.col), CARD.y + 30] : spot;
      if (!clumsy) blow(p, x, t, spot);
      pop(p, x.now.act?.label === '빗나감' || clumsy ? x.now.act.label : '0', at[0], at[1], age, { size: 28, color: '#c8c0b4', life: 460 });
    } else if (x.kind === 'heal') {
      x.now.members.forEach((hp, m) => {
        const c = order.indexOf(prev.members[m].role), up = hp - x.was.members[m];
        if (!x.big && m !== i) return;
        heal(p, c, age, x.step, x.big ? x.role : 'potion'); if (up > 0) pop(p, `+${up}`, cardX(c) + CARD.w - 44, CARD.y + 84, age, { size: 28, color: '#7cff9a', rise: 20, life: 620 });
      });
    }
  }
  // 방어 자세: 몬스터의 기술을 맞을 때까지 카드를 감싼다
  function guards(t) {
    const gone = T.hit == null ? T.party + 200 : T.hit + 200;
    for (const x of T.beats) {
      if (t < x.at || (x.kind !== 'guard' && x.kind !== 'cast')) continue;
      const age = t - x.land, wall = x.role === 'ice' && x.kind === 'cast', cards = wall ? prev.members.map(m => order.indexOf(m.role)) : [x.col];
      for (const c of cards) shield(p, c, age, x.kind === 'guard' ? 'guard' : wall ? 'ice' : 'tank', x.step);
      if (age < 0 || t >= gone) continue;
      const over = T.hit != null && t >= T.hit, power = over ? 1 - (t - T.hit) / 200 : age < 120 ? 1 : 0.62 + 0.12 * Math.sin(age / 130);
      const color = x.kind === 'guard' ? [120, 190, 255] : wall ? [190, 240, 255] : [255, 206, 90];
      for (const c of cards) { const block = over && targets.some(g => g.c === c && g.dmg); cardLight(p, c, block ? mix(color, WHITE, 0.6) : color, { line: 3, reach: block ? 20 : 13, power: 0.6, alpha: power }); } // 막아 내는 순간 하얗게 번쩍인다
    }
  }

  // ── 2) 독·즉사 ──
  function sickness(t) {
    const age = t - T.poison - 60;
    (age < 0 ? party(n) : sick()).copy(p.buf);
    stand(p, body(t), { dy: bob(t) });
    if (age < 0) return;
    prev.members.forEach((m) => {
      const c = order.indexOf(m.role), dmg = last.poison?.[m.userId], color = m.poisonStatus?.color ? '#ffb070' : '#d7a3ff';
      if (!dmg && !last.doomedIds?.includes(m.userId)) return;
      trail(p, party(n), sick(), memberBar(c), age / 380, LOST);
      cardLight(p, c, rgb(dmg ? color : '#ff3a4a'), { line: 3, reach: 14, power: 0.6, alpha: Math.sin(Math.PI * clamp01(age / 320)) });
      if (dmg) pop(p, `-${dmg}`, cardX(c) + CARD.w - 38, CARD.y + 108, age, { size: 28, color, rise: 12, life: 420 });
    });
  }

  // ── 3) 몬스터의 차례 ──
  const targets = prev.members.map((m, i) => ({ c: order.indexOf(m.role), uid: m.userId, dmg: last.hits[m.userId] || 0, was: last.mid?.[i] ?? 0, now: b.members[i].hp }));
  const thrown = targets.filter(x => last.minionTargets?.[x.uid]), aimed = targets.filter(x => x.dmg && !last.minionTargets?.[x.uid]);
  const hitX = aimed.length === 1 ? cardMid(aimed[0].c) - MX : 0;   // 한 명만 노린 기술이면 그 카드 쪽
  // 몸의 자세 하나: { layer, dx, dy, sx, sy, … }. fast 면 조금 전 모습이 잔상으로 겹친다
  function crouch(t) { // 기술을 쓰기 전
    const ms = t - T.wind, len = T.strike - T.wind, u = clamp01(ms / len), k = smooth(u), shiver = T.heavy ? (Math.floor(t / STEP) % 2 ? 3 : -3) * k : 0;
    if (T.motion === 'tackle') return { layer: pose(t), dy: -26 * easeOut(u, 2), sx: 1 + 0.05 * k, sy: 1 - 0.07 * k };
    if (T.motion === 'leap') {
      if (ms < 200) { const q = easeOut(ms / 160, 2); return { layer: body(t), dx: shiver, sx: 1 + 0.2 * q, sy: 1 - 0.3 * q }; }
      if (ms < 360) { const q = ((ms - 160) / 200) ** 1.2; return { layer: body(t), dy: -340 * q, sx: 0.84, sy: 1.26, fast: true }; }
      const q = clamp01((ms - len + 120) / 120);
      return ms < len - 120 ? null : { layer: body(t), dy: -340 * (1 - q), sx: 0.86, sy: 1.24, fast: true };
    }
    if (T.motion === 'blink') {
      if (ms < 160) { const q = ms / 160; return { layer: pose(t), dy: -16 * q, sx: 1 - 0.3 * q, sy: 1 + 0.2 * q, alpha: 1 - q, flash: 0.6 * q }; }
      const q = clamp01((ms - 220) / (len - 220));
      return ms < 220 ? null : { layer: pose(t), dx: hitX, dy: 84, sx: 1.3 - 0.2 * q, sy: 1.3 - 0.2 * q, alpha: q, flash: 0.6 * (1 - q) };
    }
    if (T.motion === 'glitch') { const f = Math.floor(t / STEP); return { layer: pose(t), torn: (T.heavy ? 26 : 16) * k * (f % 3 ? 0.35 : 1), seed: f, flash: f % 4 ? 0 : 0.3 * k, tint: RED }; }
    if (T.motion === 'self') return { layer: pose(t), sx: 1 + 0.05 * k, sy: 1 - 0.07 * k };
    return { layer: pose(t), dx: shiver, dy: -12 * k, sx: 1 - 0.08 * k, sy: 1 + 0.1 * k, flash: T.heavy ? 0.4 * k * (0.6 + 0.4 * Math.sin(t / 45)) : 0, tint: rgb(tint[0]) };
  }
  function lunge(t) { // 쓴 뒤. 460ms 안에 제자리로 돌아온다
    const a = t - T.strike, layer = pose(t), back = clamp01((a - 180) / 280), spring = Math.sin(back * Math.PI * 2) * 0.06 * (1 - back);
    if (T.motion === 'self') { const k = Math.sin(Math.PI * clamp01(a / 280)); return { layer, sx: 1 + 0.09 * k, sy: 1 + 0.09 * k, flash: 0.5 * Math.max(0, 1 - a / 120) }; }
    if (T.motion === 'tackle') {
      const X = hitX * 0.8, Y = 128;
      if (a < 80) { const k = (a + STEP) / 120; return { layer, dx: X * k, dy: -26 + (Y + 26) * k * k, sx: 0.95, sy: 1.1, fast: true }; }
      if (a < 180) return { layer, dx: X, dy: Y, sx: 1.2, sy: 0.8 };
      const k = 1 - easeOut(back, 2.2);
      return { layer, dx: X * k, dy: Y * k - Math.sin(back * Math.PI) * 26, sx: 1 + 0.2 * k ** 2 - spring, sy: 1 - 0.2 * k ** 2 + spring };
    }
    if (T.motion === 'leap') { const k = a < 100 ? 1 : 1 - easeOut((a - 100) / 260, 2), bounce = Math.sin(clamp01((a - 100) / 320) * Math.PI * 2) * 0.07 * (1 - clamp01((a - 100) / 320)); return { layer, sx: 1 + 0.26 * k - bounce, sy: 1 - 0.3 * k + bounce }; }
    if (T.motion === 'blink') {
      if (a < 180) { const k = clamp01((a + STEP) / 100); return { layer, dx: hitX, dy: 84 + 44 * k * k, sx: 1.1, sy: 1.1, fast: a < 80 }; }
      if (a < 280) { const q = (a - 180) / 100; return { layer, dx: hitX, dy: 128 - 30 * q, sx: 1.1 - 0.3 * q, sy: 1.1 + 0.1 * q, alpha: 1 - q, flash: 0.5 * q }; }
      const q = clamp01((a - 280) / 160);
      return { layer, sx: 0.8 + 0.2 * q, sy: 1.15 - 0.15 * q, alpha: q, flash: 0.6 * (1 - q) };
    }
    if (T.motion === 'glitch') { const f = Math.floor(a / STEP), k = Math.max(0, 1 - a / 320); return { layer, torn: 30 * k, seed: f + 7, flash: a < STEP ? 0.8 : a < STEP * 2 ? 0.3 : 0, tint: a < STEP ? WHITE : RED }; }
    const k = a < 120 ? 1 : 1 - easeOut((a - 120) / 300, 2);
    return { layer, dy: 10 * k, sx: 1 + (T.heavy ? 0.24 : 0.16) * k - spring, sy: 1 + (T.heavy ? 0.16 : 0.1) * k + spring, flash: a < STEP ? 0.6 : a < STEP * 2 ? 0.25 : 0 };
  }
  // 몸으로 들이받은 자리
  function slam(x, y, age) {
    if (age < 0 || age >= 320) return;
    if (age < STEP * 3) flare(p, x, y, [70, 96, 60][Math.floor(age / STEP)], ramp, 0.2, [1.1, 0.9, 0.55][Math.floor(age / STEP)]);
    ring(p, x, y, 40 + 110 * easeOut(age / 280, 2.2), ramp, { flat: 0.4, thick: 0.3, power: 1 - age / 280 });
    chips(p, x, y, age, ramp, { n: 18, far: 120, drop: 60, seed: N });
  }
  function put(t, at) { // 몸 하나를 찍는다. 빠른 움직임이면 조금 전 모습을 흐리게 먼저 깐다
    const m = at(t);
    if (m?.fast) for (const [lag, alpha] of [[STEP * 0.8, 0.22], [STEP * 0.4, 0.45]]) { const g = at(t - lag); if (g?.fast) stand(p, g.layer, { ...g, alpha, flash: 0.35 }); }
    if (m) stand(p, m.layer, m);
    return m;
  }
  function monsterTurn(t) {
    const a = t - T.strike, age = t - T.hit;
    if (t < T.wind) { sick().copy(p.buf); stand(p, body(t), { dy: bob(t) * (1 - clamp01((t - T.wind + 60) / 60)) }); return; }
    if (a < 0) {
      const u = (t - T.wind) / (T.strike - T.wind);
      ready().copy(p.buf);
      if (T.motion === 'leap' && u > 0.55) { const k = (u - 0.55) / 0.45; for (const [w, c, al] of [[1, '#ff4a2a', 0.2], [0.7, '#ff8a4a', 0.22]]) oval(p, MX, MY + 62, (40 + 120 * k) * w, (9 + 22 * k) * w, c, al + 0.18 * k); } // 떨어질 자리
      put(t, crouch);
      if ((T.heavy && T.motion !== 'leap') || T.motion === 'self') gather(p, u, tint);
      bananas(t);
      return;
    }
    if (a >= 460) shine(t);
    else {
      ready().copy(p.buf);
      if (age >= 0) { const early = T.counter != null && t < T.counter; patch(p, early ? waiting() : calm(), 0, 0, W, CARD.y - 8); if (early) patch(p, ready(), 0, 0, W, BOX.y0 - 2); } // 배지·회복량이 생긴다(반격으로 깎일 HP 는 아직 그대로)
      if (T.spread !== 'wave' && T.spread !== 'glitch') for (const x of targets) card(x, t);
      const m = put(t, lunge);
      if (morph()) stand(p, late(t), { ...m, alpha: clamp01((a - STEP) / 200) * (m.alpha ?? 1) });
      const s = a < STEP ? 0.35 : a < STEP * 2 ? 0.7 : a < STEP * 3 ? 0.95 : a < STEP * 4 ? 1.06 : 1;
      if (T.spread === 'wave') { const bolt = T.art === 'albolt' && hitX; reveal(p, after(), MX + (bolt || 0), bolt ? 300 : MY + 20, 900 * clamp01((a + STEP) / 240) ** 1.5, rgb(WAVE[T.art] ?? '#ffffff'), 44); }
      else if (T.spread === 'glitch') { const k = clamp01((a + STEP) / 220); tear(p, after(), k, Math.floor(a / STEP) + N * 7, a < 320 ? 34 * (1 - a / 400) : 0); }
      else if (T.motion === 'tackle' || T.motion === 'blink') spreadOut(p, fx(), MX * S, MY * S, 1, { dx: (m.dx ?? 0) * S, dy: (m.dy ?? 0) * S, y1: cardTop, alpha: clamp01(a / 160) * (m.alpha ?? 1) });
      else if (T.spread === 'inhale') spreadOut(p, fx(), MX * S, MY * S, 1 + 0.9 * (1 - smooth(a / 200)), { y1: cardTop, alpha: clamp01(a / 120 + 0.2) });
      else if (T.spread === 'fall') spreadOut(p, fx(), MX * S, MY * S, 1, { dy: -190 * S * (1 - clamp01((a + STEP) / 160)) ** 1.4, y0: Math.round((BOX.y0 + 2) * S), y1: cardTop });
      else spreadOut(p, fx(), MX * S, MY * S, s, { y1: cardTop });
      if (T.motion === 'tackle' && a >= 80) slam(MX + hitX * 0.9, CARD.y + 36, a - 80);
    }
    for (const x of targets) mark(x, t);
    bananas(t);
    if (last.monsterHeal && age >= 0) trail(p, ready(), calm(), hpBar, age / 520, GAINED);
    counter(t);
    if (T.heavy && a < STEP * 2) wash(p, [255, 240, 220], a < STEP ? 0.5 : 0.2);
    if (T.hits && age >= 0 && age < 280) { const k = (T.heavy ? 9 : T.motion === 'tackle' ? 3 : 4) * (1 - age / 280), f = Math.floor(age / STEP); shake(p, (f % 2 ? -k : k) * S, (f % 3 - 1) * k * 0.6 * S); }
  }
  // 다 퍼진 뒤의 모습. 용뢰를 두른 몬스터와 브레스는 조금 더 일렁인다
  function shine(t) {
    const a = t - T.strike - 460, live = energy > 1 || (alat && T.spread === 'wave');
    after(live && t < T.end - STEP ? 1 + Math.floor(a / 80) % 3 : 1).copy(p.buf);
    if (T.counter != null && t < T.counter) patch(p, ready(), 0, 0, W, BOX.y0 - 2);
  }
  const landing = x => T.hit + 24 * Math.abs(x.c - 1.5);
  // 카드 한 장: 맞는 순간 결과 모습으로 바뀌며 흔들린다
  function card(x, t) {
    const age = t - (x.dmg ? landing(x) : T.hit + 40);
    if (age < 0) return;
    const k = x.dmg ? 9 * Math.max(0, 1 - age / 220) : 0;
    patch(p, after(), cardX(x.c) - 6, CARD.y - 12, CARD.w + 12, CARD.h + 18, (Math.floor(age / STEP) % 2 ? -k : k), 0);
  }
  // 맞은 카드 위의 번쩍임과 튀는 피해 숫자
  function mark(x, t) {
    const age = t - landing(x);
    if (age < 0) return;
    if (x.now !== x.was && !T.scene) trail(p, ready(), after(), memberBar(x.c), age / 480, x.now < x.was ? LOST : GAINED);
    if (!x.dmg) return;
    if (age < STEP * 3) p.roundRect(cardX(x.c), CARD.y, CARD.w, CARD.h, 14, x.now <= 0 ? '#ff4030' : '#ffffff', [0.8, 0.42, 0.16][Math.floor(age / STEP)]);
    if (age < STEP * 5) label(p, `-${x.dmg}`, cardX(x.c) + CARD.w - 38, CARD.y + 78, 24 * [2.3, 2, 1.6, 1.3, 1.12][Math.floor(age / STEP)], '#ff5a45');
  }
  // 부하가 던진 바나나가 포물선으로 날아간다
  function bananas(t) {
    const k = (t - T.hit + 280) / 280;
    if (!thrown.length || k <= 0 || k >= 1) return;
    const alive = MINION_AT.filter((_, i) => (last.steps.at(-1)?.minions[i] ?? prev.minions?.[i]?.hp) > 0);
    thrown.forEach((x, i) => { const x0 = MX + (alive[i % alive.length] ?? 0), x1 = cardMid(x.c) + 40; stamp(p, stampOf('banana', kit.banana(), 6), x0 + (x1 - x0) * k, 222 + (CARD.y + 110 - 222) * k - Math.sin(k * Math.PI) * 80, { turn: k * 11 }); });
  }
  // 도발한 수호자의 반격: 방패가 몬스터에게 날아가 부딪친다
  function counter(t) {
    if (T.counter == null || t < T.counter - 200) return;
    const me = prev.members.find(m => m.userId === last.reflect.userId), x = { at: T.counter - 200, land: T.counter, role: me.role, col: order.indexOf(me.role), big: true, step: 2 }, age = t - T.counter;
    blow(p, { ...x, kind: 'hit' }, t, [MX, MY]);
    if (age >= 0) trail(p, ready(), calm(), hpBar, age / 420, LOST);
    pop(p, last.reflect.value.toLocaleString(), MX + 150, MY - 30, age, { size: 42, life: 480 }); pop(p, '반격!', MX + 150, MY - 66, age, { size: 22, color: '#8fc4ff', life: 480 });
  }

  // ── 화면 전체를 쓰는 장면 ── 습격·혜성(하늘에서 떨어져 폭발)과 에스카톤(모았다가 화면을 삼키는 빛)
  const land = stage => (stage === 3 ? after() : once(`land${stage}`, () => draw(ended, true, {}, stage)));
  function falling(t) {
    const u = (t - T.wind) / (T.strike - T.wind), quake = Math.floor(t / STEP) % 2 ? 1 : -1;
    if (T.scene === 'ambush') { // 하늘에 떠 있던 불덩이를 오려 몬스터에게 떨어뜨린다
      const omen = intent => once(`omen-${intent}`, () => draw({ ...mid(), intent }, false, { clean: true, body: false, count: dealt })), clear = omen('attack'), sky = once('sky', () => cut(omen('ambush'), clear)), k = u ** 2.2; // 예고 없이 떨어질 때도 하늘의 불덩이가 보이게 직접 그린다
      clear.copy(p.buf);
      wash(p, [150, 14, 6], 0.32 * u);
      stand(p, body(t), { dx: quake * 4 * u, sy: 1 - 0.2 * k, sx: 1 + 0.1 * k, flash: 0.5 * k, tint: [255, 150, 90] });
      spreadOut(p, sky, (MX + 188) * S, 104 * S, 1 + 0.7 * k, { dx: -188 * k * S, dy: 118 * k * S });
    } else { // 하늘의 점이 이쪽으로 다가오며 커진다
      sick().copy(p.buf);
      wash(p, [150, 14, 6], 0.34 * u);
      meteor(p, MX, 176 + 40 * u ** 2, 12 + 190 * u ** 2.8, t, u);
    }
    if (u > 0.35) shake(p, quake * 7 * (u - 0.35) * S, 0);
  }
  function charging(t) {
    const ms = t - T.wind, u = ms / (T.strike - T.wind), k = smooth(ms / 200);
    if (k < 1) { sick().copy(p.buf); stand(p, body(t)); const from = Buffer.from(p.buf); fade(p, from, land(0), k); } else land(0).copy(p.buf);
    rays(p, MX * S, 230 * S, [255, 190, 110], 0.55 * u ** 1.5, t / 160, { beams: 10, reach: 520 });
    gather(p, (ms % 540) / 540, ['#fff0c0', '#ff9a4a']); gather(p, ((ms + 270) % 540) / 540, ['#ffe0a0', '#ff6a2a']);
    wash(p, [255, 236, 200], 0.4 * u ** 4);
    if (u > 0.3) shake(p, (Math.floor(t / STEP) % 2 ? 1 : -1) * 8 * (u - 0.3) * S, (Math.floor(t / STEP) % 3 - 1) * 3 * (u - 0.3) * S);
  }
  function impact(t) {
    const a = t - T.strike, esc = T.scene === 'escaton';
    if (esc) { // 방출(1) → 식음(2) → 여운(3)
      if (a < 1240) land(1).copy(p.buf); else if (a < 1840) fade(p, land(1), land(2), (a - 1240) / 600); else if (a < 2200) land(2).copy(p.buf); else if (a < 2800) fade(p, land(2), land(3), (a - 2200) / 600); else land(3).copy(p.buf);
    } else if (a < 1160) land(0).copy(p.buf); else if (a < 1800) fade(p, land(0), land(3), (a - 1160) / 640); else land(3).copy(p.buf); // 폭발(0) → 잔잔함(3)
    if (a < 1100) { chips(p, MX, MY + 22, a - 80, RAMP.fire, { n: 46, far: 420, seed: N, drop: 200, life: 900, size: 3 }); if (!esc) for (const x of targets) mark(x, t); } // 에스카톤의 빛은 카드까지 덮는다
    if (a < 160) wash(p, WHITE, [0.96, 0.7, 0.4, 0.16][Math.floor(a / STEP)]);
    if (a < 480) { const k = 15 * (1 - a / 480), f = Math.floor(a / STEP); shake(p, (f % 2 ? -k : k) * S, (f % 3 - 1) * k * 0.7 * S); }
  }

  // ── 4) 분노 ──
  function fury(t) {
    const u = (t - T.rage) / RAGE, glow = { cx: MX * S, cy: (BOX.y0 + BOX.y1) / 2 * S, w: (BOX.x1 - BOX.x0) * S, h: (BOX.y1 - BOX.y0) * S, r: 11 }, light = { line: 2, reach: 30, power: 0.5 };
    if (u < 0.52) {
      const k = u / 0.52;
      after().copy(p.buf); patch(p, calm(), BOX.x0, BOX.y0, BOX.x1 - BOX.x0, BOX.y1 - BOX.y0);
      stand(p, late(t), { dx: (Math.floor(t / STEP) % 2 ? 5 : -5) * k, flash: 0.75 * k, tint: RED, sx: 1 + 0.06 * k, sy: 1 + 0.06 * k });
      frameLight(p, glow, RED, { ...light, alpha: k });
      return;
    }
    const k = (u - 0.52) / 0.48;
    final().copy(p.buf);
    if (k < 0.4) wash(p, RED, 0.6 * (1 - k / 0.4));
    frameLight(p, glow, RED, { ...light, alpha: 1 - k });
    if (k < 0.5) { const m = 7 * (1 - k * 2); shake(p, (Math.floor(t / STEP) % 2 ? m : -m) * S, 0); }
  }

  // ── 5) 토벌 ──
  function death(t) {
    const a = t - T.death, layer = T.strike != null ? late(t) : body(t);
    (T.strike != null ? calm() : party(n)).copy(p.buf);
    if (a < 440) { const f = Math.floor(a / STEP); stand(p, layer, { dx: (f % 2 ? 6 : -6), flash: f % 4 < 2 ? 0.9 : 0.25 }); } else {
      crumble(p, layer, (a - 440) / (DEATH - 440));
      const b0 = a - 440;
      if (b0 < STEP * 4) flare(p, MX, MY, [110, 170, 140, 80][Math.floor(b0 / STEP)], RAMP.gold, 0, [1.3, 1.1, 0.8, 0.5][Math.floor(b0 / STEP)]);
      if (b0 < 360) ring(p, MX, MY + 10, 60 + 200 * easeOut(b0 / 360, 2.2), RAMP.gold, { flat: 0.5, thick: 0.24, power: 1 - b0 / 360 });
      chips(p, MX, MY, b0, RAMP.gold, { n: 34, far: 230, seed: 3, drop: 70, life: 700, size: 3 });
    }
    if (T.strike == null) for (const x of T.beats) act(x, t);
  }

  function compose(t) {
    if (T.death != null && t >= T.death) return death(t);
    if (T.rage != null && t >= T.rage) return fury(t);
    if (T.wind != null && t >= T.wind - 60) {
      if (!T.scene || t < T.wind) monsterTurn(t); else if (t >= T.strike) return impact(t); else if (T.scene === 'escaton') charging(t); else falling(t);
      if (t < T.wind + 200) for (const x of T.beats) if (x.kind === 'hit') act(x, t);
    } else if (T.poison != null && t >= T.poison) sickness(t);
    else partyTurn(t);
    guards(t);
  }

  // ── 그림으로 묶기 ──
  // 화면 색이 통째로 바뀌는 기술은 그 순간부터 색표를 다시 고른다. 화면 전체를 쓰는 장면은 두 배 간격으로 그려 크기를 줄인다
  const last1 = () => (T.death == null ? [final(), final()] : []);
  const sample = times => times.filter(t => t != null && t < T.end).map(t => { compose(t); return Buffer.from(p.buf); }), from = (t, ...later) => (t == null ? [] : later.map(ms => t + ms));
  const split = T.scene ? T.wind : ['wave', 'glitch'].includes(T.spread) ? T.strike : null;
  const before = [0, ...T.beats.map(x => x.land + STEP), ...from(T.poison, 160), ...from(T.wind, 160)], ending = [...from(T.rage, 320), ...from(T.death, 520)];
  const strike = T.scene ? [T.strike - STEP * 2, ...from(T.strike, 160, 700, 1500, 2300)] : [...from(T.strike, STEP), ...from(T.hit, STEP, 300)];
  const slow = t => T.scene && t >= T.wind && t < T.strike + SCENE[T.scene][1] && !(t >= T.strike && t < T.strike + 160);
  const shots = [], looks = [[0, () => (split == null ? [...sample([...before, ...strike, ...ending]), ...last1()] : sample(before))]];
  for (let t = 0, ms; t < T.end; t += ms) {
    if (split != null && t >= split && looks.length === 1) looks.push([shots.length, () => [...sample([split + 80, ...strike, ...ending]), ...last1()]]);
    const at = t;
    ms = Math.min(slow(t) ? 100 : STEP, T.end - t);
    shots.push([ms, () => { compose(at); return p.buf; }]);
  }
  if (T.death == null) shots.push([STEP, final]);
  return record(PW, PH, { lossy: 60, part }, shots, looks);
}

module.exports = { plan, turnMs, turn };
