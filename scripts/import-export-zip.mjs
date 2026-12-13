#!/usr/bin/env node
// Import a ChatGPT price snapshot (AI价网 aiprice.club + PriceAI priceai.cc export zip) into Supabase.
//
// Usage:
//   node scripts/import-export-zip.mjs --dir <unzipped export dir> [--env-file <file>] [--captured-at ISO] [--ttl-days 7] [--dry-run]
//
// Re-runnable: rows are upserted by a stable id (hash of the item URL). Rows of the import sources
// that are missing from a newer snapshot are hidden (never deleted). The daily collector skips these
// sources (collection_method = public_json), so the data only changes when this script runs again.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { invalidReason } from "./lib/offer-rules.mjs";
import { PRICEAI_SLUG_MAP as SHARED_PRICEAI_SLUG_MAP } from "./lib/price-sync.mjs";

const args = parseArgs(process.argv.slice(2));
const dir = args.dir;
if (!dir) fail("--dir <export dir> is required");
const dryRun = Boolean(args["dry-run"]);
const capturedAt = new Date(args["captured-at"] || "2026-12-13T13:25:00+08:00").toISOString();
const ttlDays = Number(args["ttl-days"] || 7);
const expiresAt = new Date(new Date(capturedAt).getTime() + ttlDays * 86400000).toISOString();

if (args["env-file"]) loadEnvFile(args["env-file"]);
const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const AIPRICE_SOURCE = {
  id: "aiprice-club-snapshot",
  name: "AI价网 aiprice.club（汇总快照）",
  base_url: "https://aiprice.club/",
  entry_url: "https://aiprice.club/market/category/gpt",
  collection_method: "public_json",
  collector_kind: "unsupported",
  enabled: true,
  health_status: "healthy",
  notes: "来自 AI价网 汇总快照（采集于 2026-12-13 13:00–13:25 北京时间），由 scripts/import-export-zip.mjs 导入。每日采价不处理此来源，需重新导入才会更新。报价链接指向原卡网商品页。",
};
const PRICEAI_SOURCE = {
  id: "priceai-cc-snapshot",
  name: "PriceAI priceai.cc（汇总快照）",
  base_url: "https://priceai.cc/",
  entry_url: "https://priceai.cc/channels?platform=ChatGPT",
  collection_method: "public_json",
  collector_kind: "unsupported",
  enabled: true,
  health_status: "healthy",
  notes: "来自 PriceAI 官方公开数据源 data.priceai.cc（每档最低 Top5，2026-12-13 快照），由 scripts/import-export-zip.mjs 导入。与 AI价网 重复的商品链接已去重。每日采价不处理此来源。",
};

// Products this import needs beyond the original catalog (kept in sync with src/lib/catalog.ts).
const NEW_PRODUCTS = [
  { id: "chatgpt-pro-500", display_name: "ChatGPT Pro 500刀档", platform: "ChatGPT", product_type: "订阅/会员", spec: "Pro / 500 刀 · Pro Max / 25x / 50x", summary: "ChatGPT Pro 500 刀档（卖家常写 Pro Max、25x 或 50x）代充、卡密或成品号。", aliases: ["pro 500", "500刀", "pro max", "25x", "50x"] },
  { id: "chatgpt-pro-unspecified", display_name: "ChatGPT Pro（未注明档位）", platform: "ChatGPT", product_type: "订阅/会员", spec: "Pro", summary: "标题里看不出 100/200/500 刀档位的 ChatGPT Pro 商品，下单前请到商家页确认档位。", aliases: ["chatgpt pro", "gpt pro"] },
  { id: "chatgpt-go", display_name: "ChatGPT Go", platform: "ChatGPT", product_type: "订阅/会员", spec: "Go", summary: "ChatGPT Go 月卡、年卡、代充、卡密或成品权益。", aliases: ["chatgpt go", "gpt go"] },
  { id: "chatgpt-misc", display_name: "ChatGPT 其他 / 未细分", platform: "ChatGPT", product_type: "其他", spec: "未细分", summary: "归在 ChatGPT 大类、标题里看不出具体档位的商品，例如教程、提链、组合包或周边服务。", aliases: ["chatgpt 其他", "gpt 其他"] },
];

