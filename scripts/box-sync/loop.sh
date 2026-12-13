#!/usr/bin/env bash
# Supervisor: runs run-once.sh at minute :27 of every hour (Asia/Shanghai box clock). The Worker runs PriceAI at :17.
# After the sync run, once per day (first run at/after 09:00) it runs the read-only spot check.
D=/workspace/aisitebijia-sync
echo $$ > "$D/loop.pid"
while true; do
  now=$(date +%s)
  min=$(( (now / 60) % 60 )); sec=$(( now % 60 ))
  wait=$(( ((27 - min + 60) % 60) * 60 - sec ))
  [ "$wait" -le 0 ] && wait=$(( wait + 3600 ))
  echo "$(date -d "@$((now+wait))" '+%F %T %Z')" > "$D/next-run.txt"
  sleep "$wait"
  "$D/run-once.sh"
  if [ "$(date +%-H)" -ge 9 ]; then "$D/spot-check-once.sh"; fi
  sleep 5
done
