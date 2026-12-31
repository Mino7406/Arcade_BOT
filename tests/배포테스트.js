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
// index.js 에 'dies' 가 있으면 켜지자마자 꺼지는 봇, 'flaps' 면 계속 다시 켜지는 봇 흉내
const SYSTEMCTL = `#!/bin/bash
echo "$*" >> "$LOG"
n=$(cat "$LOG.pid" 2>/dev/null || echo 100)
case "$1" in
  restart) echo $((n + 1)) > "$LOG.pid";;
  show) if grep -q dies index.js; then echo 0; elif grep -q flaps index.js; then echo $((n + 1)) | tee "$LOG.pid"; else echo "$n"; fi;;
esac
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
  script('npm', '#!/bin/bash\necho "npm $*" >> "$LOG"\n[ ! -e "$LOG.npmfail" ]\n');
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
    minute() {
      fs.writeFileSync(log, '');
      const r = spawnSync('bash', [path.join(app, 'deploy/update.sh')], { env, encoding: 'utf8', timeout: 30000 });
      assert.strictEqual(r.status, 0, r.stderr);
      return [r.stdout.trim(), fs.readFileSync(log, 'utf8').split('\n').filter(l => l && !l.startsWith('show'))];
    },
    runs: () => git(app, 'rev-parse', 'HEAD'),
    failNpm: (on) => (on ? fs.writeFileSync(`${log}.npmfail`, '') : fs.rmSync(`${log}.npmfail`, { force: true })),
  };
  s.first = s.push({ 'index.js': 'console.log(1);\n', 'package-lock.json': '{}\n', '.gitignore': 'env\nDB/\nnode_modules/\n', 'handlers/이름.js': 'module.exports = 1;\n' });
  execFileSync('git', ['clone', '-q', home, app], { env });
  fs.mkdirSync(path.join(app, 'DB'));
  fs.writeFileSync(path.join(app, 'DB/levels.json'), '{"u":1}');
  fs.writeFileSync(path.join(app, 'env'), 'TOKEN=x');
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
  '패키지가 바뀌면 다시 켜기 전에 설치한다'() {
    const s = server();
    s.push({ 'package-lock.json': '{"a":1}\n' });
    const did = s.minute()[1];
    assert.ok(did[0].startsWith('npm ci') && did.at(-1) === RESTART, did.join(' | '));
  },
  '켜지지 않는 버전은 되돌리고, 다음 커밋까지 다시 시도하지 않는다'() {
    for (const [body, restarts] of [['// dies\n', 2], ['// flaps\n', 2], ['function broken( {\n', 0]]) { // 문법이 깨진 코드는 봇을 끄지도 않는다
      const s = server();
      const bad = s.push({ 'index.js': body });
      const [said, did] = s.minute();
      assert.strictEqual(said.split('\n').at(-1), `${bad.slice(0, 7)} 은(는) 켜지지 않음: ${s.first.slice(0, 7)} 로 되돌림`);
      assert.strictEqual(s.runs(), s.first);
      assert.strictEqual(did.filter(d => d === RESTART).length, restarts, body);
      assert.strictEqual(fs.readFileSync(path.join(s.app, '.git/update-failed'), 'utf8').trim(), bad);
      assert.deepStrictEqual(s.minute(), ['', []]);
      const good = s.push({ 'index.js': 'console.log(3);\n' });
      s.minute();
      assert.strictEqual(s.runs(), good);
      assert.ok(!fs.existsSync(path.join(s.app, '.git/update-failed')));
    }
  },
  '하위 폴더(한글 이름) 파일의 문법 오류도 켜기 전에 잡는다'() {
    const s = server();
    s.push({ 'handlers/이름.js': 'const = 1;\n' });
    const did = s.minute()[1];
    assert.ok(!did.includes(RESTART) && s.runs() === s.first);
  },
  '패키지 설치가 실패하면 되돌리고 예전 패키지로 다시 켠다'() {
    const s = server();
    s.push({ 'package-lock.json': '{"a":1}\n' });
    s.failNpm(true);
    s.minute();
    assert.strictEqual(s.runs(), s.first);
  },
  '설명서·테스트만 바뀌면(훅이 고친 version.json 포함) 다시 켜지 않는다'() {
    const s = server();
    const next = s.push({ 'README.md': 'x', 'tests/x.js': '', 'version.json': '{}' });
    const [said, did] = s.minute();
    assert.ok(said.includes('다시 켜지 않음') && did.length === 0 && s.runs() === next, said);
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