const AIPRICE_CATEGORY_MAP = {
  "gpt-free": "chatgpt-free-account",
  "gpt-plus": "chatgpt-plus",
  "gpt-go": "chatgpt-go",
  "gpt-team": "chatgpt-team-business",
  "gpt-team-5x": "chatgpt-team-business",
  "gpt-pro-100": "chatgpt-pro-5x",
  "gpt-pro-200": "chatgpt-pro-20x",
  "gpt-pro-500": "chatgpt-pro-500",
};
const PRICEAI_SLUG_MAP = {
  "chatgpt-free-account": "chatgpt-free-account",
  "chatgpt-plus": "chatgpt-plus",
  "chatgpt-plus-recharge": "chatgpt-plus",
  "chatgpt-go": "chatgpt-go",
  "chatgpt-team-business": "chatgpt-team-business",
  "chatgpt-pro-5x": "chatgpt-pro-5x",
  "chatgpt-pro-5x-account": "chatgpt-pro-5x",
  "chatgpt-pro-20x": "chatgpt-pro-20x",
  "chatgpt-pro-20x-account": "chatgpt-pro-20x",
  "chatgpt-pro-500": "chatgpt-pro-500",
  "chatgpt-pro-500-account": "chatgpt-pro-500",
  "chatgpt-codex-credits": "openai-api-cdk",
  "chatgpt-codex-service": "chatgpt-misc",
};

// AI价网 puts some items only in the broad "gpt" / "gpt-pro" categories: infer the tier from the title.
function classifyBroad(title, fallback) {
  const t = title.toLowerCase().replace(/\s+/g, " ");
  if (/team|business|团队|母号|车位|拼车/.test(t)) return "chatgpt-team-business";
  if (/pro ?500|500 ?刀|500 ?美|pro ?max|25x|50x|x25|x50/.test(t)) return "chatgpt-pro-500";
  if (/pro ?200|200 ?刀|200 ?美|20x|x20|20倍/.test(t)) return "chatgpt-pro-20x";
  if (/pro ?100|100 ?刀|100 ?美|5x|x5|5倍/.test(t)) return "chatgpt-pro-5x";
  if (/plus|puls/.test(t)) return "chatgpt-plus";
  if (/\bgo\b/.test(t)) return "chatgpt-go";
  if (/普号|free|白号|资格号/.test(t)) return "chatgpt-free-account";
  if (/\bpro\b/.test(t)) return "chatgpt-pro-unspecified";
  return fallback;
}

const skipped = { priceDiff: 0, invalidPrice: 0, priceFlag: 0, lureLowPrice: 0, duplicateUrl: 0, priceaiDuplicateOfAiprice: 0, priceaiUnmapped: 0 };

// ---------- AI价网 ----------
const aipriceCsv = path.join(dir, "AI价网", "明细", "GPT全量报价_33607.csv");
const aipriceRows = parseCsv(readFileSync(aipriceCsv, "utf8"));
const byUrl = new Map();
for (const row of aipriceRows) {
  const price = Number(row.price);
  if (!Number.isFinite(price) || price < 0 || !row.url) { skipped.invalidPrice++; continue; }
  if (row.price_flag !== "正常") { skipped.priceFlag++; continue; }
  // Shared invalid-offer rules (no URL, 补差价, placeholder/bait price, ...); gpt-free is the free-account tier.
  const invalid = invalidReason({ url: row.url, title: row.title, price, freeTier: row.category === "gpt-free" });
  if (invalid) { skipped[invalid === "price_diff" ? "priceDiff" : "lureLowPrice"]++; continue; }
  const productId = AIPRICE_CATEGORY_MAP[row.category] ||
    classifyBroad(row.title || "", row.category === "gpt-pro" ? "chatgpt-pro-unspecified" : "chatgpt-misc");
  const inStock = row.in_stock === "1";
  const record = { row, price, inStock, productId };
  const prev = byUrl.get(row.url);
  if (prev) {
    skipped.duplicateUrl++;
    if ((prev.inStock && !record.inStock) || (prev.inStock === record.inStock && prev.price <= record.price)) continue;
  }
  byUrl.set(row.url, record);
}

const offers = [];
for (const { row, price, inStock, productId } of byUrl.values()) {
  const status = inStock ? "in_stock" : "out_of_stock";
  const stock = Number(row.stock);
  const updated = row.updated ? new Date(row.updated.replace(" ", "T")).toISOString() : null;
  offers.push(offerRow({
    id: "import-aiprice-" + hash(row.url),
    source: AIPRICE_SOURCE,
    storeName: row.shop || row.platform || "AI价网店铺",
    title: (row.title || "").slice(0, 500),
    price,
    status,
    url: row.url,
    tags: [row.buy_type, row.platform, row.warranty_tag === "1" ? "质保≥28天" : null, "AI价网快照"].filter(Boolean),
    stockCount: Number.isFinite(stock) ? Math.round(stock) : null,
    productId,
    sourceUpdatedAt: updated,
    verifiedAt: capturedAt,
    confidence: 0.55,
  }));
}
const aipriceCount = offers.length;

