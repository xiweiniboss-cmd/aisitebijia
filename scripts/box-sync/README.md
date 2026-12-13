# AI价网 hourly sync (box-side)

Runs `node scripts/sync-prices.mjs --aiprice` (repo /workspace/aisitebijia) every hour at :27 (box time, Asia/Shanghai).
PriceAI is synced separately by the Cloudflare Worker cron at :17.

- Runner: supervised bash loop (`loop.sh`) started with setsid/nohup; `run-once.sh` uses flock (`sync.lock`) so runs never overlap.
  The box has no cron/systemd (PID 1 is tini), so this is the scheduler.
- Secrets: read from /workspace/aisitebijia-secrets/env.txt, never printed.
- Logs: logs/sync.log (trimmed to ~3000 lines), logs/loop.out. Next run time: next-run.txt.
- Row expiry: every run sets expires_at = now + 3h (SYNC_TTL_HOURS in scripts/lib/price-sync.mjs); if the job stops, rows show as out of stock after ~3h.

## Commands
- Start / re-install after a box restart or replacement: `bash /workspace/aisitebijia-sync/start.sh` (idempotent)
- Stop: `bash /workspace/aisitebijia-sync/stop.sh`
- Run now: `bash /workspace/aisitebijia-sync/run-once.sh`
- Status: `cat next-run.txt; tail logs/sync.log; ps -p $(cat loop.pid)`

## Durability
The loop is a normal process: it does NOT survive a box restart or replacement; run start.sh again.
If the box is replaced, also recreate /workspace/aisitebijia (git clone xiweiniboss-cmd/aisitebijia, npm ci) and /workspace/aisitebijia-secrets/env.txt, then recreate these files (they live in the repo-less folder /workspace/aisitebijia-sync; a copy of the scripts is kept in the repo at scripts/box-sync/).
The sync only talks to aiprice.club once per run (one gzip feed fetch, UA aisitebijia-price-sync/1.0).
