// 턴연출.js — 레이드 한 턴을 움직이는 그림(GIF) 한 장으로 그린다.
// 파티원이 차례로 때리고(맞은 몬스터가 번쩍이고 HP 막대가 깎인다), 몬스터가 웅크렸다가 기술을 터뜨리고, 맞은 카드가 번쩍이며 흔들린다.
// 배경·몸은 그림.js 의 전투 화면에서 나눠 받고, 그 위의 효과는 도트로 그린다(파티원은 타격연출.js, 몬스터의 기술은 기술연출.js).
// 효과가 다 걷히면 턴 결과 그림(기술 효과를 뺀 것)에서 멈춘다.
//
// 필요한 것: r.prev(이 턴을 계산하기 전의 전투) · battle.lastTurn.steps·mid(전투.js 가 남기는 행동 순서). 없으면 null
const { battleFrame, kit } = require('./그림');
const { rolesOfMonster, moveFx, isIntentHidden } = require('./전투');
const { record } = require('../공통/움짤');
const { WHITE, clamp01, smooth, easeOut, mix, wash, shake, frameLight } = require('../공통/연출');
const {
  W, H, S, PW, PH, CARD, STEP, MX, MY, BOX, cardX, cardMid, rgb, painter,
  cut, stand, patch, same, tear, fade, label, pop, trail, HP_BAR, ALAT_BAR, memberBar, cardLight,
} = require('./연출도구');
const { TAU, RAMP, dots, noise, cloud, ray, chips, flare, ring, orb, bolt, jagged, plus, blaze, weapon, wave, inhale, seep, dissolve } = require('./도트효과');
const { strike: blow, shove, tapsOf, kindle, heal, shield, block } = require('./타격연출');
const skill = require('./기술연출');
const sky = require('./낙하연출');
const { ELEMENT } = skill;

const LEAD = 160;                            // 첫 장면(고르던 화면 그대로)을 보여 주는 시간
// 파티원 한 명의 차례: [준비하는 시간, 다음 사람까지의 시간]. 맞은 뒤의 여운은 다음 사람의 준비와 겹친다
const BEAT = { hit: [260, 390], big: [440, 660], miss: [260, 370], heal: [160, 340], guard: [80, 200], cast: [160, 340], stance: [160, 460], mend: [260, 960], idle: [40, 160] }; // big 때리는 스킬 · stance 지키는 스킬 · mend 모두를 회복하는 스킬(빛이 다 걷힌 뒤에 넘어간다)
const POISON = 380;                          // 독·즉사 피해가 뜨는 시간
const SETTLE = 560, RAGE = 760, DEATH = 1200;
// 이 파일과 효과가 재는 시간이 실제로 흐르는 빠르기. 때리고 맞는 모습을 눈으로 따라갈 수 있게 천천히 돌린다(1 보다 작으면 느리다)
const PACE = { party: 0.62, skill: 0.52, monster: 0.74 };

// 몸을 쓰는 방식 → 기술을 쓰기까지의 시간. 큰 기술은 WARN 만큼 더 뜸을 들인다
//  tackle 맞는 사람의 카드까지 날아가 부딪친다 · leap 화면 밖으로 뛰어올랐다가 내려찍는다 · blink 사라졌다가 맞는 사람 앞에 나타나 벤다
//  burst 제자리에서 부풀며 터뜨린다 · glitch 몸이 깨지며 터뜨린다 · self 자기에게 쓴다
const FLY = 140; // 돌진하는 몸이 카드에 부딪치기까지
const WIND = { tackle: 300, leap: 520, blink: 360, burst: 300, glitch: 300, self: 200 }, WARN = 220;
const MOTION = { attack: 'tackle', thump: 'tackle', smash: 'leap', curse: 'blink' };
// 효과가 퍼지는 모양. 카드에 닿기까지의 시간은 기술마다 기술연출.js 의 reach
//  dots 도트로 그린 효과가 날아간다(기술연출.js) · wave 알바트리온의 기술이 화면을 덮는다 · glitch 블랙월의 해킹으로 화면이 찢긴다
const REACH = { dots: 80, wave: 200, glitch: 160 };
const SPREAD = {
  crash: 'glitch', overclock: 'glitch', deadeye: 'glitch', vuln: 'glitch', killnine: 'glitch', gateway: 'glitch',
  alflame: 'wave', alwater: 'wave', albolt: 'wave', alice: 'wave', aldragon: 'wave',
};
// 화면 전체를 쓰는 큰 장면: 터지기까지 · 터진 뒤 끝까지 · 장면 사이 간격(화면이 통째로 바뀌는 동안은 조금 넓혀 크기를 줄인다)
const SCENE = { ambush: [760, 2300, 60], comet: [760, 2300, 60], escaton: [1080, 3000, 80] };

