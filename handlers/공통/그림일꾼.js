// 그림일꾼.js — 전적·레이드 그림과 맵 추첨·룰렛·레이드 턴·전적 대결 연출을 별도 스레드에서 그린다. 한 장에 0.1~0.3초(움직이는 그림은 몇 초)씩 걸리는 순수 계산이라,
// 봇 스레드에서 그리면 그동안 다른 버튼·명령이 모두 멈춘다.
//
// 쓰는 법: const png = await paint('lol', view)
//  - start() 를 부르기 전(테스트 등)이나 일꾼이 죽었을 때·너무 늦을 때는 지금 스레드에서 바로 그린다. 그림이 안 나오는 일은 없다.
//  - 움직이는 그림(MOVING)은 오래 걸려서 쉬는 일꾼들이 토막을 나눠 그린다(움직이는 그림 함수의 마지막 인자 part). 일꾼이 못 그리면 오류를 던지고, 부른 쪽은 연출 없이 넘어가면 된다.
//  - 자료는 복사되어 넘어간다(보낸 뒤에 바뀌어도 그림은 보낸 순간 그대로). 함수는 넘길 수 없어서 레이드의 몬스터는 id 로 바꿔 보낸다.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const TIMEOUT_MS = 20_000;     // 이보다 오래 걸리면 멈춘 것으로 보고 일꾼을 새로 띄운다
const RESTART_MS = 5_000;
const HEAP_MB = 512;           // 일꾼 하나가 쓸 수 있는 JS 메모리
const WARM = { 0: 'raid', 1: 'record' }; // 처음 띄울 때 미리 준비할 그림. 레이드는 언제나 0번이 그린다(움직임 순서가 이어지도록)

// 그림 종류 → 그리는 함수. 쓸 때 불러온다.
const raid = (name) => (r, ...rest) => require('../레이드/그림')[name](restoreMonsters(r), ...rest);
const PAINTERS = {
  lol: view => require('../전적/롤그림').renderLol(view),
  valorant: view => require('../전적/발로그림').renderValorant(view),
  er: view => require('../전적/이리그림').renderEr(view),
  ow: view => require('../전적/오버그림').renderOw(view),
  maple: view => require('../전적/메이플그림').renderMaple(view),
  compare: view => require('../전적/비교그림').renderCompare(view),
  compareSpin: (view, part) => require('../전적/비교연출').spin(view, part),
  mapSpin: (game, plan, part) => require('../매치/맵연출').spin(game, plan, part),
  slotSpin: (view, part) => require('../게임/룰렛연출').spin(view, part),
  raidRecruit: raid('renderRecruit'),
  raidBattle: raid('renderBattle'),
  raidEnd: raid('renderEnd'),
  raidTurn: (r, part) => require('../레이드/턴연출').turn(restoreMonsters(r), part),
};
const isRaid = kind => kind.startsWith('raid');
const MOVING = new Set(['mapSpin', 'slotSpin', 'raidTurn', 'compareSpin']);
const MOVING_WAIT = 4;             // 한 일꾼에 이만큼 밀려 있으면 움직이는 그림은 받지 않는다(기다리다 연출이 너무 늦어진다)

// ── 레이드 자료 ── 그림이 읽는 값만 추린다(메시지·타이머는 넘길 수 없다). 몬스터는 함수가 들어 있을 수 있어 id 만 보낸다.
const RAID_KEYS = ['party', 'battle', 'prev', 'battleStartedAt', 'endedAt', 'showingResult', 'escStage', 'ambushStage'];
function packRaid(r) {
  const out = { monster: r.monster?.id };
  for (const k of RAID_KEYS) if (r[k] !== undefined) out[k] = r[k];
  for (const k of ['battle', 'prev']) if (out[k]) out[k] = { ...out[k], monster: out[k].monster?.id };
  return out;
}
function restoreMonsters(r) {
  if (typeof r.monster !== 'string') return r; // 지금 스레드에서 바로 그릴 때는 원래 레이드 객체
  const { ALL_MONSTERS, rebindAmbush } = require('../레이드/전투');
  const find = id => ALL_MONSTERS.find(m => m.id === id), out = { ...r, monster: find(r.monster) };
  for (const k of ['battle', 'prev']) if (r[k]) out[k] = { ...r[k], monster: rebindAmbush(r[k], find(r[k].monster)) };
  return out;
}

