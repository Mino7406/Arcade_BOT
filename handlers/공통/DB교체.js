// DB교체.js — 저장 파일(DB/*.json)을 밖에서 가져온 파일로 갈아끼운다(/관리 → DB 관리 → 파일 올리기).
// 켜져 있는 봇은 메모리의 값을 30초마다, 그리고 꺼질 때 다시 저장하므로 켜 둔 채로는 바꿀 수 없다. 그래서
//  1) schedule: 올린 파일을 DB/교체/다음/ 에 두고 봇을 다시 켠다
//  2) applyOnStart: 켜질 때 다른 모듈이 파일을 읽기 전에 바꾼다. 원래 파일은 DB/교체/<시각>/ 으로 옮긴다(최근 10번 것만 남김)
//  3) markReady: 준비를 끝냈으면 성공. 끝내지 못하고 다시 켜지면 applyOnStart 가 원래 파일로 되돌린다
// 어디까지 했는지는 DB/교체/기록.json 의 state 에 있다: waiting(1 끝) → trying(2 끝) → done 또는 restored
// index.js 가 맨 먼저 부르므로 다른 핸들러를 require 하지 않는다.

const fs = require('fs');
const path = require('path');
const { KST_OFFSET_MS } = require('./시간');

const DB_DIR = path.join(__dirname, '..', '..', 'DB');
const DIR = path.join(DB_DIR, '교체');
const NEXT = path.join(DIR, '다음');
const RECORD = path.join(DIR, '기록.json');
const KEEP = 10;
const READY_LIMIT_MS = 5 * 60_000; // 새 파일로 이만큼 지나도 준비를 못 끝내면 다시 켜서 되돌린다

function writeFile(file, data) {
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file); // 쓰다가 꺼져도 반쪽짜리가 남지 않게
}
const record = (r) => writeFile(RECORD, JSON.stringify(r));

// 마지막 교체: { state, at(ms), by(유저 ID), names, keep(원래 파일을 둔 폴더) } 또는 null
function last() {
  try { return JSON.parse(fs.readFileSync(RECORD, 'utf8')); } catch { return null; }
}

// files: [{ name, data }] — DB파일.js 로 이름과 내용을 확인한 것만 넘긴다
function schedule({ files, by }) {
  fs.rmSync(RECORD, { force: true }); // 아직 적용하지 않은 것이 있으면 없던 일로
  fs.rmSync(NEXT, { recursive: true, force: true });
  fs.mkdirSync(NEXT, { recursive: true });
  for (const f of files) writeFile(path.join(NEXT, f.name), f.data);
  const at = Date.now();
  record({ state: 'waiting', at, by, names: files.map(f => f.name), keep: new Date(at + KST_OFFSET_MS).toISOString().slice(0, 23).replace(/[T:.]/g, '-') });
}

function applyOnStart() {
  const r = last();
  if (r?.state === 'waiting') {
    const keep = path.join(DIR, r.keep);
    fs.mkdirSync(keep, { recursive: true });
    for (const name of r.names) {
      const [next, now, old] = [NEXT, DB_DIR, keep].map(dir => path.join(dir, name));
      if (!fs.existsSync(next)) continue; // 바꾸다가 꺼졌을 때: 이미 바꾼 파일
      if (fs.existsSync(now) && !fs.existsSync(old)) fs.renameSync(now, old);
      fs.renameSync(next, now);
    }
    record({ ...r, state: 'trying' });
    fs.rmSync(NEXT, { recursive: true, force: true });
    const kept = fs.readdirSync(DIR, { withFileTypes: true }).filter(e => e.isDirectory() && /^\d/.test(e.name)).map(e => e.name).sort();
    for (const dir of kept.slice(0, -KEEP)) fs.rmSync(path.join(DIR, dir), { recursive: true, force: true });
    console.log(`🔁 DB 파일을 갈아끼움: ${r.names.join(', ')} (원래 파일은 DB/교체/${r.keep})`);
    if (supervised()) setTimeout(() => { if (last()?.state === 'trying') { console.error('⚠️ 갈아끼운 DB 파일로 준비를 끝내지 못해 되돌리려고 다시 켭니다'); process.exit(1); } }, READY_LIMIT_MS).unref();
  } else if (r?.state === 'trying') {
    for (const name of r.names) {
      const now = path.join(DB_DIR, name), old = path.join(DIR, r.keep, name);
      if (fs.existsSync(old)) writeFile(now, fs.readFileSync(old)); else fs.rmSync(now, { force: true });
    }
    record({ ...r, state: 'restored' });
    console.warn(`⚠️ 갈아끼운 DB 파일로 켜지지 않아 원래 파일로 되돌림: ${r.names.join(', ')}`);
  }
}

// 봇이 준비를 끝냈다: 새 파일이 문제없다는 뜻이다
function markReady() {
  const r = last();
  if (r?.state === 'trying') record({ ...r, state: 'done' });
}

// 마지막으로 바꾸기 전의 파일들(되돌리기용): [{ name, data }]
function originals() {
  const r = last();
  if (r?.state !== 'done') return [];
  return r.names.flatMap(name => { try { return [{ name, data: fs.readFileSync(path.join(DIR, r.keep, name)) }]; } catch { return []; } });
}

// systemd 가 돌리는 중인가(꺼지면 저절로 다시 켜지는가)
const supervised = () => Boolean(process.env.INVOCATION_ID);
// 화면을 고칠 틈을 두고 정상 종료한다(index.js 의 shutdown 이 마지막으로 저장한다). systemd 가 다시 켠다.
function restartSoon() { setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1000); }

module.exports = { schedule, applyOnStart, markReady, last, originals, supervised, restartSoon };
