#!/usr/bin/env node
// Hides (never deletes) visible raw_offers that fail the shared rules in lib/offer-rules.mjs.
// Rows get hidden = true, hidden_reason = "invalid:<rule>" so the change is reversible:
//   update raw_offers set hidden = false, hidden_reason = null where hidden_reason like 'invalid:%';
// Usage: node scripts/cleanup-invalid-offers.mjs [--apply]   (default: dry run, prints counts by reason)
import { readFileSync, existsSync } from "node:fs";
import { invalidReason } from "./lib/offer-rules.mjs";

const envFile = process.env.AISITE_ENV_FILE || "/workspace/aisitebijia-secrets/env.txt";
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}
const apply = process.argv.includes("--apply");
const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "") + "/rest/v1/";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!base.startsWith("http") || !key) throw new Error("Supabase env missing");
const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };

async function rest(method, path, body) {
  const res = await fetch(base + path, { method, headers: { ...headers, Prefer: "return=minimal" }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok && method !== "GET") throw new Error(method + " " + path.slice(0, 60) + " -> " + res.status + " " + (await res.text()).slice(0, 200));
  return method === "GET" ? res.json() : null;
}

const select = "id,source_id,url,source_title,price,canonical_product_id,source_updated_at,category_slug";
const bad = new Map(); // id -> reason
const counts = {};
for (let offset = 0; ; offset += 1000) {
  const rows = await rest("GET", "raw_offers?select=" + select + "&hidden=eq.false&order=id&limit=1000&offset=" + offset);
  for (const r of rows) {
    const reason = invalidReason({ url: r.url, title: r.source_title, price: r.price, productId: r.canonical_product_id, sourceUpdatedAt: r.source_updated_at });
    if (!reason) continue;
    bad.set(r.id, reason);
    const k = r.source_id + " / " + reason;
    counts[k] = (counts[k] || 0) + 1;
  }
  if (rows.length < 1000) break;
}
console.log("invalid visible rows:", bad.size);
console.log(JSON.stringify(counts, null, 1));
if (apply) {
  const byReason = new Map();
  for (const [id, reason] of bad) (byReason.get(reason) || byReason.set(reason, []).get(reason)).push(id);
  let done = 0;
  for (const [reason, ids] of byReason) {
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      await rest("PATCH", "raw_offers?id=in.(" + chunk.map((id) => '"' + id + '"').join(",") + ")", { hidden: true, hidden_reason: "invalid:" + reason });
      done += chunk.length;
    }
  }
  console.log("hidden:", done);
}
