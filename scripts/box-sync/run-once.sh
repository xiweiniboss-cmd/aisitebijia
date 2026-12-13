#!/usr/bin/env bash
# One AI价网 sync run. Never prints secrets. Safe to call by hand.
set -u
D=/workspace/aisitebijia-sync
mkdir -p "$D/logs"
LOG="$D/logs/sync.log"
exec 9>"$D/sync.lock"
if ! flock -n 9; then echo "$(date '+%F %T %Z') skipped: previous run still active" >> "$LOG"; exit 0; fi
cd /workspace/aisitebijia || exit 1
echo "$(date '+%F %T %Z') start" >> "$LOG"
/workspace/aisitebijia/node_modules/node/bin/node scripts/sync-prices.mjs --aiprice --env-file /workspace/aisitebijia-secrets/env.txt >> "$LOG" 2>&1
echo "$(date '+%F %T %Z') exit=$?" >> "$LOG"
# keep the log to the last 3000 lines
if [ "$(wc -l < "$LOG")" -gt 4000 ]; then tail -n 3000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi
