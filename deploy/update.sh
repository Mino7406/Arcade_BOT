#!/usr/bin/env bash
# VPS 에서 1분마다 돈다(arcade-bot-update.timer): 깃허브의 브랜치가 바뀌었으면 받아서 봇을 다시 켠다.
# 새 버전이 제대로 켜지지 않으면 이전 버전으로 되돌리고, 다음 커밋이 올라올 때까지 그 버전은 건너뛴다.
# 도중에 끊겨도(서버 재부팅 등) 다음 실행 때 되돌린 뒤 처음부터 다시 한다. 한 일 보기: journalctl -u arcade-bot-update
#
# .git 안에 두는 것: running = 잘 켜진 것을 확인한 커밋 · update-failed = 켜지지 않아 건너뛸 커밋(/관리에 나온다)
#   ready = 봇이 준비를 끝냈다는 표시(봇이 만든다) · next = 새 버전을 미리 풀어 보는 곳 · modules.<커밋> = 그 커밋이 쓰던 node_modules
set -euo pipefail
APP=${APP:-/opt/arcade-bot}
UNITS=${UNITS:-/etc/systemd/system}
READY_S=180  # 새 버전은 이 안에(초) 준비를 끝내고
WATCH_S=30   # 그 뒤로 이만큼 꺼지지 않고 버텨야 한다

prepare() {  # prepare <새 커밋> <지금 커밋>: 봇은 그대로 둔 채 문법을 보고 패키지를 받아 둔다. 1 = 문법 오류, 2 = 패키지를 못 받음
  rm -rf .git/next .git/modules.*
  mkdir .git/next
  git archive "$1" -- . ':!tests' | tar -x -C .git/next || return 1
  find .git/next -name '*.js' -print0 | xargs -0 -r -n1 node --check || return 1
  find .git/next -name '*.sh' -print0 | xargs -0 -r -n1 bash -n || return 1
  git diff --quiet "$1" "$2" -- package-lock.json && return
  (cd .git/next && timeout 300 npm ci --omit=dev --no-audit --no-fund --loglevel=error) || return 2
}

files() {  # 코드와 systemd 파일을 이 커밋의 것으로
  git reset -q --hard "$1" && cp deploy/arcade-bot*.service deploy/arcade-bot*.timer "$UNITS/" && systemctl daemon-reload
}

switch() {  # switch <새 커밋> <지금 커밋>: prepare 로 준비한 것으로 바꾼다
  if [ -d .git/next/node_modules ]; then
    mv node_modules ".git/modules.$2" && mv .git/next/node_modules node_modules || return 1
  fi
  files "$1"
}

put_back() {  # 확인된 커밋으로 되돌린다(패키지는 옮겨 둔 것을 쓰므로 인터넷이 없어도 된다)
  if [ -d ".git/modules.$1" ]; then
    rm -rf node_modules && mv ".git/modules.$1" node_modules || return 1
  fi
  files "$1"
}

# 봇을 다시 켜고, 준비를 끝낸 뒤 버티는지 본다. 봇은 시작 도중 오류가 나도 꺼지지 않으므로 켜져 있는 것만으로는 모른다.
comes_up() {
  local pid i
  rm -f .git/ready
  systemctl restart arcade-bot || return 1
  for ((i = 0; i < READY_S; i += 2)); do
    [ ! -e .git/ready ] || break
    sleep 2
  done
  [ -e .git/ready ] || return 1
  pid=$(systemctl show -p MainPID --value arcade-bot)
  sleep "$WATCH_S"
  # 죽은 봇은 systemd 가 다른 PID 로 다시 켠다
  [ "$pid" != 0 ] && [ "$(systemctl show -p MainPID --value arcade-bot)" = "$pid" ]
}

main() {
  cd "$APP"
  exec 9>.git/update.lock
  flock -n 9 || exit 0  # 다른 업데이트나 install.sh 가 도는 중
  local branch good new changed rc=0
  branch=$(git rev-parse --abbrev-ref HEAD)
  [ -s .git/running ] || git rev-parse HEAD > .git/running  # 설치한 뒤 첫 실행
  good=$(cat .git/running)
  if [ "$(git rev-parse HEAD)" != "$good" ] || [ -d ".git/modules.$good" ]; then
    echo "지난 업데이트가 도중에 끊김: ${good:0:7} 로 되돌림"
    put_back "$good"
    systemctl restart arcade-bot
  fi

  timeout 50 git fetch -q origin "$branch"
  new=$(git rev-parse "origin/$branch")
  [ "$good" != "$new" ] || { rm -f .git/update-failed; exit 0; }
  [ "$(cat .git/update-failed 2>/dev/null || true)" != "$new" ] || exit 0

  # (한글 이름을 따옴표로 감싸지 않게 quotePath 를 끈다)
  changed=$(git -c core.quotePath=false diff --name-only "$good" "$new")
  if ! grep -qvE '^(tests/|README\.md$|version\.json$|\.git)' <<<"$changed"; then
    git reset -q --hard "$new"
    echo "$new" > .git/running
    rm -f .git/update-failed
    echo "${new:0:7}: 봇이 쓰는 파일은 그대로라 다시 켜지 않음"
    exit 0
  fi

  prepare "$new" "$good" || rc=$?
  if [ "$rc" = 2 ]; then
    echo "${new:0:7} 의 패키지를 받지 못함: 다음에 다시 시도"
  elif [ "$rc" != 0 ]; then
    echo "$new" > .git/update-failed
    echo "${new:0:7} 은(는) 문법 오류가 있어 건너뜀"
  elif switch "$new" "$good" && comes_up; then
    echo "$new" > .git/running
    rm -rf .git/update-failed .git/next .git/modules.*
    echo "업데이트: ${good:0:7} → ${new:0:7}"
  else
    put_back "$good"
    if comes_up; then
      echo "$new" > .git/update-failed
      echo "${new:0:7} 은(는) 켜지지 않음: ${good:0:7} 로 되돌림"
    else
      echo "${new:0:7} 도 ${good:0:7} 도 켜지지 않음(디스코드 장애일 수 있음): 다음에 다시 시도"
    fi
  fi
}

main "$@"  # (맨 끝에 둔다: 업데이트가 이 파일을 바꾸기 전에 bash 가 끝까지 읽어 두게)
