#!/usr/bin/env bash
# 매일 새벽 4시(한국 시간)에 돈다(arcade-bot-backup.timer): DB/ 를 /opt/arcade-bot-backup/<날짜>.tar.gz 로 묶고 최근 30개만 남긴다.
# 봇은 파일을 임시 파일에 다 쓴 뒤 바꿔치기하므로(공통/저장.js) 켜 둔 채로 묶어도 반쪽짜리가 들어가지 않는다.
# 되돌리기: README 의 VPS 배포 참고
set -euo pipefail
APP=${APP:-/opt/arcade-bot}
OUT=${OUT:-/opt/arcade-bot-backup}
KEEP=30

umask 077
mkdir -p "$OUT"
file="$OUT/$(TZ=KST-9 date +%F).tar.gz"
trap 'rm -f "$file.tmp"' EXIT  # 실패하면 만들다 만 파일을 남기지 않는다
# 묶는 동안 봇이 파일을 바꾸면 tar 가 1로 끝난다(백업은 제대로 만들어짐). 2 이상만 실패다.
tar -czf "$file.tmp" -C "$APP" --exclude='*.tmp' DB || [ $? -eq 1 ]
gzip -t "$file.tmp"
mv "$file.tmp" "$file"
find "$OUT" -maxdepth 1 -name '????-??-??.tar.gz' | sort -r | tail -n "+$((KEEP + 1))" | xargs -r rm --
echo "백업: $file ($(du -h "$file" | cut -f1))"
