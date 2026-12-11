// 종료기록.js — 봇이 왜 꺼졌는지 다음에 켤 때 알 수 있게 남긴다.
// 호스트의 메모리 초과 강제 종료(SIGKILL)나 V8 힙 한도 초과(FATAL ERROR)로 죽으면 그 순간엔 JS가 한 줄도 못 돈다.
// 그래서 살아 있는 동안 30초마다(상호작용이 있으면 1초 뒤에도) DB/heartbeat.json 에 메모리·최근 활동을 덮어쓰고,
// 정상 종료(SIGTERM/SIGINT)·process.exit 면 그 사실을 적어 둔다. 다음 시작 때 이 파일을 읽어
// 정상 종료가 아니었으면 마지막 상태로 원인을 추정한 한 줄을 돌려준다(index.js 가 로그·콘솔에 남김).
// 힙 한도 초과는 Node 진단 리포트(DB/report)가 남으므로 그 내용(원인·JS 스택)을 같이 적고 리포트는 지운다.
const fs = require('fs');
const path = require('path');
const v8 = require('v8');
const { monitorEventLoopDelay } = require('perf_hooks');
const { KST_OFFSET_MS } = require('./시간');

const DB_DIR = path.join(__dirname, '..', '..', 'DB');
const FILE = path.join(DB_DIR, 'heartbeat.json');
const REPORT_DIR = path.join(DB_DIR, 'report');
const EXIT_LOG = path.join(DB_DIR, 'exit-code.log'); // scripts/start.sh 가 node 종료 코드를 남기는 곳
const EXIT_MEANING = {
  137: 'SIGKILL — 호스트가 프로세스만 강제 종료(메모리 초과 OOM Kill 또는 강제 정지)',
  139: 'SIGSEGV — 네이티브 모듈 크래시(canvas 등)',
  134: 'SIGABRT — V8·네이티브 abort',
};
const BEAT_MS = 30_000;
const NOTE_FLUSH_MS = 1000;   // 상호작용 직후 죽는 경우도 직전 활동이 남게, 활동이 있으면 1초 뒤 한 번 더 쓴다
const RECENT_KEPT = 5;
const PLAN_RAM_MB = 256;      // 디스호스트 요금제 RAM
const LOOP_STALL_MS = 10_000; // 이만큼 이벤트 루프가 멈췄으면 "응답 없음"으로 본다

const loop = monitorEventLoopDelay({ resolution: 50 });
let state = null;
let getPing = () => null;
const recent = [];
let lastError = null;
let peakRssMb = 0;
let flushTimer = null;

const mb = (n) => Math.round(n / 1048576);
const kst = (ms) => new Date(ms + KST_OFFSET_MS).toISOString().slice(5, 19).replace('T', ' ');
const minutes = (ms) => Math.max(0, Math.round(ms / 60000));

function writeSync(obj) {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, FILE); // 쓰는 도중 죽어도 이전 기록이 깨지지 않게
}

function persist(extra = {}) {
  if (!state) return;
  const mem = process.memoryUsage();
  peakRssMb = Math.max(peakRssMb, mb(mem.rss));
  state = {
    ...state,
    at: Date.now(),
    rssMb: mb(mem.rss),
    peakRssMb,
    heapMb: mb(mem.heapUsed),
    heapLimitMb: mb(v8.getHeapStatistics().heap_size_limit),
    externalMb: mb(mem.external),
    loopMaxMs: Math.round(loop.max / 1e6),
    ping: getPing(),
    recent: [...recent],
    lastError,
    ...extra,
  };
  try { writeSync(state); } catch (e) { console.error('생존 기록 저장 실패:', e.message); }
}

function readPrevious() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; }
}