// ── 일꾼 쪽 ──
function serve() {
  parentPort.on('message', async ({ id, kind, args }) => {
    try {
      const png = await PAINTERS[kind](...args);
      parentPort.postMessage({ id, png: png ?? null });
    } catch (err) {
      parentPort.postMessage({ id, error: err?.stack ?? String(err) });
    }
  });
  if (workerData.warm === 'raid') require('../레이드/그림').warmUp(require('../레이드/전투').MONSTERS);
  if (workerData.warm === 'record') {
    for (const [file, name] of [['롤그림', 'warmLolRender'], ['발로그림', 'warmValorantRender'], ['이리그림', 'warmErRender'], ['오버그림', 'warmOwRender'], ['메이플그림', 'warmMapleRender']]) require(`../전적/${file}`)[name]();
  }
}

// ── 봇 쪽 ──
let pool = null; // [{ worker, jobs: Map<id, { resolve, reject, timer }> }]
let nextId = 1;

function launch(slot) {
  const worker = new Worker(__filename, { workerData: { arcadePainter: true, warm: WARM[slot.index] }, resourceLimits: { maxOldGenerationSizeMb: HEAP_MB } });
  slot.worker = worker;
  worker.unref(); // 봇이 끝날 때 일꾼 때문에 남아 있지 않게
  worker.on('message', ({ id, png, error }) => {
    const job = slot.jobs.get(id);
    if (!job) return;
    slot.jobs.delete(id);
    clearTimeout(job.timer);
    if (error) job.reject(new Error(error)); else job.resolve(png && Buffer.from(png.buffer, png.byteOffset, png.byteLength));
  });
  let gone = false;
  const drop = (err) => { // 하던 일은 돌려보내고(부른 쪽이 직접 그린다) 잠시 뒤 새로 띄운다
    if (gone) return;
    gone = true;
    if (slot.worker === worker) slot.worker = null;
    for (const job of slot.jobs.values()) { clearTimeout(job.timer); job.reject(err); }
    slot.jobs.clear();
    if (pool) setTimeout(() => { if (pool && !slot.worker) launch(slot); }, RESTART_MS).unref();
  };
  worker.on('error', drop);
  worker.on('exit', code => drop(new Error(`그림 일꾼이 꺼짐(${code})`)));
}

function start(count = 3) {
  if (pool) return;
  pool = Array.from({ length: count }, (_, index) => ({ index, worker: null, jobs: new Map() }));
  pool.forEach(launch);
}
async function stop() {
  const old = pool;
  pool = null;
  await Promise.all((old ?? []).map(s => s.worker?.terminate()));
}

function send(slot, kind, args) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => slot.worker?.terminate(), TIMEOUT_MS);
    timer.unref();
    slot.jobs.set(id, { resolve, reject, timer });
    try {
      slot.worker.postMessage({ id, kind, args });
    } catch (err) { // 복사할 수 없는 값이 섞임
      slot.jobs.delete(id);
      clearTimeout(timer);
      reject(err);
    }
  });
}

// 움직이는 그림 한 장(GIF Buffer): 쉬는 일꾼 수만큼 토막을 내 함께 그리고 이어 붙인다. 모두 바쁘면 가장 덜 밀린 일꾼이 혼자 그린다.
async function paintMoving(kind, args) {
  const free = pool.filter(s => s.worker).sort((a, b) => a.jobs.size - b.jobs.size), idle = free.filter(s => !s.jobs.size);
  if (!free.length) throw new Error('쉬는 그림 일꾼이 없음');
  if (free[0].jobs.size >= MOVING_WAIT) throw new Error('그림이 많이 밀려 있음');
  const team = idle.length ? idle : free.slice(0, 1), parts = await Promise.all(team.map((slot, k) => send(slot, kind, [...args, [k, team.length]])));
  return parts.every(Boolean) ? Buffer.concat(parts) : null;
}

// 그림 한 장(PNG Buffer). 폰트를 못 읽는 등 그릴 수 없으면 null.
async function paint(kind, ...args) {
  if (!pool) return PAINTERS[kind](...args);
  const packed = isRaid(kind) ? [packRaid(args[0]), ...args.slice(1)] : args;
  if (MOVING.has(kind)) return paintMoving(kind, packed);
  const slot = isRaid(kind) ? pool[0] : pool.filter(s => s.worker).sort((a, b) => a.jobs.size - b.jobs.size || b.index - a.index)[0];
  if (slot?.worker) {
    try {
      return await send(slot, kind, packed);
    } catch (err) {
      console.error(`그림 일꾼이 ${kind} 그림을 못 그려 직접 그립니다:`, err?.message ?? err);
    }
  }
  return PAINTERS[kind](...args);
}

if (!isMainThread && workerData?.arcadePainter) serve();

module.exports = { start, stop, paint, packRaid, running: () => !!pool };
