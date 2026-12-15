#!/usr/bin/env node
// CLI for the snapshot-source sync (the Worker runs the PriceAI part every 10 minutes by itself).
//   node scripts/sync-prices.mjs --priceai [--force] [--env-file f]
//   node scripts/sync-prices.mjs --aiprice [--file shop-products.json] [--dry-run] [--env-file f]
import { parseArgs, loadEnvFile } from "./lib/cli.mjs";
import { readFileSync } from "node:fs";
import { syncAiprice, syncPriceAi } from "./lib/price-sync.mjs";

const args = parseArgs(process.argv.slice(2));
if (args["env-file"]) loadEnvFile(args["env-file"]);
const cfg = {
  supabaseUrl: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL,
  serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
};
if (!args["dry-run"] && (!cfg.supabaseUrl || !cfg.serviceKey)) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");

if (args.priceai) console.log("priceai", JSON.stringify(await syncPriceAi({ ...cfg, force: Boolean(args.force) })));
if (args.aiprice) {
  const data = typeof args.file === "string" ? JSON.parse(readFileSync(args.file, "utf8")) : null;
  console.log("aiprice", JSON.stringify(await syncAiprice({ ...cfg, data, dryRun: Boolean(args["dry-run"]) })));
}
console.log("maxrss_mb=" + Math.round(process.resourceUsage().maxRSS / 1024));
