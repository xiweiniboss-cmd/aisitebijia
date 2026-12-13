#!/usr/bin/env bash
# Daily AI价网 spot check (20 random in-stock offers, read-only). Writes spot-checks/YYYY-MM-DD.{md,json}.
# Skips when today's report already exists. Gives up for the day after 3 failed attempts.
set -u
D=/workspace/aisitebijia-sync
LOG="$D/logs/sync.log"
TODAY=$(date +%F)
mkdir -p "$D/spot-checks" "$D/logs"
[ -f "$D/spot-checks/$TODAY.json" ] && exit 0
TRIES="$D/spot-checks/.attempts-$TODAY"
n=$(cat "$TRIES" 2>/dev/null || echo 0)
[ "$n" -ge 3 ] && exit 0
echo $((n+1)) > "$TRIES"
exec 8>"$D/spot-check.lock"
flock -n 8 || exit 0
cd /workspace/aisitebijia || exit 1
echo "$(date '+%F %T %Z') spot-check start" >> "$LOG"
/workspace/aisitebijia/node_modules/node/bin/node scripts/spot-check.mjs --env-file /workspace/aisitebijia-secrets/env.txt >> "$LOG" 2>&1
echo "$(date '+%F %T %Z') spot-check exit=$?" >> "$LOG"
find "$D/spot-checks" -name '.attempts-*' -mtime +7 -delete 2>/dev/null
