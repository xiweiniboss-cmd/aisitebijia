#!/usr/bin/env node
// CLI for the snapshot-source sync (the Worker runs the PriceAI part hourly by itself).
//   node scripts/sync-prices.mjs --priceai [--force] [--env-file f]
//   node scripts/sync-prices.mjs --aiprice [--file shop-products.json] [--dry-run] [--env-file f]
import { existsSync, readFileSync } from "node:fs";
import { syncAiprice, syncPriceAi } from "./lib/price-sync.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith("--")
  ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true] : null).filter(Boolean));
if (args["env-file"]) {
  if (!existsSync(args["env-file"])) throw new Error("env file not found");
  for (const line of readFileSync(args["env-file"], "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}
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
