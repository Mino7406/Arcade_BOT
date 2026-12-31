#!/usr/bin/env bash
# VPS 에서 root 로 처음 한 번 실행한다. 다시 실행하면 코드만 새로 받고 env 와 DB/ 는 그대로 둔다.
# (켜져 있는 봇은 메모리의 값을 DB/ 에 다시 쓴다: DB 파일을 바꿔 넣을 때는 봇을 먼저 끈다. README 참고)
# CHECK=1 을 붙이면 설치와 점검(scripts/점검.js)만 하고 봇은 켜지 않는다: 옛 서버의 봇을 켜 둔 채 미리 확인할 때 쓴다.
# 그 뒤로는 main 에 올라온 것을 arcade-bot-update.timer 가 알아서 받는다(update.sh).
set -euo pipefail
APP=/opt/arcade-bot
REPO=https://github.com/Mino7406/Arcade_BOT.git
BRANCH=${BRANCH:-main}
NODE_MAJOR=24

main() {
  if [ "${CHECK:-}" = 1 ] && systemctl is-active -q arcade-bot 2>/dev/null; then
    cd "$APP" && node scripts/점검.js  # 이미 돌고 있는 서버는 건드리지 않는다
    exit
  fi
  [ -f "$APP/env" ] || { echo "$APP/env 가 없습니다. 토큰이 든 env 파일을 먼저 올려 주세요."; exit 1; }
  chmod 600 "$APP/env"

  apt-get update -qq
  apt-get install -y -qq git curl ca-certificates
  if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt "$NODE_MAJOR" ]; then
    curl -fsSL "https://deb.nodesource.com/setup_$NODE_MAJOR.x" | bash -
    apt-get install -y -qq nodejs
  fi

  cd "$APP"
  if [ ! -d .git ]; then
    # env 와 DB/ 가 먼저 들어 있는 폴더라 clone 대신 그 자리에서 시작한다
    git init -q
    git remote add origin "$REPO"
  fi
  exec 9>.git/update.lock
  flock 9  # update.sh 가 도는 중이면 끝날 때까지 기다린다
  git fetch -q origin "$BRANCH"
  git checkout -q -f -B "$BRANCH" "origin/$BRANCH"
  git reset -q --hard "origin/$BRANCH"
  npm ci --omit=dev --no-audit --no-fund --loglevel=error

  # 옮겨 온 데이터 없이 켜면 레벨이 0부터 시작하고 패널·소식이 새로 올라가는 등, 켠 뒤에는 늦는 문제를 여기서 걸러 낸다
  node scripts/점검.js || { echo "❌ 표시된 것을 고친 뒤 다시 실행해 주세요. 봇은 켜지 않았습니다."; exit 1; }
  if [ "${CHECK:-}" = 1 ]; then
    echo "✅ 점검을 마쳤습니다. 봇은 켜지 않았습니다. 옮기는 날 옛 봇을 끄고 DB 를 새로 올린 뒤 CHECK=1 없이 다시 실행하세요."
    exit 0
  fi

  rm -rf .git/update-failed .git/running .git/next .git/modules.*
  cp deploy/arcade-bot*.service deploy/arcade-bot*.timer /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable -q arcade-bot
  rm -f .git/ready
  systemctl restart arcade-bot
  systemctl enable -q --now arcade-bot-update.timer arcade-bot-backup.timer
  local i
  for ((i = 0; i < 180; i += 2)); do
    [ ! -e .git/ready ] || break
    sleep 2
  done
  systemctl --no-pager --lines=15 status arcade-bot || true
  if [ -e .git/ready ]; then
    echo "✅ 봇이 켜졌습니다. 이제 $BRANCH 이(가) 바뀌면 1분 안에 자동으로 받습니다."
  else
    echo "⚠️ 봇이 아직 준비되지 않았습니다. 확인: journalctl -u arcade-bot -n 50"
    exit 1
  fi
}

main "$@" </dev/null  # (다 읽은 뒤에 실행되게: 파이프로 들어오기도 하고, 자기 파일을 바꾸기도 한다)
