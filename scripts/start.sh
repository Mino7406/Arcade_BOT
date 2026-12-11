#!/bin/sh
# 봇 실행 래퍼(npm start) — node 가 어떻게 끝났는지(종료 코드)를 DB/exit-code.log 에 한 줄 남긴다.
#   137 = SIGKILL(호스트가 프로세스만 강제 종료: 메모리 초과 OOM Kill 등)
#   139 = SIGSEGV(네이티브 모듈 크래시), 134 = SIGABRT
# 서버(컨테이너)째 꺼지면 이 셸도 같이 죽어 아무것도 못 남긴다 → 다음 시작 때 "기록 없음"으로 그 경우를 구분한다.
# 다음 시작 때 handlers/공통/종료기록.js 가 읽고 지운다.
export MALLOC_ARENA_MAX=2
export EXIT_LOG_WRAPPER=1
node --max-old-space-size=160 --max-semi-space-size=8 index.js &
pid=$!
# 호스트의 정상 종료 신호는 node 에 그대로 넘긴다(node 가 정상 종료 기록을 남기도록)
trap 'kill -TERM "$pid" 2>/dev/null' TERM
trap 'kill -INT "$pid" 2>/dev/null' INT
wait "$pid"
code=$?
# 신호 때문에 wait 가 먼저 끝났으면 node 가 실제로 끝날 때까지 다시 기다린다
while kill -0 "$pid" 2>/dev/null; do
  wait "$pid"
  code=$?
done
mkdir -p DB
echo "$(date +%s) $code" >> DB/exit-code.log
exit "$code"
