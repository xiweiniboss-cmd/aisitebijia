# AI价网 hourly sync + daily spot check (box-side)

Runs `node scripts/sync-prices.mjs --aiprice` (repo /workspace/aisitebijia; ALL AI价网 categories, mapped in scripts/lib/price-sync.mjs) every hour at :27 (box time, Asia/Shanghai).
PriceAI is synced separately by the Cloudflare Worker cron at :17.

- Runner: supervised bash loop (`loop.sh`) started with setsid/nohup; `run-once.sh` uses flock (`sync.lock`) so runs never overlap.
  The box has no cron/systemd (PID 1 is tini), so this is the scheduler.
- Secrets: read from /workspace/aisitebijia-secrets/env.txt, never printed.
- Logs: logs/sync.log (trimmed to ~3000 lines), logs/loop.out. Next run time: next-run.txt.
- Row expiry: every run sets expires_at = now + 6h (SYNC_TTL_HOURS in scripts/lib/price-sync.mjs; renewal goes through the renew_source_offers RPC to avoid the 8s statement timeout). If the job stops, rows drop out of every list/stat after ~6h (query-time expires_at filter) instead of being shown.
- Rules (scripts/lib/offer-rules.mjs): invalid rows (no_url, price_diff, placeholder_price, abnormal_high, source_stale, generic_link) are hidden with hidden_reason='invalid:<rule>'; out-of-stock rows stay in the DB and only appear in the 「缺货」 section. Reversible: update raw_offers set hidden=false, hidden_reason=null where hidden_reason like 'invalid:%'.

## Commands
- Start / re-install after a box restart or replacement: `bash /workspace/aisitebijia-sync/start.sh` (idempotent)
- Stop: `bash /workspace/aisitebijia-sync/stop.sh`
- Run now: `bash /workspace/aisitebijia-sync/run-once.sh`
- Status: `cat next-run.txt; tail logs/sync.log; ps -p $(cat loop.pid)`

## Durability
The loop is a normal process: it does NOT survive a box restart or replacement; run start.sh again.
If the box is replaced, also recreate /workspace/aisitebijia (git clone xiweiniboss-cmd/aisitebijia, npm ci) and /workspace/aisitebijia-secrets/env.txt, then recreate these files (they live in the repo-less folder /workspace/aisitebijia-sync; a copy of the scripts is kept in the repo at scripts/box-sync/).
The sync only talks to aiprice.club once per run (one gzip feed fetch, UA aisitebijia-price-sync/1.0).

## Daily spot check (read-only)
- After the :27 sync, the loop runs `spot-check-once.sh` once per day (first run at/after 09:00 Beijing time; skipped if today's report exists; max 3 attempts/day).
- `scripts/spot-check.mjs` picks 20 random in-stock AI价网 offers (max 8 per shop domain), fetches each buy_url sequentially (2s gap, 15s timeout, honest UA, no logins, no captcha/WAF solving),
  and classifies match / mismatch / unreadable (WAF/captcha, JS-only page, HTTP error, timeout).
- Reports: spot-checks/YYYY-MM-DD.md and .json. It never hides or deletes offers. Run by hand: `node scripts/spot-check.mjs --env-file /workspace/aisitebijia-secrets/env.txt` (rewrites today's report).
- Expect many "unreadable": wzyp.cn (about 2/3 of all offers) answers with a WAF page and 16688.com.cn / catfk.com are JS-rendered; a headless browser would be needed to read those.