// 지난 실행 중에 생긴 치명 오류 리포트(가장 최근 것)를 읽어 요약하고, 리포트 파일은 모두 지운다.
function takeFatalReport(since) {
  let files = [];
  try { files = fs.readdirSync(REPORT_DIR).filter(f => f.endsWith('.json')); } catch { return null; }
  let found = null;
  for (const f of files) {
    const file = path.join(REPORT_DIR, f);
    try {
      const st = fs.statSync(file);
      if (!since || st.mtimeMs >= since) {
        const r = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!found || st.mtimeMs > found.at) {
          const stack = (r.javascriptStack?.stack ?? []).filter(l => l && l !== 'Unavailable.').slice(0, 3).map(l => l.trim()).join(' ← ');
          found = { at: st.mtimeMs, event: r.header?.event ?? '?', trigger: r.header?.trigger ?? '?', stack };
        }
      }
    } catch { /* 깨진 리포트는 건너뛴다 */ }
    try { fs.unlinkSync(file); } catch { /* 지우지 못해도 다음에 다시 시도 */ }
  }
  return found;
}

// 실행 셸(scripts/start.sh)이 남긴 지난 node 종료 코드. 읽은 뒤 지운다.
function takeExitLog(since) {
  let text;
  try { text = fs.readFileSync(EXIT_LOG, 'utf8'); } catch { return null; }
  try { fs.unlinkSync(EXIT_LOG); } catch { /* 다음에 다시 시도 */ }
  const last = text.trim().split('\n').filter(Boolean).pop();
  if (!last) return null;
  const [sec, code] = last.trim().split(/\s+/).map(Number);
  if (!Number.isFinite(sec) || !Number.isFinite(code) || (since && sec * 1000 < since)) return null;
  return { at: sec * 1000, code };
}

// 지난 실행이 어떻게 끝났는지 한 줄로. 기록이 없으면(처음 켬) null.
// exit: 실행 셸이 남긴 종료 코드({ at, code }) — 래퍼로 켠 실행(prev.wrapped)인데 없으면 서버째 꺼진 것.
function describePrevious(prev, report, now = Date.now(), exit = null) {
  if (!prev?.startedAt) return null;
  const upMin = minutes((prev.at ?? prev.startedAt) - prev.startedAt);
  if (prev.ended?.how === 'signal') return { abnormal: false, text: `이전 종료: 정상 (${prev.ended.signal} 수신, 가동 ${upMin}분)` };
  if (prev.ended?.how === 'exit' && prev.ended.code === 0) return { abnormal: false, text: `이전 종료: 정상 (process.exit(0), 가동 ${upMin}분)` };

  let cause;
  if (prev.ended?.how === 'exit') cause = `코드에서 process.exit(${prev.ended.code}) 호출`;
  else if (report) cause = `V8 치명 오류 — ${report.event} (${report.trigger})${report.stack ? ` · JS 스택: ${report.stack}` : ''}`;
  else if (exit) cause = `node 종료 코드 ${exit.code}${EXIT_MEANING[exit.code] ? ` = ${EXIT_MEANING[exit.code]}` : ''}${exit.code === 137 && prev.rssMb >= PLAN_RAM_MB - 40 ? ' · RAM 한도 근접이라 OOM Kill 쪽' : ''}`;
  else if (prev.wrapped) cause = '실행 셸도 종료 코드를 못 남김 → 봇 프로세스가 아니라 서버(컨테이너) 전체가 꺼짐 — 호스트 쪽 정지·점검·노드 이동·전원 문제';
  else if (prev.heapLimitMb && prev.heapMb >= prev.heapLimitMb * 0.85) cause = `힙 사용량이 한도(${prev.heapLimitMb}MB)에 근접 → 힙 메모리 초과로 죽었을 가능성 높음`;
  else if (prev.rssMb >= PLAN_RAM_MB - 20) cause = `RAM이 요금제 한도(${PLAN_RAM_MB}MB)에 근접 → 호스트가 메모리 초과로 강제 종료(OOM Kill)했을 가능성 높음`;
  else if (prev.loopMaxMs >= LOOP_STALL_MS) cause = `직전에 이벤트 루프가 ${Math.round(prev.loopMaxMs / 1000)}초 멈춤 → 응답 없음으로 강제 종료됐을 수 있음`;
  else cause = '메모리·루프 모두 여유 → 호스트 쪽 강제 종료·재시작(콘솔 강제 정지·서버 점검·노드 이동) 또는 네이티브 크래시로 추정';

  const recentText = (prev.recent ?? []).map(r => `${r.what}(${kst(r.t).slice(6)})`).join(', ');
  const parts = [
    `이전 실행이 비정상 종료됨 — 마지막 생존 ${kst(prev.at)}${prev.ended ? '' : ` (그 뒤 ${BEAT_MS / 1000}초 안에 꺼짐)`}, 가동 ${upMin}분, 꺼져 있던 시간 약 ${minutes(now - prev.at)}분`,
    `추정 원인: ${cause}`,
    `마지막 상태: RSS ${prev.rssMb}MB(최고 ${prev.peakRssMb ?? prev.rssMb}MB) · 힙 ${prev.heapMb}/${prev.heapLimitMb}MB · 외부 ${prev.externalMb}MB · 루프 지연 최대 ${prev.loopMaxMs}ms · 핑 ${prev.ping ?? '-'}ms`,
  ];
  if (recentText) parts.push(`직전 활동: ${recentText}`);
  if (prev.lastError) parts.push(`마지막 오류(${kst(prev.lastError.t)}): ${prev.lastError.message}`);
  return { abnormal: true, text: parts.join(' / ') };
}

