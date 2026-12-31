// 버전 표시 테스트: node tests/버전테스트.js
// /관리 첫 화면의 "버전 <커밋 코드> · 켜진 시각" 줄. git 이 있는 서버, .git 없이 파일만 받는 호스팅, 되돌아온 경우를 임시 폴더에서 본다.
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { execFileSync } = require('child_process');
const repo = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vertest-'));
process.env.GIT_CEILING_DIRECTORIES = os.tmpdir(); // 임시 폴더 바깥의 저장소를 읽지 않게
const load = (dir) => { const f = path.join(dir, 'handlers', '공통', '버전.js'); delete require.cache[require.resolve(f)]; return require(f); };
const make = (name) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, 'handlers', '공통'), { recursive: true });
  fs.copyFileSync(path.join(repo, 'handlers', '공통', '버전.js'), path.join(dir, 'handlers', '공통', '버전.js'));
  return dir;
};
try {
  // 1) git 이 있는 서버: 커밋 코드
  const server = make('server');
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.hooksPath=/dev/null', ...a], { cwd: server, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', '첫 커밋');
  const first = git('log', '-1', '--format=%h');
  const v = load(server);
  assert.match(v.versionLine(), new RegExp(`^버전 \`${first}\` · <t:\\d+:R> 켜짐$`));

  // 켜진 뒤 파일만 새 커밋이 되어도(재시작이 필요 없는 업데이트) 실행 중인 커밋을 보여 준다
  fs.writeFileSync(path.join(server, 'README.md'), 'x'); git('add', '-A'); git('commit', '-q', '-m', '설명서');
  assert.ok(v.versionLine().includes(first), '실행 중인 커밋이 아니라 새 커밋을 보여 줌');

  // 2) 새 버전이 안 켜져서 되돌아온 경우
  fs.writeFileSync(path.join(server, '.git', 'update-failed'), 'abcdef0123456789\n');
  assert.match(v.versionLine(), /\n-# ⚠️ 새 버전 `abcdef0`/);

  // 준비가 끝났다는 표시(deploy/update.sh 가 본다). .git 이 없으면 조용히 넘어간다
  v.markReady();
  assert.ok(fs.existsSync(path.join(server, '.git', 'ready')));
  load(make('nogit')).markReady();

  // 3) .git 없는 호스팅: 커밋 시각이라도(보는 사람의 시간대로)
  const files = make('files');
  fs.writeFileSync(path.join(files, 'version.json'), JSON.stringify({ subject: '제목', date: '12/30 10:13', committedAt: '2026-12-30T10:13:00+00:00' }));
  assert.match(load(files).versionLine(), /^버전 <t:1798625580:f> 커밋 · <t:\d+:R> 켜짐$/);

  // 4) 아무것도 없음
  assert.match(load(make('none')).versionLine(), /^버전 \? · <t:\d+:R> 켜짐$/);
  console.log('통과');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
