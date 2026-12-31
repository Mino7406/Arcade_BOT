#!/usr/bin/env bash
# VPS 에서 1분마다 돈다(arcade-bot-update.timer): 깃허브의 브랜치가 바뀌었으면 받아서 봇을 다시 켠다.
# 새 버전이 켜진 채로 버티지 못하면 이전 버전으로 되돌리고, 다음 커밋이 올라올 때까지 그 버전은 건너뛴다.
# 한 일 보기: journalctl -u arcade-bot-update
set -euo pipefail
APP=${APP:-/opt/arcade-bot}
UNITS=${UNITS:-/etc/systemd/system}
WATCH_S=30  # 새 버전이 이만큼(초) 꺼지지 않고 버텨야 한다

use() {  # use <쓸 커밋> <그 전 커밋>: 코드, 패키지, systemd 파일
  git reset -q --hard "$1" || return 1
  if ! git diff --quiet "$1" "$2" -- package-lock.json; then
    npm ci --omit=dev --no-audit --no-fund --loglevel=error || return 1
  fi
  cp deploy/arcade-bot*.service deploy/arcade-bot*.timer "$UNITS/" || return 1
  systemctl daemon-reload
}

stays_up() {  # 죽은 봇은 systemd 가 다른 PID 로 다시 켠다
  systemctl restart arcade-bot || return 1
  sleep 5
  local pid
  pid=$(systemctl show -p MainPID --value arcade-bot)
  sleep "$WATCH_S"
  [ "$pid" != 0 ] && [ "$(systemctl show -p MainPID --value arcade-bot)" = "$pid" ]
}

parses() {  # 문법이 깨진 코드는 봇을 끄기 전에 거른다
  local tmp ok=0
  tmp=$(mktemp -d)
  { git archive "$1" -- . ':!tests' | tar -x -C "$tmp" && find "$tmp" -name '*.js' -print0 | xargs -0 -n1 node --check; } || ok=1
  rm -rf "$tmp"
  return $ok
}

main() {
  cd "$APP"
  exec 9>.git/update.lock
  flock -n 9 || exit 0  # 다른 업데이트나 install.sh 가 도는 중
  local branch old new changed
  branch=$(git rev-parse --abbrev-ref HEAD)
  timeout 50 git fetch -q origin "$branch"
  old=$(git rev-parse HEAD)
  new=$(git rev-parse "origin/$branch")
  [ "$old" != "$new" ] || exit 0
  [ "$(cat .git/update-failed 2>/dev/null || true)" != "$new" ] || exit 0

  changed=$(git diff --name-only "$old" "$new")
  if ! grep -qvE '^(tests/|README\.md$|version\.json$|\.git)' <<<"$changed"; then
    git reset -q --hard "$new"
    echo "${new:0:7}: 봇이 쓰는 파일은 그대로라 다시 켜지 않음"
  elif parses "$new" && use "$new" "$old" && stays_up; then
    rm -f .git/update-failed
    echo "업데이트: ${old:0:7} → ${new:0:7}"
  else
    echo "$new" > .git/update-failed
    echo "${new:0:7} 은(는) 켜지지 않음: ${old:0:7} 로 되돌림"
    if [ "$(git rev-parse HEAD)" != "$old" ]; then
      use "$old" "$new" || true
      systemctl restart arcade-bot
    fi
  fi
}

main "$@"  # (맨 끝에 둔다: 업데이트가 이 파일을 바꾸기 전에 bash 가 끝까지 읽어 두게)