// 봇 시작 때 한 번. 지난 실행 요약을 돌려준다({ abnormal, text } 또는 null).
function start(opts = {}) {
  if (state) return null;
  if (opts.getPing) getPing = () => { try { return opts.getPing(); } catch { return null; } };
  const prev = readPrevious();
  const report = takeFatalReport(prev?.startedAt);
  const exit = takeExitLog(prev?.startedAt);
  const summary = describePrevious(prev, report, Date.now(), exit);

  // 힙 한도 초과 같은 V8 치명 오류 때 진단 리포트를 남긴다(환경변수=토큰은 빼고, 한 줄 JSON).
  try {
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    process.report.directory = REPORT_DIR;
    process.report.compact = true;
    if ('excludeEnv' in process.report) process.report.excludeEnv = true;
    process.report.reportOnFatalError = true;
  } catch (e) {
    console.error('진단 리포트 설정 실패:', e.message);
  }

  loop.enable();
  state = { pid: process.pid, startedAt: Date.now(), wrapped: process.env.EXIT_LOG_WRAPPER === '1' };
  persist();
  setInterval(() => { persist(); loop.reset(); }, BEAT_MS).unref();
  // process.exit(코드)·이벤트 루프가 비어 끝난 경우. 신호로 끝난 경우는 markClean 이 먼저 적어 둔다.
  process.on('exit', (code) => { if (!state.ended) persist({ ended: { how: 'exit', code } }); });
  return summary;
}

// 정상 종료(SIGTERM/SIGINT) 직전에 부른다.
function markClean(signal) {
  persist({ ended: { how: 'signal', signal } });
}

// 최근 활동(상호작용 등) — 죽기 직전에 무엇을 하고 있었는지 보이게.
function note(what) {
  recent.push({ t: Date.now(), what: String(what).slice(0, 60) });
  if (recent.length > RECENT_KEPT) recent.shift();
  if (state && !flushTimer) flushTimer = setTimeout(() => { flushTimer = null; persist(); }, NOTE_FLUSH_MS).unref();
}

function noteError(err) {
  lastError = { t: Date.now(), message: String(err?.stack ?? err?.message ?? err).split('\n').slice(0, 2).join(' ').slice(0, 200) };
}

module.exports = { start, markClean, note, noteError, describePrevious };
