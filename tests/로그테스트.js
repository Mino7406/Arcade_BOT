// 날짜별 로그 저장 테스트: node tests/로그테스트.js
// 로그 모듈은 DB/를 handlers 옆 폴더로 잡으므로, 임시 폴더에 handlers·config.js를 복사해 그 안에서 돌린다.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const repo = path.join(__dirname, '..');
process.env.NODE_PATH = path.join(repo, 'node_modules');
require('module').Module._initPaths(); // 임시 폴더에서도 discord.js 등을 찾게
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'logtest-'));
fs.cpSync(path.join(repo, 'handlers'), path.join(tmp, 'handlers'), { recursive: true });
fs.cpSync(path.join(repo, 'config.js'), path.join(tmp, 'config.js'));
fs.mkdirSync(path.join(tmp, 'DB'));
const KST = 9 * 3600e3;
const at = (s) => Date.parse(s.replace(' ', 'T') + 'Z') - KST; // KST 문자열 → epoch
// 이미 쌓인 로그: 11/01~11/19 하루 3개, 11/20은 7999개. 파일 안은 최신이 위
fs.mkdirSync(path.join(tmp, 'DB', 'log'));
for (let d = 1; d <= 20; d++) {
  const n = d === 20 ? 7999 : 3, day = [];
  for (let i = 0; i < n; i++) {
    const sec = i % 60, min = Math.floor(i / 60) % 60, hr = Math.floor(i / 3600);
    day.push({ 시각: `2026-11-${String(d).padStart(2, '0')} ${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`, 유형: 't', 유저: '-', 채널: '-', 내용: `d${d}-${i}` });
  }
  fs.writeFileSync(path.join(tmp, 'DB', 'log', `2026-11-${String(d).padStart(2, '0')}.json`), JSON.stringify(day.reverse()));
}

let now = at('2026-11-20 23:59:58');
Date.now = () => now;
const L = require(path.join(tmp, 'handlers', '공통', '로그.js'));
const dir = path.join(tmp, 'DB', 'log');
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));

L.logSystem({ 유형: 't', 내용: 'new-1120' });
L.logSystem({ 유형: 't', 내용: 'new-1120-2' }); // 8000개를 넘으면 _2 파일로
L.flushLogsSync();
let files = fs.readdirSync(dir).sort();
assert.ok(files.includes('2026-11-01.json'), '오래된 날도 지우지 않음: ' + files);
assert.deepStrictEqual(read('2026-11-07.json').map(e => e.내용), ['d7-2', 'd7-1', 'd7-0']);
assert.strictEqual(read('2026-11-20.json').length, 8000);
assert.strictEqual(read('2026-11-20.json')[0].내용, 'new-1120'); // 1번 파일은 오래된 8000개, 최신이 위
assert.strictEqual(read('2026-11-20.json')[7999].내용, 'd20-0');

now = at('2026-11-21 00:00:01'); // 날짜 바뀜
L.logSystem({ 유형: 't', 내용: 'new-1121' });
L.flushLogsSync();
files = fs.readdirSync(dir).sort();
const p2 = read('2026-11-20_2.json');
assert.deepStrictEqual(p2.map(e => e.내용), ['new-1120-2']); // 이전 날짜 파일도 저장됨
assert.deepStrictEqual(read('2026-11-21.json').map(e => e.내용), ['new-1121']);
assert.ok(files.includes('2026-11-01.json'), '날짜가 바뀌어도 오래된 파일을 지우지 않음: ' + files);
assert.ok(!files.some(f => f.includes('tmp')), '임시 파일 없음: ' + files);
for (const f of files) assert.ok(fs.statSync(path.join(dir, f)).size < 2 * 1024 * 1024, f + ' 2MB 미만');
console.log('파일:', files.join(', '));
console.log('11-20 크기:', fs.statSync(path.join(dir, '2026-11-20.json')).size, 'B');

// flushLogs: 10초를 기다리지 않고 지금까지의 기록을 바로 파일로(/관리 → DB 관리에서 받기 직전)
(async () => {
  L.logSystem({ 유형: 't', 내용: 'now-1' });
  await L.flushLogs();
  assert.strictEqual(read('2026-11-21.json')[0].내용, 'now-1');
  // 쓰는 도중 들어온 기록도 같이 저장된다
  L.logSystem({ 유형: 't', 내용: 'now-2' });
  const writing = L.flushLogs();
  L.logSystem({ 유형: 't', 내용: 'now-3' });
  await L.flushLogs();
  await writing;
  assert.deepStrictEqual(read('2026-11-21.json').slice(0, 3).map(e => e.내용), ['now-3', 'now-2', 'now-1']);

  // 제외 유저 정리: 제외 목록이 그대로면 다시 켤 때 옛 로그를 전부 다시 읽지 않고, 목록이 바뀌면 다시 정리한다
  const { LOG_EXCLUDE_IDS } = require(path.join(tmp, 'config.js'));
  const file = path.join(tmp, 'handlers', '공통', '로그.js');
  const restart = () => { delete require.cache[require.resolve(file)]; const M = require(file); M.logSystem({ 유형: 't', 내용: 'boot' }); M.flushLogsSync(); };
  const old = { 시각: '2026-11-03 01:00:00', 유형: 't', 유저: `주인(${LOG_EXCLUDE_IDS[0]})`, 채널: '-', 내용: 'x' };
  const put = () => fs.writeFileSync(path.join(dir, '2026-11-03.json'), JSON.stringify([old]));
  put(); restart();
  assert.strictEqual(read('2026-11-03.json').length, 1, '목록이 그대로인데 옛 로그를 다시 정리함');
  LOG_EXCLUDE_IDS.push('999'); restart();
  assert.strictEqual(read('2026-11-03.json').length, 0, '목록이 바뀌었는데 정리하지 않음');

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('통과');
})().catch(err => { console.error(err); process.exit(1); });