// ── 언제 무엇이 일어나는지 ─────────────────────────────────────
function plan(r) {
  const { battle: b, prev } = r, last = b.lastTurn, order = rolesOfMonster(prev.monster), beats = [];
  let t = LEAD, was = { hp: prev.hp, members: prev.members.map(m => m.hp), minions: (prev.minions ?? []).map(m => m.hp) };
  (last.steps ?? []).forEach((now, i) => {
    const me = prev.members.findIndex(m => m.userId === now.by), { role } = prev.members[me], act = now.act ?? {};
    const minion = now.minions.findIndex((hp, k) => hp < was.minions[k]), dealt = minion >= 0 ? was.minions[minion] - now.minions[minion] : Math.max(0, was.hp - now.hp);
    const kind = act.heal ? 'heal' : dealt ? 'hit' : act.label === '방어' ? 'guard' : act.value === 0 || ['빗나감', '헛손질'].includes(act.label) ? 'miss' : act.skill ? 'cast' : 'idle';
    const [lead, next] = BEAT[!act.skill ? kind : kind === 'hit' ? 'big' : kind === 'heal' ? 'mend' : kind === 'cast' ? 'stance' : kind];
    beats.push({ at: t, next: t + next, land: t + lead, kind, big: !!act.skill, crit: !!act.crit, step: i + 1, who: me, col: order.indexOf(role), role, minion, value: dealt, was, now });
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
    out.spread = SPREAD[out.art] ?? 'dots';
    out.name = move?.name ?? '';
    out.hits = Object.keys(last.hits).length > 0;
    out.heavy = !!(move?.warn ?? key === 'smash');
    out.motion = !out.hits ? 'self' : MOTION[out.art] ?? (out.spread === 'glitch' ? 'glitch' : 'burst');
    out.wind = t + 60;
    out.strike = out.wind + WIND[out.motion] + (out.heavy && out.motion !== 'leap' ? WARN : 0);
    out.hit = out.strike + (out.motion === 'leap' ? STEP : out.motion === 'tackle' ? FLY : skill.reachOf(out.art) ?? REACH[out.spread]);
    t = out.hit + SETTLE;
  }
  if (last.reflect && out.hit != null) { out.counter = out.hit + 260; t = Math.max(t, out.counter + 480); }
  const calmed = out.calm = t; // 몬스터의 기술이 다 걷힌 때
  if (!prev.rage && b.rage && b.monster.id === prev.monster.id) { out.rage = t; t += RAGE; }
  if (b.hp <= 0) { out.death = t; t += DEATH; }
  out.end = t;
  // 장면 안의 시각 → 실제로 보이는 시각. [여기까지, 빠르기]마다 고르게 흐른다
  let from = 0, real = 0;
  const spans = [[LEAD, 1], ...beats.map(x => [x.next, x.big && x.kind === 'hit' ? PACE.skill : PACE.party]), [out.scene ? out.wind : calmed, PACE.monster], [t, 1]].map(([to, pace]) => { const span = { from, to, pace, real }; real += (to - from) / pace; from = to; return span; });
  out.real = at => { const v = spans.findLast(x => at >= x.from) ?? spans[0]; return v.real + (at - v.from) / v.pace; };
  out.at = ms => { const v = spans.findLast(x => ms >= x.real) ?? spans[0]; return v.from + (ms - v.real) * v.pace; };
  out.ms = Math.round(real);
  return out;
}
const turnMs = r => plan(r).ms;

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
  const tint = (c => [c.h ?? '#ffffff', c.o ?? '#ffd070'])(prev.monster.sprite?.palette ?? {}), ramp = energy > 1 ? RAMP.dragon : alat ? RAMP.ghost : [0.35, 0.7, 1].map(k => rgb(tint[1]).map(v => v * k)).concat([rgb(tint[0]), WHITE]); // 몬스터의 색으로 만든 색 단계(흉성은 몸에 두른 용뢰, 알바트리온은 날개의 보랏빛)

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
  const party = k => once(`party${k}`, () => draw(state(k), false, { clean: true, body: false, sky: false, count: prev.hp - (last.steps[k - 1]?.hp ?? prev.hp) }));
  const sick = () => (T.poison == null ? party(n) : once('sick', () => draw(mid(), false, { clean: true, body: false, sky: false, count: dealt })));
  const ready = () => once('ready', () => draw(casting(), true, { fx: false, body: false, count: dealt }));
  const calm = () => once('calm', () => draw(ended, true, { fx: false, body: false }));
  const waiting = () => once('waiting', () => draw(ended, true, { fx: false, body: false, count: dealt })); // 반격이 닿기 전
  const after = (tick = 1) => once(`after${tick}`, () => draw(ended, true, { tick })); // 화면을 덮는 기술이 한창인 모습
  const dawning = tick => once(`dawning${tick}`, () => draw({ ...ended, members: ended.members.map((m, i) => ({ ...m, hp: last.mid?.[i] ?? m.hp })) }, true, { tick, unhurt: true })); // 화면은 덮였지만 카드에는 아직 닿지 않은 모습
  const final = () => (T.rage == null ? calmFull(1) : once('final', () => draw(b, true, { fx: false }))); // 마지막 모습
  // 몸만 오린 것: 파티의 차례 · 기술을 쓰는 자세 · 기술을 쓴 뒤
  const shape = (name, t, make, back) => { const tick = 1 + Math.floor(t / 80) % energy; return once(`${name}${tick}`, () => cut(make(tick), back())); };
  const body = t => shape('body', t, tick => draw(state(0), false, { clean: true, sky: false, count: 0, tick }), () => party(0));
  const pose = t => shape('pose', t, tick => draw(casting(), true, { fx: false, count: dealt, tick }), ready);
  const calmFull = tick => once(`calmFull${tick}`, () => draw(ended, true, { fx: false, tick }));
  const late = t => shape('late', t, calmFull, calm);
  const morph = () => once('morph', () => !same(pose(0), late(0)));  // 기술을 쓰면 몸이 바뀌는지(투명화 등)
  const bob = t => Math.sin(t / 900 * Math.PI * 2) * 2;
  // 하늘에서 다가오는 것: 습격의 별(star) · 필살 혜성(dot). 고르던 화면의 멈춘 그림에서 이어받아 파티의 차례 내내 살아 움직이며 다가온다
  const omen = prev.intent === 'ambush' ? 'star' : !isIntentHidden(prev) && prev.monster.moves[prev.intent]?.skyDot ? 'dot' : null;
  const gone = (T.wind ?? T.party) + 60, NEAR = 0.84, hang = t => 1 - (1 - NEAR) * clamp01(T.real(t) / T.real(gone)); // hang: 떨어지기 전 별의 자리(1 → NEAR)
  function overhead(t) {
    if (!omen) return;
    const ms = T.real(t), k = hang(t), fresh = smooth(ms / 260);
    if (omen === 'star') { const [x, y] = sky.away(k); sky.star(p, x + Math.sin(ms / 70) * 1.5, y + Math.sin(ms / 53) * 1.5, starSize(k), ms, 0); } else sky.meteor(p, MX, 176, 12 + 26 * (1 - k), ms, 0);
    if (fresh < 1) { const now = Buffer.from(p.buf); fade(p, once('omen', () => draw(state(0), false, { clean: true, body: false, count: 0 })), now, fresh); }
  }
  const starSize = k => Math.max(22, 74 - 40 * k);

  // ── 1) 파티의 차례 ──
  function partyTurn(t) {
    const done = T.beats.filter(x => t >= x.land), k = done.at(-1)?.step ?? 0;
    party(k).copy(p.buf);
    overhead(t);
    let dx = 0, dy = bob(t), flash = 0, squash = 0;
    for (const x of T.beats) for (const tap of tapsOf(x)) { const age = t - tap; if (age >= 0 && age < 120) { flash = Math.max(flash, age < STEP ? 0.6 : 0.15); dx += Math.cos(age / 18) * 5 * (1 - age / 120); } } // 큰 기술의 잔타
    for (const x of done) {
      const age = t - x.land, q = age / 420;
      if (x.now.hp < x.was.hp) trail(p, party(x.step - 1), party(x.step), hpBar, q, LOST);
      if (x.kind === 'heal') x.now.members.forEach((hp, i) => { if (hp > x.was.members[i]) trail(p, party(x.step - 1), party(x.step), memberBar(order.indexOf(prev.members[i].role)), q, GAINED); });
      if (x.kind !== 'hit' || x.minion >= 0) continue;
      const k2 = Math.max(0, 1 - age / 240) * (x.big ? 1.5 : 1);
      dx += shove(x, age);
      flash = Math.max(flash, age < STEP ? 0.9 : age < STEP * 2 ? 0.45 : age < STEP * 3 ? 0.18 : 0); dx += Math.cos(age / 20) * 8 * k2; dy -= 7 * k2;
      squash = Math.max(squash, (x.big ? 0.13 : 0.07) * Math.max(0, 1 - age / 160));
    }
    for (const x of T.beats) if (x.kind === 'hit' || x.kind === 'miss') blow(p, x, t, spotOf(x), 'back');
    stand(p, body(t), { dx, dy, flash, sx: 1 + squash, sy: 1 - squash });
    for (const x of T.beats) act(x, t);
  }
  const spotOf = x => (x.kind === 'miss' ? [MX + 128, MY - 30] : x.minion >= 0 ? [MX + MINION_AT[x.minion % 3], 218] : [MX + [-16, 14, 0, 20][x.step % 4], MY + [6, -10, 12, -4][x.step % 4]]);
  function act(x, t) {
    if (t < x.at || t >= x.land + (x.kind === 'heal' ? 860 : 700)) return;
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
      if (x.big && age < 0) kindle(p, x.col, prev.members.map(m => order.indexOf(m.role)), (t - x.at) / (x.land - x.at), x.role, t);
      x.now.members.forEach((hp, m) => {
        const c = order.indexOf(prev.members[m].role), up = hp - x.was.members[m];
        if (!x.big && m !== i) return;
        heal(p, c, age, x.step, x.big ? x.role : 'potion'); if (up > 0) pop(p, `+${up}`, cardX(c) + CARD.w - 44, CARD.y + 84, age, { size: 28, color: '#7cff9a', rise: 20, life: x.big ? 860 : 620 });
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
      for (const c of cards) { const hurt = over && targets.some(g => g.c === c && g.dmg); cardLight(p, c, hurt ? mix(color, WHITE, 0.6) : color, { line: 3, reach: hurt ? 20 : 13, power: 0.6, alpha: power }); } // 막아 내는 순간 하얗게 번쩍인다
    }
  }

  // ── 2) 독·즉사 ──
  function sickness(t) {
    const age = t - T.poison - 60;
    (age < 0 ? party(n) : sick()).copy(p.buf);
    overhead(t);
    stand(p, body(t), { dy: bob(t) });
    if (age < 0) return;
    prev.members.forEach((m) => {
      const c = order.indexOf(m.role), dmg = last.poison?.[m.userId], color = m.poisonStatus?.color ? '#ffb070' : '#d7a3ff';
      if (!dmg && !last.doomedIds?.includes(m.userId)) return;
      trail(p, party(n), sick(), memberBar(c), age / 380, LOST);
      cardLight(p, c, rgb(dmg ? color : '#ff3a4a'), { line: 3, reach: 14, power: 0.6, alpha: Math.sin(Math.PI * clamp01(age / 320)) });
      const ramp = !dmg ? RAMP.dragon : m.poisonStatus?.color ? RAMP.fire : RAMP.poison, x = cardMid(c), y = CARD.y + 86;
      if (ramp === RAMP.fire) for (const [dx, w, h] of [[-54, 26, 80], [0, 36, 110], [54, 26, 80]]) blaze(p, x + dx, CARD.y + CARD.h - 6, w, h * Math.sin(Math.PI * clamp01((age + 40) / 380)), age * 1.6 + dx, 1, ramp, c + dx);
      else for (let i = 0; i < 9; i++) { const q = (age - i * 14) / 240, X = x + (noise(i * 3.7, c, 2) - 0.5) * 220, Y = CARD.y + 190 - 120 * easeOut(q, 1.6); if (q > 0 && q < 1) ring(p, X, Y, (8 + (i % 3) * 5) * (q > 0.8 ? 1.4 : 1), ramp, { thick: 0.6, power: q > 0.8 ? 0.6 : 1.15 }); } // 부글거리는 거품
      if (dmg) pop(p, `-${dmg}`, cardX(c) + CARD.w - 38, CARD.y + 108, age, { size: 28, color, rise: 12, life: 420 });
    });
  }

  // ── 3) 몬스터의 차례 ──
  const targets = prev.members.map((m, i) => ({ c: order.indexOf(m.role), uid: m.userId, dmg: last.hits[m.userId] || 0, was: last.mid?.[i] ?? 0, now: b.members[i].hp }));
  const thrown = targets.filter(x => last.minionTargets?.[x.uid]), aimed = targets.filter(x => x.dmg && (last.struck ? last.struck.includes(x.uid) : !last.minionTargets?.[x.uid]));
  const hitX = aimed.length === 1 ? cardMid(aimed[0].c) - MX : 0;   // 한 명만 노린 기술이면 그 카드 쪽
  const spot = c => ({ col: c, X: cardMid(c), Y: CARD.y + 86, i: c });
  // 기술연출.js 에 넘기는 것
  const context = (t, m = {}) => ({
    art: T.art, name: T.name, id: prev.monster.id, heavy: T.heavy, ramp, seed: N * 3 + 1, t, a: t - T.strike, w: T.hit - T.strike, u: clamp01((t - T.wind) / (T.strike - T.wind)),
    x: MX + (m.dx ?? 0), y: MY + (m.dy ?? 0), targets: aimed.map(x => ({ ...spot(x.c), w: landing(x) - T.strike })), party: targets.filter(x => x.was > 0).map(x => spot(x.c)), minions: MINION_AT.slice(0, b.minions?.length ?? 0).map(dx => [MX + dx, 218]),
  });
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
  const RETURN = T.motion === 'tackle' ? FLY + 420 : 460;
  function lunge(t) { // 쓴 뒤. RETURN 안에 제자리로 돌아온다
    const a = t - T.strike, layer = pose(t), back = clamp01((a - RETURN + 280) / 280), spring = Math.sin(back * Math.PI * 2) * 0.06 * (1 - back);
    if (T.motion === 'self') { const k = Math.sin(Math.PI * clamp01(a / 280)); return { layer, sx: 1 + 0.09 * k, sy: 1 + 0.09 * k, flash: 0.5 * Math.max(0, 1 - a / 120) }; }
    if (T.motion === 'tackle') {
      const X = hitX * 0.8, Y = 128;
      if (a < FLY) { const k = clamp01((a + 20) / FLY); return { layer, dx: X * k ** 1.3, dy: -26 + (Y + 26) * k ** 2, sx: 0.95, sy: 1.1, fast: true }; }
      if (a < RETURN - 280) return { layer, dx: X, dy: Y, sx: 1.2, sy: 0.8 };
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
    if (t < T.wind) { sick().copy(p.buf); overhead(t); stand(p, body(t), { dy: bob(t) * (1 - clamp01((t - T.wind + 60) / 60)) }); return; }
    if (a < 0) {
      const u = (t - T.wind) / (T.strike - T.wind);
      ready().copy(p.buf);
      if (T.motion === 'leap' && u > 0.5) { const k = (u - 0.5) / 0.5; ring(p, MX, MY + 64, 60 + 130 * k, RAMP.wound, { flat: 0.19, thick: 0.9, power: 0.3 + 0.4 * k }); ring(p, MX, MY + 64, 210 - 70 * k, RAMP.wound, { flat: 0.19, thick: 0.12, power: 0.9 * k }); } // 떨어질 자리
      put(t, crouch);
      if (T.motion !== 'leap' && T.motion !== 'blink') { skill.windup(p, context(t)); if (T.spread === 'dots') stand(p, bubble()); }
      bananas(t);
      return;
    }
    if (T.spread === 'dots') strikeDots(t, a, age); else if (T.spread === 'wave') engulf(t, a); else hack(t, a);
    for (const x of targets) flash(x, t);
    { const c = context(t); for (const x of aimed) skill.hit(p, c, { ...spot(x.c), age: t - landing(x), seed: x.c * 3 + N }); }
    for (const x of targets) { parry(x, t); mark(x, t); }
    bananas(t);
    if (last.monsterHeal && age >= 0) trail(p, ready(), calm(), hpBar, age / 520, GAINED);
    counter(t);
    if (T.heavy && a < STEP * 2) wash(p, [255, 240, 220], a < STEP ? 0.4 : 0.15);
    if (T.hits && age >= 0 && age < 280) { const k = (T.heavy ? 9 : T.motion === 'tackle' ? 3 : 4) * (1 - age / 280), f = Math.floor(age / STEP); shake(p, (f % 2 ? -k : k) * S, (f % 3 - 1) * k * 0.6 * S); }
  }
  const bubble = () => once('bubble', () => cut(ready(), sick(), Math.round(BOX.y0 * S), Math.round((BOX.y0 + 70) * S))); // 기술 이름 말풍선. 효과에 가려지지 않게 맨 위에 다시 찍는다
  // 도트로 그린 효과가 몬스터에게서 카드로 날아간다
  function strikeDots(t, a, age) {
    ready().copy(p.buf);
    if (age >= 0) { const early = T.counter != null && t < T.counter; patch(p, early ? waiting() : calm(), 0, 0, W, CARD.y - 8); if (early) patch(p, ready(), 0, 0, W, BOX.y0 - 2); } // 배지·회복량이 생긴다(반격으로 깎일 HP 는 아직 그대로)
    for (const x of targets) card(x, t);
    const jolt = at => { const m = lunge(at); return m && { ...m, dx: (m.dx ?? 0) + recoil(at) }; }, m = a < RETURN ? jolt(t) : {}, c = context(t, m);
    skill.cast(p, c, 'back');
    if (a < RETURN) put(t, jolt); else stand(p, late(t), { dx: recoil(t) });
    if (a < RETURN && morph()) stand(p, late(t), { ...m, alpha: clamp01((a - STEP) / 200) * (m.alpha ?? 1) });
    skill.cast(p, c, 'front');
    stand(p, bubble());
    if (T.motion === 'tackle' && a >= FLY) slam(MX + hitX * 0.9, CARD.y + 36, a - FLY);
  }
  // 알바트리온의 기술: 입(벼락은 떨어진 자리)에서 번져 화면을 덮고, 일렁이다가, 점점이 걷힌다
  function engulf(t, a) {
    const off = clamp01((t - (T.calm - 300)) / 260), [ox, oy] = T.art === 'albolt' && aimed.length ? [MX + hitX, CARD.y + 20] : [MX, MY + 30], live = (t < T.hit ? dawning : after)(1 + Math.floor(a / 80) % 3);
    if (off > 0) live.copy(p.buf);
    else {
      ready().copy(p.buf);
      put(t, lunge);
      if (a >= 280) live.copy(p.buf);
    }
    if (a < 280) seep(p, live, (X, Y) => Math.hypot(X - ox, (Y - oy) * 1.15) / 720 + 0.3 * (cloud(X / 60, Y / 60, 3) - 0.5), 1.25 * easeOut((a + STEP) / 300, 1.3), RAMP[ELEMENT[T.art]]);
    stir(t, a, 1 - off);
    if (off > 0) seep(p, calm(), (X, Y) => 0.1 + Math.hypot(X - MX, (Y - 260) * 1.2) / 640 + 0.5 * (cloud(X / 34, Y / 34, 5) - 0.5), 1.2 * off, RAMP[ELEMENT[T.art]]); // 가운데부터 바깥으로 걷힌다
    if (off > 0) stand(p, late(t), { alpha: off });
    if (T.counter != null && t < T.counter) patch(p, ready(), 0, 0, W, BOX.y0 - 2);
  }
  // 화면을 덮은 동안 흘러가는 것들
  function stir(t, a, live) {
    const el = ELEMENT[T.art], ramp = RAMP[el], fresh = clamp01(a / 160) * live;
    if (fresh <= 0) return;
    if (el === 'fire') { for (let i = 0; i < 4; i++) chips(p, MX, MY + 40, (a + i * 130) % 520, ramp, { n: 16, far: 520, dir: Math.PI / 2, spread: 2.6, drop: -40, life: 520, seed: i + Math.floor((a + i * 130) / 520) * 7, size: 3 }); for (let i = 0; i < 9; i++) blaze(p, 50 + i * 100, H + 6, 46, (70 + 40 * Math.sin(i * 2.1)) * fresh, t * 1.5 + i * 70, 1.05 * fresh, ramp, i); }
    if (el === 'water') for (let i = 0; i < 3; i++) { const q = (a / 620 + i / 3) % 1; ring(p, MX, MY + 30, 90 + 560 * q, ramp, { flat: 0.6, thick: 0.05 + 0.05 * (1 - q), power: 1.15 * (1 - q) * fresh }); }
    if (el === 'thunder') for (let i = 0; i < 4; i++) { const f = Math.floor(t / 80 + i * 0.37) * 5 + i * 3, r = (n => () => ((n = Math.sin(n * 91.7) * 4375.5) - Math.floor(n)))(f + 1), X = MX + hitX + (r() - 0.5) * 420; bolt(p, jagged(X, BOX.y0, MX + hitX + (r() - 0.5) * 60, CARD.y + 20, f, 30, 8), ramp, (i ? 8 : 20) * fresh, 1.1); }
    if (el === 'ice') for (let i = 0; i < 22; i++) { const q = (a / 700 + noise(i * 3.1, 1, 2)) % 1, X = (noise(i * 7.7, 4, 3) * 1.5 - 0.25) * W, Y = -20 + (H + 40) * q; plus(p, X + Math.sin(q * 9 + i) * 24, Y, i % 3 ? 1 : 2, ramp[i % 3 ? 3 : 4], fresh); }
    if (el === 'aldragon') for (let i = 0; i < 26; i++) { const q = (a / 420 + noise(i * 5.3, 2, 6)) % 1, th = i / 26 * TAU + noise(i, 9, 1), d = 110 + 560 * q ** 1.4; ray(p, MX + Math.cos(th) * d, MY + 20 + Math.sin(th) * d * 0.7, MX + Math.cos(th) * (d + 20 + 90 * q), MY + 20 + Math.sin(th) * (d + 20 + 90 * q) * 0.7, ramp, { w0: 2, w1: 8, power: 1.1 * fresh }); }
  }
  // 블랙월의 해킹: 화면이 찢기며 망가지고, 불쑥불쑥 어긋나다가, 되돌아온다
  function hack(t, a) {
    const f = Math.floor(a / STEP), off = clamp01((t - (T.calm - 240)) / 200), jolt = a >= 320 && f % 5 < 2 ? 12 + 10 * (f % 3) : 0;
    ready().copy(p.buf);
    if (a < 320) put(t, lunge);
    if (off < 1) tear(p, t < T.hit ? broken() : after(), clamp01((a + STEP) / 220), f + N * 7, a < 320 ? 34 * (1 - a / 400) : jolt);
    if (off > 0) tear(p, calmFull(1), off, f + N * 11, 26 * (1 - off));
    skill.cast(p, context(t), 'front');
  }
  const broken = () => once('broken', () => { const b = Buffer.from(after()), row = Math.round((CARD.y - 8) * S) * PW * 3; ready().copy(b, row, row); return b; }); // 카드는 아직 멀쩡한 모습
  const landing = x => T.hit + 24 * Math.abs(x.c - 1.5);
  // 카드 한 장: 맞는 순간 결과 모습으로 바뀌며 흔들린다
  function card(x, t) {
    const age = t - (x.dmg ? landing(x) : T.hit + 40);
    if (age < 0) return;
    const k = x.dmg ? 9 * Math.max(0, 1 - age / 220) : 0;
    patch(p, calm(), cardX(x.c) - 6, CARD.y - 12, CARD.w + 12, CARD.h + 18, (Math.floor(age / STEP) % 2 ? -k : k), 0);
  }
  // 방어한 카드: 맞는 순간 막이 다시 켜지며 물결친다
  const held = T.beats.filter(x => x.kind === 'guard').map(x => x.col);
  const parry = (x, t) => { if (x.dmg && held.includes(x.c)) block(p, x.c, t - landing(x)); };
  // 맞은 카드의 번쩍임과 깎이는 HP
  function flash(x, t) {
    const age = t - landing(x);
    if (age < 0) return;
    if (x.now !== x.was && !T.scene) trail(p, ready(), calm(), memberBar(x.c), age / 480, x.now < x.was ? LOST : GAINED);
    if (x.dmg && age < STEP * 3) p.roundRect(cardX(x.c), CARD.y, CARD.w, CARD.h, 14, x.now <= 0 ? '#ff4030' : '#ffffff', [0.7, 0.3, 0.1][Math.floor(age / STEP)]);
  }
  // 튀는 피해 숫자. 효과에 묻히지 않게 맨 위에 계속 그린다
  function mark(x, t) {
    const age = t - landing(x);
    if (age >= 0 && x.dmg) label(p, `-${x.dmg}`, cardX(x.c) + CARD.w - 38, CARD.y + 78, 24 * ([2.3, 2, 1.6, 1.3, 1.12][Math.floor(age / STEP)] ?? 1), '#ff5a45');
  }
  // 부하가 던진 바나나가 포물선으로 날아간다
  function bananas(t) {
    const k = (t - T.hit + 280) / 280;
    if (!thrown.length || k <= 0 || k >= 1) return;
    const alive = MINION_AT.filter((_, i) => (last.steps.at(-1)?.minions[i] ?? prev.minions?.[i]?.hp) > 0);
    thrown.forEach((x, i) => { const x0 = MX + (alive[i % alive.length] ?? 0), x1 = cardMid(x.c) + 40, at = q => [x0 + (x1 - x0) * q, 222 + (CARD.y + 110 - 222) * q - Math.sin(q * Math.PI) * 80]; for (let j = 3; j > 0; j--) if (k - j * 0.06 > 0) orb(p, ...at(k - j * 0.06), 9 - j * 2, RAMP.gold, { power: 0.6 - j * 0.12 }); weapon(p, kit.banana(), ...at(k), { px: 8, turn: k * 11 }); });
  }
  const recoil = t => (T.counter == null ? 0 : shove({ role: 'tank', col: order.indexOf(prev.members.find(m => m.userId === last.reflect.userId).role) }, t - T.counter)); // 반격에 밀려나는 거리
  // 도발한 수호자의 반격: 방패로 후려친다
  function counter(t) {
    if (T.counter == null || t < T.counter - 200) return;
    const me = prev.members.find(m => m.userId === last.reflect.userId), x = { at: T.counter - 200, land: T.counter, role: me.role, col: order.indexOf(me.role), big: true, step: 2 }, age = t - T.counter;
    blow(p, { ...x, kind: 'hit' }, t, [MX, MY]);
    if (age >= 0) trail(p, ready(), calm(), hpBar, age / 420, LOST);
    pop(p, last.reflect.value.toLocaleString(), MX + 150, MY - 30, age, { size: 42, life: 480 }); pop(p, '반격!', MX + 150, MY - 66, age, { size: 22, color: '#8fc4ff', life: 480 });
  }

  // ── 화면 전체를 쓰는 장면 ── 습격·혜성(하늘에서 떨어져 폭발)과 에스카톤(모았다가 화면을 삼키는 빛)
  const barren = () => once('barren', () => draw(ended, true, { fx: false, body: false, ash: false })), boulder = () => once('boulder', () => cut(draw(ended, true, { fx: false, ash: false }), barren())); // 연기와 불씨를 뺀 바탕 · 땅에 박힌 돌덩이
  const shards = [0.35, 0.7, 1].map(k => rgb(tint[1]).map(v => v * k)).concat([rgb(tint[0]), WHITE]); // 부서진 위장 몬스터의 색
  const land = stage => (stage === 3 ? final() : once(`land${stage}`, () => draw(ended, true, {}, stage)));
  function falling(t) {
    const u = clamp01((t - T.wind) / (T.strike - T.wind)), ms = T.real(t), quake = Math.floor(t / STEP) % 2 ? 1 : -1;
    sick().copy(p.buf);
    wash(p, [150, 14, 6], 0.34 * u);
    if (T.scene === 'ambush') { // 하늘에서 불꼬리를 끌며 몬스터에게 떨어진다. 떠 있을 때의 빠르기에서 이어져 점점 빨라진다
      const top = omen ? hang(T.wind) : 1.95, k = top * (1 - 0.14 * u - 0.86 * u ** 2.3), low = clamp01(1 - k / NEAR), [x, y] = sky.away(k); // 예고가 없던 별은 화면 밖에서 들어온다
      sky.press(p, ms, low);
      stand(p, body(t), { dx: quake * (1.5 + 4 * u) * Math.min(1, u * 4), sy: 1 - 0.24 * low ** 1.5, sx: 1 + 0.14 * low ** 1.5, flash: 0.55 * low, tint: [255, 140, 80] }); // 짓눌리듯 움츠러든다
      sky.star(p, x, y, starSize(k), ms, u);
    } else { // 하늘의 점이 이쪽으로 다가오며 커진다
      sky.press(p, ms, u ** 1.6);
      sky.meteor(p, MX, 176 + 40 * u ** 2, 12 + 26 * (1 - hang(T.wind)) + 210 * u ** 2.6, ms, u);
    }
    if (u > 0.2) shake(p, quake * 8 * (u - 0.2) * S, (Math.floor(t / STEP) % 3 - 1) * 4 * (u - 0.2) * S);
  }
  function charging(t) {
    const ms = t - T.wind, u = ms / (T.strike - T.wind), k = smooth(ms / 200);
    if (k < 1) { sick().copy(p.buf); stand(p, body(t)); const from = Buffer.from(p.buf); fade(p, from, land(0), k); } else land(0).copy(p.buf);
    if (u > 0.15) skill.shine(p, MX, 224, 120 + 480 * u ** 1.3, t, 0.5 + 0.75 * u); // 몸에서 새어 나오는 빛
    for (const lag of [0, 180, 360]) inhale(p, MX, 224, ((ms + lag) % 540) / 540 * 1.1, 420, RAMP.fire, Math.floor((ms + lag) / 540) * 3 + lag);
    orb(p, MX, 224, 26 + 60 * u ** 2, RAMP.fire, { power: 1.15, rough: 0.4, t: t * 2 });
    wash(p, [255, 236, 200], 0.4 * u ** 4);
    if (u > 0.3) shake(p, (Math.floor(t / STEP) % 2 ? 1 : -1) * 8 * (u - 0.3) * S, (Math.floor(t / STEP) % 3 - 1) * 3 * (u - 0.3) * S);
  }
  function impact(t) {
    const a = t - T.strike, esc = T.scene === 'escaton';
    if (esc) { // 방출(1) → 식음(2) → 여운(3)
      if (a < 1840) { land(1).copy(p.buf); skill.inferno(p, MX, 236, a, a < 1240 ? 1 : 1 - (a - 1240) / 800); if (a >= 1240) seep(p, land(2), (X, Y) => 0.1 + Math.hypot(X - MX, (Y - 236) * 1.2) / 640 + 0.5 * (cloud(X / 34, Y / 34, 5) - 0.5), 1.2 * (a - 1240) / 560, RAMP.fire); } else if (a < 2200) land(2).copy(p.buf); else if (a < 2800) fade(p, land(2), land(3), (a - 2200) / 600); else land(3).copy(p.buf);
      for (let i = 0; i < 5; i++) { const age = a - i * 260; if (age >= 0 && age < 760) ring(p, MX, 236, 80 + 620 * easeOut(age / 760, 1.6), RAMP.fire, { flat: 0.72, thick: 0.05 + 0.07 * (1 - age / 760), power: 1.2 * (1 - age / 760) }); } // 거듭 밀려오는 충격파
      for (let i = 0; i < 5; i++) chips(p, MX, 236, a - i * 260, RAMP.fire, { n: 34, far: 560, seed: N + i, drop: -60, life: 760, size: 3 });
    } else { // 달아오른 돌덩이가 땅에 박혀 식어 간다. 마지막에 턴 결과 그림으로 이어진다
      const c = { ...context(t), art: 'boom' }, dx = sky.settle(a), rest = smooth((a - 400) / 1500);
      if (rest <= 0) barren().copy(p.buf); else if (rest >= 1) calm().copy(p.buf); else fade(p, barren(), calm(), rest);
      wash(p, [140, 14, 6], 0.55 * (1 - smooth(a / 1500)));
      sky.crash(p, a, N, 'back');
      stand(p, boulder(), { dx, sy: 1 - 0.1 * Math.max(0, 1 - a / 260) });
      if (rest > 0) stand(p, late(t), { dx, alpha: rest });
      sky.ember(p, boulder(), sky.heatOf(a), a, dx);
      sky.crash(p, a, N, 'front', last.ambushLanded ? shards : null);
      for (const x of targets) flash(x, t);
      for (const x of aimed) skill.hit(p, c, { ...spot(x.c), age: t - landing(x), seed: x.c * 3 + N });
      for (const x of targets) { parry(x, t); mark(x, t); }
    }
    if (a < 160) wash(p, WHITE, [0.96, 0.7, 0.4, 0.16][Math.floor(a / STEP)]);
    if (a < 480) { const k = 15 * (1 - a / 480), f = Math.floor(a / STEP); shake(p, (f % 2 ? -k : k) * S, (f % 3 - 1) * k * 0.7 * S); }
  }

  // ── 4) 분노 ──
  const furious = () => once('furious', () => draw(b, true, { fx: false, body: false }));
  function fury(t) {
    const a = t - T.rage, b0 = a - 320, glow = { cx: MX * S, cy: (BOX.y0 + BOX.y1) / 2 * S, w: (BOX.x1 - BOX.x0) * S, h: (BOX.y1 - BOX.y0) * S, r: 11 }, light = { line: 2, reach: 30, power: 0.5 };
    if (b0 < 0) { // 붉은 기운을 빨아들이며 부들부들 떤다
      const k = a / 320;
      calm().copy(p.buf);
      orb(p, MX, MY + 10, 60 + 70 * k, RAMP.dragon, { power: 0.8 * k, rough: 0.5, t: t * 2 });
      stand(p, late(t), { dx: (Math.floor(t / STEP) % 2 ? 6 : -6) * k, flash: 0.75 * k, tint: RED, sx: 1 - 0.06 * k, sy: 1 - 0.1 * k });
      for (const lag of [0, 0.5]) inhale(p, MX, MY, (k * 1.3 + lag) % 1.1, 320, RAMP.dragon, N + lag * 8);
      frameLight(p, glow, RED, { ...light, alpha: k });
      return;
    }
    // 불길이 솟구치며 포효한다
    const k = b0 / (RAGE - 320), live = 1 - smooth((k - 0.45) / 0.5), up = easeOut((b0 + STEP) / 130, 2), pop1 = Math.sin(Math.PI * clamp01(b0 / 260));
    furious().copy(p.buf);
    if (live > 0) for (const [dx, w, h] of [[-104, 34, 90], [104, 34, 90], [-52, 50, 170], [52, 50, 170], [0, 76, 220]]) blaze(p, MX + dx, MY + 70, w, h * up, b0 * 1.6 + dx, 1.05 * live, RAMP.dragon, dx + 9);
    stand(p, once('raged', () => cut(final(), furious())), { sx: 1 + 0.16 * pop1, sy: 1 + 0.16 * pop1, flash: b0 < STEP * 2 ? 0.7 : 0 });
    if (b0 < STEP * 4) flare(p, MX, MY, [110, 170, 130, 80][Math.floor(b0 / STEP)], RAMP.dragon, 0, [1.3, 1.1, 0.8, 0.5][Math.floor(b0 / STEP)]);
    for (let i = 0; i < 3; i++) { const q = (b0 - i * 80) / 280; if (q > 0 && q < 1) wave(p, MX, MY + 10, 70 + 400 * easeOut(q, 1.6), RAMP.dragon, { teeth: 22, amp: 0.045, flat: 0.55, thick: 0.13, power: 1.2 * (1 - q), turn: i * 0.5 }); }
    chips(p, MX, MY + 20, b0, RAMP.dragon, { n: 34, far: 300, drop: -70, life: 430, seed: N, size: 3 });
    if (b0 < 120) wash(p, RED, 0.4 * (1 - b0 / 120));
    frameLight(p, glow, RED, { ...light, alpha: 1 - k });
    if (k < 0.6) { const m = 8 * (1 - k / 0.6); shake(p, (Math.floor(t / STEP) % 2 ? m : -m) * S, 0); }
  }

  // ── 5) 토벌 ──
  function death(t) {
    const a = t - T.death, layer = T.strike != null ? late(t) : body(t);
    (T.strike != null ? calm() : party(n)).copy(p.buf);
    if (a < 440) { const f = Math.floor(a / STEP); stand(p, layer, { dx: (f % 2 ? 6 : -6), flash: f % 4 < 2 ? 0.9 : 0.25 }); } else {
      const b0 = a - 440, q = b0 / (DEATH - 440);
      const wide = 116 * easeOut((b0 + STEP) / 160, 2) * (1 - smooth((q - 0.25) / 0.6));
      if (wide > 4) dots(p, MX - wide, 0, MX + wide, MY + 90, RAMP.gold, (X, Y) => { const d = Math.abs(X - MX) / wide; return Y > MY + 62 + wide * 0.22 * Math.sqrt(Math.max(0, 1 - d * d)) ? 0 : (0.95 - 0.8 * d ** 1.5) * (0.3 + 0.7 * Y / (MY + 62)) + 0.16 * (noise(X / 10, 3, 4) - 0.5); }); // 하늘로 이어지는 빛기둥. 가늘어지며 사라진다
      dissolve(p, layer, q, RAMP.gold);
      if (b0 < STEP * 4) flare(p, MX, MY, [110, 170, 140, 80][Math.floor(b0 / STEP)], RAMP.gold, 0, [1.3, 1.1, 0.8, 0.5][Math.floor(b0 / STEP)]);
      for (const wait of [0, 130]) { const k = (b0 - wait) / 420; if (k > 0 && k < 1) ring(p, MX, MY + 62, 60 + 300 * easeOut(k, 2.2), RAMP.gold, { flat: 0.24, thick: 0.26, power: 1.2 * (1 - k) }); }
      chips(p, MX, MY, b0, RAMP.gold, { n: 34, far: 230, seed: 3, drop: 70, life: 700, size: 3 });
    }
    if (T.strike == null) for (const x of T.beats) act(x, t);
  }

  function compose(t) {
    if (T.death != null && t >= T.death) return death(t);
    if (T.rage != null && t >= T.rage) return fury(t);
    if (T.wind != null && t >= T.wind - 60) {
      if (!T.scene || t < T.wind) monsterTurn(t); else if (t >= T.strike) return impact(t); else if (T.scene === 'escaton') charging(t); else falling(t);
      for (const x of T.beats) if (x.kind === 'hit' ? t < T.wind + 200 : x.kind === 'heal' && t < T.strike) act(x, t); // 마지막 사람의 효과는 몬스터가 힘을 모으는 동안 마저 걷힌다
    } else if (T.poison != null && t >= T.poison) { sickness(t); for (const x of T.beats) if (x.kind === 'heal') act(x, t); }
    else partyTurn(t);
    guards(t);
  }

  // ── 그림으로 묶기 ──
  // 화면 색이 통째로 바뀌는 기술은 그 순간부터 색표를 다시 고른다. 화면 전체를 쓰는 장면은 간격을 조금 넓혀 크기를 줄인다
  const last1 = () => (T.death == null ? [final(), final()] : []);
  const sample = times => times.filter(t => t != null && t < T.end).map(t => { compose(t); return Buffer.from(p.buf); }), from = (t, ...later) => (t == null ? [] : later.map(ms => t + ms));
  const split = T.scene ? T.wind : T.spread === 'wave' || T.spread === 'glitch' ? T.strike : null;
  const before = [0, ...T.beats.map(x => x.land + STEP), ...from(T.poison, 160), ...from(T.wind, 160)], ending = [...from(T.rage, 320), ...from(T.death, 520)];
  const strike = T.scene ? [T.strike - STEP * 2, ...from(T.strike, 160, 400, 700, 1100, 1500, 2280)] : [...from(T.strike, STEP), ...from(T.hit, STEP, 300)];
  const [, , wide] = SCENE[T.scene] ?? [], pause = t => (!T.scene ? (split != null && t >= split ? 50 : STEP) : t < T.wind || (t >= T.strike && t < T.strike + 160) || (T.scene !== 'escaton' && t >= T.strike + 1000) ? STEP : wide);
  const shots = [], looks = [[0, () => (split == null ? [...sample([...before, ...strike, ...ending]), ...last1()] : sample(before))]];
  for (let ms = 0, hold; ms < T.ms; ms += hold) {
    const t = T.at(ms);
    if (split != null && t >= split && looks.length === 1) looks.push([shots.length, () => [...sample([split + 80, ...strike, ...ending]), ...last1()]]);
    hold = Math.min(pause(t), T.ms - ms);
    shots.push([hold, () => { compose(t); return p.buf; }]);
  }
  if (T.death == null) shots.push([STEP, final]);
  return record(PW, PH, { lossy: 60, part }, shots, looks);
}

module.exports = { plan, turnMs, turn };
