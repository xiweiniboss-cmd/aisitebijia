#!/usr/bin/env bash
# (Re)start the hourly AI价网 sync supervisor. Idempotent.
D=/workspace/aisitebijia-sync
if [ -f "$D/loop.pid" ] && kill -0 "$(cat "$D/loop.pid")" 2>/dev/null && grep -q loop.sh "/proc/$(cat "$D/loop.pid")/cmdline" 2>/dev/null; then
  echo "already running pid $(cat "$D/loop.pid"); next run: $(cat "$D/next-run.txt")"; exit 0; fi
mkdir -p "$D/logs"
setsid nohup "$D/loop.sh" >> "$D/logs/loop.out" 2>&1 < /dev/null &
sleep 1
echo "started pid $(cat "$D/loop.pid"); next run: $(cat "$D/next-run.txt")"
