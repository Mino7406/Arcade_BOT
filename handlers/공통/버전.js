// 버전.js — 지금 실행 중인 코드가 어느 커밋인지 알아낸다(봇 시작 때 콘솔에 한 줄, /관리 첫 화면에 한 줄).
//
// 이 모듈은 다른 핸들러를 require 하지 않는다(fs·child_process만 사용).

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');

function readCommit() {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%h%x1f%s%x1f%cd', '--date=format:%m/%d %H:%M'], {
      cwd: ROOT, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    }).trim();
    if (!out) return null;
    const [hash, subject, date] = out.split('\x1f');
    return { hash, subject, date };
  } catch {
    return null;
  }
}

// 켜질 때 한 번만 읽는다: 설명서만 바뀐 업데이트처럼 재시작 없이 파일만 새 커밋이 되기도 해서, 나중에 읽으면 실행 중인 코드와 다를 수 있다.
const COMMIT = readCommit();
const STARTED = Math.floor(Date.now() / 1000);

// /관리 첫 화면의 버전 줄. 예: "버전 `c88276c` · 3시간 전 켜짐"
// 새 버전이 켜지지 않아 되돌아왔거나 문법 오류로 건너뛰었으면(deploy/update.sh 가 .git/update-failed 에 그 커밋을 적어 둠) 둘째 줄로 알린다.
function versionLine() {
  const line = `버전 ${COMMIT ? `\`${COMMIT.hash}\`` : '?'} · <t:${STARTED}:R> 켜짐`;
  let failed = '';
  try { failed = fs.readFileSync(path.join(ROOT, '.git', 'update-failed'), 'utf8').trim(); } catch { /* 되돌아온 적 없음 */ }
  return failed ? `${line}\n-# ⚠️ 새 버전 \`${failed.slice(0, 7)}\`에 문제가 있어 이전 버전을 쓰고 있어요` : line;
}

// 시작 준비가 모두 끝났다고 남긴다. deploy/update.sh 가 새 버전이 제대로 켜졌는지 이것으로 확인한다. .git 이 없는 곳에서는 할 일이 없다.
function markReady() {
  try { fs.writeFileSync(path.join(ROOT, '.git', 'ready'), ''); } catch { /* .git 없음 */ }
}

// 콘솔에 찍을 한 줄. 예: "📦 실행 중인 커밋: 1961ab2 — 해킹 툴 사용 이모지 테두리를… (11/15 18:40)"
function commitLine() {
  if (!COMMIT) return '📦 실행 중인 커밋: 알 수 없음(git 저장소가 아님)';
  const { hash, subject, date } = COMMIT;
  return `📦 실행 중인 커밋: ${hash} — ${subject.length > 60 ? `${subject.slice(0, 60)}…` : subject} (${date})`;
}

module.exports = { commitLine, versionLine, markReady };