// ---------- PriceAI ----------
const priceaiCsv = path.join(dir, "PriceAI", "明细", "priceai_chatgpt_topoffers.csv");
for (const row of parseCsv(readFileSync(priceaiCsv, "utf8"))) {
  const price = Number(row.price);
  if (!Number.isFinite(price) || !row.url) { skipped.invalidPrice++; continue; }
  if (invalidReason({ url: row.url, title: row.title, price, productId: SHARED_PRICEAI_SLUG_MAP[row.slug] || PRICEAI_SLUG_MAP[row.slug] })) { skipped.priceDiff++; continue; }
  if (byUrl.has(row.url)) { skipped.priceaiDuplicateOfAiprice++; continue; }
  const productId = SHARED_PRICEAI_SLUG_MAP[row.slug] || PRICEAI_SLUG_MAP[row.slug];
  if (!productId) { skipped.priceaiUnmapped++; continue; }
  const stock = Number(row.stock);
  const verified = row.verified_at ? new Date(row.verified_at).toISOString() : capturedAt;
  offers.push(offerRow({
    id: "import-priceai-" + hash(row.url),
    source: PRICEAI_SOURCE,
    storeName: row.shop || row.source || "PriceAI 渠道",
    title: (row.title || "").slice(0, 500),
    price,
    status: row.status === "available" ? "in_stock" : "out_of_stock",
    url: row.url,
    tags: ["PriceAI Top5", row.product].filter(Boolean),
    stockCount: Number.isFinite(stock) && row.stock !== "" ? Math.round(stock) : null,
    productId,
    sourceUpdatedAt: verified,
    verifiedAt: verified,
    confidence: 0.6,
  }));
}
const priceaiCount = offers.length - aipriceCount;

const perProduct = {};
for (const offer of offers) perProduct[offer.canonical_product_id] = (perProduct[offer.canonical_product_id] || 0) + 1;
console.log(JSON.stringify({ capturedAt, expiresAt, aipriceRows: aipriceRows.length, aipriceCount, priceaiCount, skipped, perProduct }, null, 2));

if (dryRun) process.exit(0);
if (!supabaseUrl || !serviceKey) fail("SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");

const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
const now = new Date().toISOString();

await must(supabase.from("canonical_products").upsert(NEW_PRODUCTS.map((p) => ({ ...p, slug: p.id, is_active: true, updated_at: now }))));
await must(supabase.from("sources").upsert([AIPRICE_SOURCE, PRICEAI_SOURCE].map((s) => ({
  ...s, last_checked_at: capturedAt, last_success_at: capturedAt, consecutive_failures: 0, last_error: null, updated_at: now,
}))));

const BATCH = 1000;
for (let i = 0; i < offers.length; i += BATCH) {
  await must(supabase.from("raw_offers").upsert(offers.slice(i, i + BATCH)));
  process.stdout.write("upserted " + Math.min(i + BATCH, offers.length) + "/" + offers.length + "\n");
}

// Hide rows of these sources that an older snapshot had but this one does not (never delete).
for (const source of [AIPRICE_SOURCE, PRICEAI_SOURCE]) {
  await must(supabase.from("raw_offers")
    .update({ hidden: true, status: "out_of_stock", source_status: "out_of_stock", effective_status: "unavailable", updated_at: now })
    .eq("source_id", source.id)
    .eq("hidden", false)
    .lt("captured_at", capturedAt));
}
console.log("done");

// ---------- helpers ----------
function offerRow(o) {
  return {
    id: o.id,
    source_id: o.source.id,
    source_name: o.source.name,
    source_store_name: o.storeName,
    source_title: o.title || "(无标题)",
    price: o.price,
    currency: "CNY",
    status: o.status,
    source_status: o.status,
    effective_status: o.status === "out_of_stock" ? "unavailable" : "available",
    freshness_status: "fresh",
    url: o.url,
    tags: o.tags,
    stock_count: o.stockCount,
    hidden: false,
    canonical_product_id: o.productId,
    category_slug: "ChatGPT",
    captured_at: capturedAt,
    source_updated_at: o.sourceUpdatedAt,
    last_seen_at: capturedAt,
    verified_at: o.verifiedAt,
    expires_at: expiresAt,
    source_priority: 40,
    confidence: o.confidence,
    last_failed_at: null,
    failure_reason: null,
  };
}

async function must(promise) {
  const { error } = await promise;
  if (error) fail(error.message || JSON.stringify(error));
}

function hash(value) {
  return createHash("sha1").update(value).digest("hex").slice(0, 24);
}

function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let field = "";
  let row = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift();
  return rows.map((cells) => Object.fromEntries(header.map((key, idx) => [key, cells[idx] ?? ""])));
}

function loadEnvFile(file) {
  if (!existsSync(file)) fail("env file not found: " + file);
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
}

function parseArgs(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    if (!list[i].startsWith("--")) continue;
    const key = list[i].slice(2);
    const next = list[i + 1];
    if (next && !next.startsWith("--")) { out[key] = next; i++; } else out[key] = true;
  }
  return out;
}

function fail(message) {
  console.error("import-export-zip: " + message);
  process.exit(1);
}
