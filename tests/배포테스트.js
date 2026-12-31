// 자동 업데이트(deploy/update.sh) 테스트: node tests/배포테스트.js
// 진짜 git 저장소 두 개(깃허브 역할·서버 역할)로 돌리고, systemctl·npm·sleep 만 가짜로 바꾼다(네트워크 없음). 리눅스에서만 돈다.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { execFileSync, spawnSync, spawn } = require('child_process');
if (process.platform === 'win32' || spawnSync('sh', ['-c', 'command -v bash flock git'], { stdio: 'ignore' }).status !== 0) {
  console.log('건너뜀: bash·flock·git 이 있는 리눅스에서만 돕니다');
  process.exit(0);
}
const repo = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploytest-'));
// 가짜 systemctl: restart 하면 새 PID 를 주고, 봇처럼 준비가 끝났다는 표시(.git/ready)를 남긴다. index.js 에 적힌 글자로 고장 난 봇을 흉내 낸다:
// dies = 켜지자마자 꺼짐 · flaps = 준비는 끝나지만 계속 다시 켜짐 · notready = 켜져 있지만 준비가 끝나지 않음(시작 도중 오류)
// $LOG.outage = 디스코드 장애(어느 버전도 준비되지 않음) · $LOG.cut = 다시 켠 직후 업데이트가 끊김(서버 재부팅)
const SYSTEMCTL = `#!/bin/bash
echo "$*" >> "$LOG"
n=$(cat "$LOG.pid" 2>/dev/null || echo 100)
case "$1" in
  restart)
    echo $((n + 1)) > "$LOG.pid"
    grep -qE 'dies|notready' index.js || [ -e "$LOG.outage" ] || touch .git/ready
    [ ! -e "$LOG.cut" ] || { rm "$LOG.cut"; kill -KILL $PPID; };;
  show) if grep -q dies index.js; then echo 0; elif grep -q flaps index.js; then echo $((n + 1)) | tee "$LOG.pid"; else echo "$n"; fi;;
esac
`;
// 가짜 npm: 지금 폴더에 node_modules 를 만들고 어느 lock 으로 만들었는지 적는다. $LOG.npmfail 이면 만들다 실패한다.
const NPM = `#!/bin/bash
echo "npm $*" >> "$LOG"
rm -rf node_modules && mkdir node_modules
[ ! -e "$LOG.npmfail" ] && cp package-lock.json node_modules/from
`;
let count = 0;
function server() {
  const dir = path.join(tmp, String(++count));
  const home = path.join(dir, 'github'), app = path.join(dir, 'app'), units = path.join(dir, 'units'), bin = path.join(dir, 'bin'), log = path.join(dir, 'log');
  for (const d of [path.join(home, 'deploy'), units, bin]) fs.mkdirSync(d, { recursive: true });
  const env = {
    ...process.env, LOG: log, APP: app, UNITS: units, PATH: `${bin}:${process.env.PATH}`,
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  };
  const git = (at, ...a) => execFileSync('git', ['-C', at, ...a], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const script = (name, body) => fs.writeFileSync(path.join(bin, name), body, { mode: 0o755 });
  script('systemctl', SYSTEMCTL);
  script('sleep', '#!/bin/bash\n');
  script('npm', NPM);
  git(home, 'init', '-q', '-b', 'main');
  fs.cpSync(path.join(repo, 'deploy'), path.join(home, 'deploy'), { recursive: true });
  const s = {
    app, units, env,
    push(files) {
      for (const [name, body] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(home, name)), { recursive: true });
        fs.writeFileSync(path.join(home, name), body);
      }
      git(home, 'add', '-A'); git(home, 'commit', '-q', '-m', 'x');
      return git(home, 'rev-parse', 'HEAD');
    },
    // 타이머가 한 번 돈 것: [출력 줄들, 한 일(systemctl show 제외)]
    minute({ cut = false } = {}) {
      fs.writeFileSync(log, '');
      const r = spawnSync('bash', [path.join(app, 'deploy/update.sh')], { env, encoding: 'utf8', timeout: 30000 });
      if (!cut) assert.strictEqual(r.status, 0, r.stderr);
      return [r.stdout.trim(), fs.readFileSync(log, 'utf8').split('\n').filter(l => l && !l.startsWith('show'))];
    },
    runs: () => git(app, 'rev-parse', 'HEAD'),
    // 상황 켜고 끄기: npmfail · outage · cut
    set: (what, on = true) => (on ? fs.writeFileSync(`${log}.${what}`, '') : fs.rmSync(`${log}.${what}`, { force: true })),
    failed: () => { try { return fs.readFileSync(path.join(app, '.git/update-failed'), 'utf8').trim(); } catch { return null; } },
    modules: () => fs.readFileSync(path.join(app, 'node_modules/from'), 'utf8').trim(), // 지금 깔린 패키지가 어느 lock 으로 만든 것인지
  };
  s.first = s.push({ 'index.js': 'console.log(1);\n', 'package-lock.json': '{}\n', '.gitignore': 'env\nDB/\nnode_modules/\n', 'handlers/이름.js': 'module.exports = 1;\n' });
  execFileSync('git', ['clone', '-q', home, app], { env });
  fs.mkdirSync(path.join(app, 'DB'));
  fs.writeFileSync(path.join(app, 'DB/levels.json'), '{"u":1}');
  fs.writeFileSync(path.join(app, 'env'), 'TOKEN=x');
  fs.mkdirSync(path.join(app, 'node_modules'));
  fs.writeFileSync(path.join(app, 'node_modules/from'), '{}\n');
  return s;
}
const RESTART = 'restart arcade-bot';
const tests = {
  '새 커밋을 한 번만 받아 다시 켜고, DB·env 는 그대로 둔다'() {
    const s = server();
    assert.deepStrictEqual(s.minute(), ['', []]);
    const next = s.push({ 'index.js': 'console.log(2);\n' });
    const [said, did] = s.minute();
    assert.strictEqual(said, `업데이트: ${s.first.slice(0, 7)} → ${next.slice(0, 7)}`);
    assert.deepStrictEqual(did, ['daemon-reload', RESTART]);
    assert.strictEqual(s.runs(), next);
    assert.strictEqual(fs.readFileSync(path.join(s.app, 'DB/levels.json'), 'utf8'), '{"u":1}');
    assert.strictEqual(fs.readFileSync(path.join(s.app, 'env'), 'utf8'), 'TOKEN=x');
    assert.ok(fs.existsSync(path.join(s.units, 'arcade-bot-update.timer')) && fs.existsSync(path.join(s.units, 'arcade-bot.service')));
    assert.deepStrictEqual(s.minute(), ['', []]);
  },
  '패키지가 바뀌면 봇을 끄기 전에 받아 두고 바꾼다'() {
    const s = server();
    s.push({ 'package-lock.json': '{"a":1}\n' });
    const did = s.minute()[1];
    assert.ok(did[0].startsWith('npm ci') && did.at(-1) === RESTART && did.length === 3, did.join(' | '));
    assert.strictEqual(s.modules(), '{"a":1}');
    assert.deepStrictEqual(fs.readdirSync(path.join(s.app, '.git')).filter(f => /next|modules/.test(f)), [], '임시 폴더가 남음');
  },
  '켜지지 않는 버전은 예전 패키지까지 되돌리고, 다음 커밋까지 다시 시도하지 않는다'() {
    for (const body of ['// dies\n', '// flaps\n', '// notready\n']) {
      const s = server();
      const bad = s.push({ 'index.js': body, 'package-lock.json': '{"a":1}\n' });
      const [said, did] = s.minute();
      assert.strictEqual(said, `${bad.slice(0, 7)} 은(는) 켜지지 않음: ${s.first.slice(0, 7)} 로 되돌림`);
      assert.deepStrictEqual([s.runs(), s.failed(), s.modules()], [s.first, bad, '{}'], body);
      assert.deepStrictEqual([did.filter(d => d === RESTART).length, did.filter(d => d.startsWith('npm')).length], [2, 1], body); // 되돌릴 때는 다시 받지 않는다
      assert.deepStrictEqual(s.minute(), ['', []]);
      const good = s.push({ 'index.js': 'console.log(3);\n' });
      s.minute();
      assert.deepStrictEqual([s.runs(), s.failed(), s.modules()], [good, null, '{"a":1}']);
    }
  },
  '문법이 깨진 코드·스크립트는 봇을 건드리지 않고 건너뛴다(한글 이름 파일도)'() {
    for (const name of ['index.js', 'handlers/이름.js', 'deploy/update.sh', 'scripts/start.sh']) {
      const s = server();
      const bad = s.push({ [name]: 'if ( {\n' });
      const [said, did] = s.minute();
      assert.strictEqual(said.split('\n').at(-1), `${bad.slice(0, 7)} 은(는) 문법 오류가 있어 건너뜀`, name);
      assert.deepStrictEqual([did, s.runs(), s.failed()], [[], s.first, bad], name);
      assert.deepStrictEqual(s.minute(), ['', []]);
    }
  },
  '패키지를 받지 못하면 봇을 그대로 두고 다음에 다시 시도한다'() {
    const s = server();
    const next = s.push({ 'package-lock.json': '{"a":1}\n' });
    s.set('npmfail');
    const did = s.minute()[1];
    assert.ok(!did.includes(RESTART), did.join(' | '));
    assert.deepStrictEqual([s.runs(), s.failed(), s.modules()], [s.first, null, '{}']);
    s.set('npmfail', false);
    s.minute();
    assert.deepStrictEqual([s.runs(), s.modules()], [next, '{"a":1}']);
  },
  '업데이트가 도중에 끊기면 다음에 되돌리고 처음부터 다시 한다'() {
    const s = server();
    const next = s.push({ 'index.js': 'console.log(2);\n', 'package-lock.json': '{"a":1}\n' });
    s.set('cut');
    s.minute({ cut: true });
    assert.deepStrictEqual([s.runs(), s.failed()], [next, null]); // 확인하지 못한 새 버전으로 바뀐 채 멈춤
    const [said, did] = s.minute();
    assert.ok(said.includes('도중에 끊김') && said.includes(`업데이트: ${s.first.slice(0, 7)} → ${next.slice(0, 7)}`), said);
    assert.strictEqual(did.at(-1), RESTART);
    assert.deepStrictEqual([s.runs(), s.modules()], [next, '{"a":1}']);
    assert.deepStrictEqual(s.minute(), ['', []]);
    // 끊긴 버전이 고장 난 버전이어도 결국 예전 버전으로 돌아온다
    const bad = s.push({ 'index.js': '// notready\n', 'package-lock.json': '{"b":1}\n' });
    s.set('cut');
    s.minute({ cut: true });
    s.minute();
    assert.deepStrictEqual([s.runs(), s.failed(), s.modules()], [next, bad, '{"a":1}']);
  },
  '디스코드 장애로 어느 버전도 안 켜지면 새 버전 탓으로 굳히지 않는다'() {
    const s = server();
    const next = s.push({ 'index.js': 'console.log(2);\n' });
    s.set('outage');
    s.minute();
    assert.deepStrictEqual([s.runs(), s.failed()], [s.first, null]);
    s.set('outage', false);
    s.minute();
    assert.deepStrictEqual([s.runs(), s.failed()], [next, null]);
  },
  '설명서·테스트만 바뀌면 다시 켜지 않는다'() {
    const s = server();
    const next = s.push({ 'README.md': 'x', 'tests/로그테스트.js': '' });
    const [said, did] = s.minute();
    assert.ok(said.includes('다시 켜지 않음') && did.length === 0 && s.runs() === next, said);
    assert.deepStrictEqual(s.minute(), ['', []]);
    // 고장 난 커밋을 되돌리는 커밋이면 봇이 쓰는 파일은 그대로다: 경고도 지운다
    s.push({ 'index.js': '// dies\n' });
    s.minute();
    assert.ok(s.failed());
    s.push({ 'index.js': 'console.log(1);\n', 'README.md': 'y' });
    assert.deepStrictEqual(s.minute()[1], []);
    assert.strictEqual(s.failed(), null);
  },
  '매일 백업: DB 를 그날 파일로 묶고 최근 30개만 남긴다'() {
    const s = server();
    fs.mkdirSync(path.join(s.app, 'DB/log'));
    fs.writeFileSync(path.join(s.app, 'DB/log/2026-12-31.json'), '[]');
    fs.writeFileSync(path.join(s.app, 'DB/raid.json.tmp'), 'x'); // 쓰는 중인 임시 파일
    const out = path.join(s.app, '..', 'backup');
    fs.mkdirSync(out);
    for (let i = 1; i <= 35; i++) fs.writeFileSync(path.join(out, `2020-01-${String(i).padStart(2, '0')}.tar.gz`), '');
    fs.writeFileSync(path.join(out, '메모.txt'), '손으로 둔 파일');
    const run = () => spawnSync('bash', [path.join(s.app, 'deploy/backup.sh')], { env: { ...s.env, OUT: out }, encoding: 'utf8' });
    const r = run();
    assert.strictEqual(r.status, 0, r.stderr);
    const today = `${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)}.tar.gz`; // 한국 날짜
    const kept = fs.readdirSync(out).sort();
    assert.deepStrictEqual(kept.filter(f => f.endsWith('.tar.gz')).length, 30);
    assert.ok(kept.includes(today) && kept.includes('2020-01-35.tar.gz') && !kept.includes('2020-01-06.tar.gz') && kept.includes('메모.txt'), kept.join());
    assert.strictEqual(fs.statSync(path.join(out, today)).mode & 0o077, 0, '다른 계정이 읽을 수 있음');
    // 되돌리기: 빈 폴더에 풀면 그대로 나온다
    const back = path.join(s.app, '..', 'back');
    fs.mkdirSync(back);
    execFileSync('tar', ['-xzf', path.join(out, today), '-C', back]);
    assert.strictEqual(fs.readFileSync(path.join(back, 'DB/levels.json'), 'utf8'), '{"u":1}');
    assert.deepStrictEqual(fs.readdirSync(path.join(back, 'DB')).sort(), ['levels.json', 'log']);
    // 실패하면 실패로 끝나고, 이미 있는 백업은 그대로 둔다
    fs.rmSync(path.join(s.app, 'DB'), { recursive: true });
    assert.notStrictEqual(run().status, 0);
    assert.deepStrictEqual(fs.readdirSync(out).sort(), kept);
  },
  '동시에 두 번 돌지 않는다'() {
    const s = server();
    s.push({ 'index.js': 'console.log(2);\n' });
    const lock = path.join(s.app, '.git/update.lock');
    fs.writeFileSync(lock, '');
    const held = spawn('flock', [lock, 'sh', '-c', `touch ${lock}.held; exec /bin/sleep 30`], { stdio: 'ignore', detached: true });
    while (!fs.existsSync(`${lock}.held`)) spawnSync('/bin/sleep', ['0.05']);
    assert.deepStrictEqual(s.minute(), ['', []]);
    assert.strictEqual(s.runs(), s.first);
    process.kill(-held.pid);
    spawnSync('/bin/sleep', ['0.2']);
    assert.ok(s.minute()[1].includes(RESTART));
  },
};
let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log('✅', name); } catch (err) { failed++; console.error('❌', name, '\n', err); }
}
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
