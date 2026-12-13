// Hourly price sync for snapshot sources (PriceAI official feed; AI价网 optional, off by default).
// Uses plain fetch + Supabase REST so it runs both in Node (CLI / CI) and inside the Cloudflare Worker.
import { createHash } from "node:crypto";
import { invalidReason, isOutOfStock, sharedUrlSet } from "./offer-rules.mjs";

export const USER_AGENT = "aisitebijia-price-sync/1.0 (+https://aisitebijia.xiweiniboss.workers.dev)";
// Rows expire this long after the last successful sync. 6h tolerates a missed hourly run (the box loop sleeps sometimes);
// anything older is "stale" and is neither listed nor counted.
export const SYNC_TTL_HOURS = 6;

export const AIPRICE_SOURCE = {
  id: "aiprice-club-snapshot",
  name: "AI价网 aiprice.club（汇总快照）",
  base_url: "https://aiprice.club/",
  entry_url: "https://aiprice.club/market",
  collection_method: "public_json",
  collector_kind: "unsupported",
  enabled: true,
};
export const PRICEAI_SOURCE = {
  id: "priceai-cc-snapshot",
  name: "PriceAI priceai.cc（汇总快照）",
  base_url: "https://priceai.cc/",
  entry_url: "https://priceai.cc/channels?platform=ChatGPT",
  collection_method: "public_json",
  collector_kind: "unsupported",
  enabled: true,
};

// PriceAI product slug -> our canonical product id.
export const PRICEAI_SLUG_MAP = {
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
  "claude-pro-month": "claude-pro-month",
  "claude-pro-month-account": "claude-pro-month",
  "claude-max-5x": "claude-max-5x",
  "claude-max-5x-account": "claude-max-5x",
  "claude-max-20x": "claude-max-20x",
  "claude-max-20x-account": "claude-max-20x",
  "claude-account": "claude-account",
  "gemini-pro-year": "gemini-pro-year",
  "gemini-pro-recharge": "gemini-pro-year",
  "gemini-ultra": "gemini-ultra",
  "gemini-ultra-5x": "gemini-ultra",
  "super-grok": "super-grok",
  "grok-super": "super-grok",
  "super-grok-lite": "super-grok",
  "super-grok-heavy": "super-grok",
  "grok-account": "grok-account",
  "gmail-account": "email-account",
  "outlook-account": "email-account",
  "education-email": "email-account",
  "email-account": "email-account",
  "icloud-email": "email-account",
  "virtual-card": "virtual-card",
  "openai-phone-verification": "phone-verification",
  "google-phone-verification": "phone-verification",
  "claude-phone-verification": "phone-verification",
  "cursor-phone-verification": "phone-verification",
  "muse-phone-verification": "phone-verification",
  "instagram-phone-verification": "phone-verification",
  "paypal-phone-verification": "phone-verification",
  "phone-verification": "phone-verification",
  "identity-verification": "phone-verification",
  "claude-kyc-verification": "phone-verification",
  "cursor-account": "other-tool-account",
  "kiro-account": "other-tool-account",
  "kiro-pro-account": "other-tool-account",
  "windsurf-account": "other-tool-account",
  "perplexity-account": "other-tool-account",
  "suno-account": "other-tool-account",
  "muse-ai-account": "other-tool-account",
  "dreamina-account": "other-tool-account",
};

export function priceaiProductId(product) {
  return PRICEAI_SLUG_MAP[product.slug] || (product.platform === "ChatGPT" ? "chatgpt-misc" : "other-product");
}

// AI价网 category -> canonical product id (broad gpt / gpt-pro categories are classified by title).
export const AIPRICE_CATEGORY_MAP = {
  "gpt-free": "chatgpt-free-account",
  "gpt-plus": "chatgpt-plus",
  "gpt-go": "chatgpt-go",
  "gpt-team": "chatgpt-team-business",
  "gpt-team-5x": "chatgpt-team-business",
  "gpt-pro-100": "chatgpt-pro-5x",
  "gpt-pro-200": "chatgpt-pro-20x",
  "gpt-pro-500": "chatgpt-pro-500",
};

export function classifyBroad(title, fallback) {
  const t = String(title || "").toLowerCase().replace(/\s+/g, " ");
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

// Extra products created for AI价网 categories that have no PriceAI-era product yet (upserted by syncAiprice).
export const AIPRICE_EXTRA_PRODUCTS = [
  { id: "gemini-plus", display_name: "Gemini Plus", platform: "Gemini", product_type: "订阅/会员", spec: "Plus", summary: "Google AI Plus / Gemini Plus 月卡、6 个月激活链接、充值或 CDK（比 Gemini Pro 低一档）。", aliases: ["gemini plus", "google ai plus", "gemini 6个月"] },
  { id: "grok-plus", display_name: "Grok Plus", platform: "Grok", product_type: "订阅/会员", spec: "Plus", summary: "Grok Plus 月卡、成品号、直充或卡密（比 Super Grok 低一档）。", aliases: ["grok plus", "gro plus", "gr0k plus"] },
  { id: "grok-ultra", display_name: "Grok Ultra / Heavy", platform: "Grok", product_type: "订阅/会员", spec: "Ultra / Heavy", summary: "Grok Ultra（200 刀档）、SuperGrok Heavy 成品号、月卡或直充（高于 Super Grok 的顶档）。", aliases: ["grok ultra", "grok heavy", "supergrok heavy", "50x"] },
];

// AI价网 non-GPT categories -> existing canonical product ids (same buckets PriceAI slugs use).
const AIPRICE_FIXED_MAP = {
  "claude-pro": "claude-pro-month",
  "claude-max-5x": "claude-max-5x",
  "claude-max-20x": "claude-max-20x",
  "claude-free": "claude-account",
  "gemini-pro": "gemini-pro-year",
  "gemini-ultra-5x": "gemini-ultra",
  "gemini-ultra-20x": "gemini-ultra",
  "gemini-plus": "gemini-plus",
  "grok-super": "super-grok",
  "grok-plus": "grok-plus",
  "grok-ultra": "grok-ultra",
  "supergrok-heavy": "grok-ultra",
  "grok-free": "grok-account",
  "phone-verification": "phone-verification",
  "kyc": "phone-verification",
  "gmail": "email-account",
  "outlook": "email-account",
  "icloud": "email-account",
  "vcc": "virtual-card",
  "api-gateway": "openai-api-cdk",
};
// AI tools / SaaS accounts -> other-tool-account (PriceAI maps cursor/kiro/windsurf/suno/... there too).
const AIPRICE_TOOL_CATEGORIES = new Set(["cursor", "kiro", "windsurf", "suno", "perplexity", "kimi", "deepseek", "copilot", "notion", "canva", "midjourney", "runway", "kling", "seedance", "minimax", "sora", "muse"]);

// Human labels for categories that end up in a shared bucket (kept as a tag so they stay searchable).
const AIPRICE_CATEGORY_LABELS = {
  "claude-max": "Claude Max", "claude-team": "Claude Team", "claude": "Claude 服务", "gemini": "Gemini",
  "gemini-plus": "Gemini Plus", "grok": "Grok", "grok-premium": "Grok Premium", "grok-plus": "Grok Plus", "grok-ultra": "Grok Ultra",
  "supergrok-heavy": "SuperGrok Heavy", "x": "X/推特", "x-premium": "X Premium", "x-premium-plus": "X Premium+",
  tiktok: "TikTok", "apple-id": "Apple ID", youtube: "YouTube", telegram: "Telegram", netflix: "Netflix", spotify: "Spotify", paypal: "PayPal",
  cursor: "Cursor", kiro: "Kiro", windsurf: "Windsurf", suno: "Suno", perplexity: "Perplexity", kimi: "Kimi", deepseek: "DeepSeek",
  copilot: "Copilot", notion: "Notion", canva: "Canva", midjourney: "Midjourney", runway: "Runway", kling: "Kling",
  seedance: "即梦/Seedance", minimax: "MiniMax", sora: "Sora", muse: "Muse", kyc: "KYC 认证", "api-gateway": "API 中转",
  vcc: "虚拟卡", gmail: "Gmail", outlook: "Outlook", icloud: "iCloud",
};

// Ambiguous categories are classified by title; anything unclear goes to the "其他商品" bucket
// instead of polluting a tiered product's lowest price.
function classifyAmbiguous(category, title) {
  const t = String(title || "").toLowerCase().replace(/\s+/g, " ");
  if (category === "claude-max") {
    if (/20x|x20|20倍|200 ?(刀|美|\$)/.test(t)) return "claude-max-20x";
    if (/5x|x5|5倍|100 ?(刀|美|\$)/.test(t)) return "claude-max-5x";
    return "other-product";
  }
  if (category === "claude") return /普号|普通账号|claude ?free/.test(t) ? "claude-account" : "other-product";
  if (category === "gemini") {
    if (/ultra/.test(t)) return "gemini-ultra";
    if (/plus/.test(t)) return "gemini-plus";
    if (/\bpro\b|pro ?会员|pro ?月|pro ?年/.test(t)) return "gemini-pro-year";
    return "other-product";
  }
  if (category === "grok-premium") {
    if (/ultra|heavy|50x/.test(t)) return "grok-ultra";
    if (/plus/.test(t) && !/super/.test(t)) return "grok-plus";
    return "super-grok"; // Premium listings are overwhelmingly Super/Premium monthly plans (a judgement call)
  }
  if (category === "grok") return /普号|体验|成品|账号/.test(t) ? "grok-account" : "other-product";
  return "other-product";
}

/** AI价网 category -> canonical product id (broad gpt / gpt-pro categories are classified by title). */
export function aipriceProductId(category, title) {
  if (/^gpt(-|$)/.test(category)) {
    return AIPRICE_CATEGORY_MAP[category] ||
      classifyBroad(title, category === "gpt-pro" ? "chatgpt-pro-unspecified" : "chatgpt-misc");
  }
  if (AIPRICE_FIXED_MAP[category]) return AIPRICE_FIXED_MAP[category];
  if (AIPRICE_TOOL_CATEGORIES.has(category)) return "other-tool-account";
  return classifyAmbiguous(category, title);
}

const PRODUCT_PLATFORM = {
  "claude-pro-month": "Claude", "claude-max-5x": "Claude", "claude-max-20x": "Claude", "claude-account": "Claude",
  "gemini-pro-year": "Gemini", "gemini-ultra": "Gemini", "gemini-plus": "Gemini",
  "super-grok": "Grok", "grok-account": "Grok", "grok-plus": "Grok", "grok-ultra": "Grok",
  "openai-api-cdk": "API/CDK", "email-account": "邮箱",
};
export function aipriceCategorySlug(productId) {
  if (productId.startsWith("chatgpt-")) return "ChatGPT";
  return PRODUCT_PLATFORM[productId] || "其他";
}

// Title-based 买法 inference (the zip used AI价网's own labels where available plus a similar inference).
export function inferBuyType(title, category) {
  const t = String(title || "").toLowerCase();
  if (/车位|拼车|拼单|席位|上车|子号|邀请|自动拉|直拉/.test(t)) return "车位/拼车";
  if (/卡密|cdk|激活码|兑换码/.test(t)) return "卡密";
  if (/资格号|资格/.test(t)) return "资格号";
  if (/代充|直充|充值|充自己|卡充|卡付|官充|正规充|续费|升级/.test(t)) return "代充";
  if (category === "gpt-free" && /普号|free|白号/.test(t)) return "普号";
  if (/成品|账号|独享|日抛|速刷|号/.test(t)) return "成品号";
  return "其它";
}

// Same id scheme as scripts/import-export-zip.mjs (sha1 of the item URL); node:crypto works in the
// Worker too thanks to the nodejs_compat flag.
export function hash24(value) {
  return createHash("sha1").update(value).digest("hex").slice(0, 24);
}

export function offerRow(o) {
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
    hidden_reason: null,
    canonical_product_id: o.productId,
    category_slug: o.categorySlug || "ChatGPT",
    captured_at: o.capturedAt,
    source_updated_at: o.sourceUpdatedAt,
    last_seen_at: o.capturedAt,
    verified_at: o.verifiedAt,
    expires_at: o.expiresAt,
    source_priority: 40,
    confidence: o.confidence,
    last_failed_at: null,
    failure_reason: null,
  };
}

function restClient({ supabaseUrl, serviceKey, fetchImpl = fetch }) {
  const base = supabaseUrl.replace(/\/$/, "") + "/rest/v1/";
  const headers = { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" };
  let calls = 0;
  const request = async (method, path, body, extra = {}) => {
    calls++;
    const res = await fetchImpl(base + path, {
      method,
      headers: { ...headers, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(method + " " + path.split("?")[0] + " -> " + res.status + " " + text.slice(0, 300));
    return text ? JSON.parse(text) : null;
  };
  request.calls = () => calls;
  return request;
}

const quoteIn = (values) => "(" + values.map((v) => '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"').join(",") + ")";
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

async function fetchJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json", "Accept-Encoding": "gzip" } });
  if (!res.ok) throw new Error("GET " + url + " -> " + res.status);
  return res.json();
}

async function listSourceRows(db, sourceId, select) {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await db("GET", "raw_offers?source_id=eq." + sourceId + "&select=" + select + "&order=id&limit=1000&offset=" + offset);
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

async function upsertRows(db, rows, batch = 500) {
  for (const part of chunk(rows, batch)) {
    await db("POST", "raw_offers?on_conflict=id", part, { Prefer: "resolution=merge-duplicates,return=minimal" });
  }
}

// Rows that left the feed (or became invalid) are hidden, never deleted. hidden_reason keeps the "why" so the
// change is reversible: invalid:<rule> = failed offer-rules.mjs, gone = no longer in the source feed.
async function hideRows(db, ids, nowIso, reasonOf = () => "gone") {
  const byReason = new Map();
  for (const id of ids) {
    const reason = reasonOf(id);
    if (!byReason.has(reason)) byReason.set(reason, []);
    byReason.get(reason).push(id);
  }
  for (const [reason, list] of byReason) {
    for (const part of chunk(list, 150)) {
      await db("PATCH", "raw_offers?id=in." + encodeURIComponent(quoteIn(part)), {
        hidden: true, hidden_reason: reason, status: "out_of_stock", source_status: "out_of_stock", effective_status: "unavailable", updated_at: nowIso,
      }, { Prefer: "return=minimal" });
    }
  }
}

async function finishRun(db, source, startedAt, status, summary, message) {
  const finishedAt = new Date().toISOString();
  await db("POST", "sources?on_conflict=id", [{
    ...source,
    health_status: status === "success" ? "healthy" : "failing",
    last_checked_at: finishedAt,
    ...(status === "success" ? { last_success_at: finishedAt, consecutive_failures: 0, last_error: null } : { last_error: message }),
    notes: source.id === PRICEAI_SOURCE.id
      ? "PriceAI 官方公开数据源 data.priceai.cc（各商品最低 Top5），每小时由 Worker 定时同步；快照未变化时不重复下载。"
      : "AI价网汇总数据（全部分类），由箱子上的 scripts/sync-prices.mjs --aiprice 每小时同步。",
    updated_at: finishedAt,
  }], { Prefer: "resolution=merge-duplicates,return=minimal" });
  await db("POST", "crawl_runs", [{
    id: "sync-" + source.id + "-" + startedAt,
    source_id: source.id,
    source_name: source.name,
    mode: "http",
    status,
    started_at: startedAt,
    finished_at: finishedAt,
    success_count: (summary && (summary.added + summary.updated)) || 0,
    failure_count: status === "success" ? 0 : 1,
    message,
    details: summary || {},
  }], { Prefer: "return=minimal" });
}

/**
 * Sync PriceAI's official public Price Radar feed. Downloads the snapshot only when snapshot_id changes.
 * @param {{ supabaseUrl: string, serviceKey: string, fetchImpl?: typeof fetch, force?: boolean }} options
 */
export async function syncPriceAi({ supabaseUrl, serviceKey, fetchImpl = fetch, force = false }) {
  const t0 = Date.now();
  const startedAt = new Date().toISOString();
  const db = restClient({ supabaseUrl, serviceKey, fetchImpl });
  try {
    const latest = await fetchJson(fetchImpl, "https://data.priceai.cc/latest.json");
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + SYNC_TTL_HOURS * 3600000).toISOString();
    const [last] = await db("GET", "crawl_runs?source_id=eq." + PRICEAI_SOURCE.id + "&status=eq.success&select=details&order=started_at.desc&limit=1");
    const lastId = last && last.details && last.details.snapshot_id;

    if (!force && lastId === latest.snapshot_id) {
      // Same snapshot: keep rows visible for another TTL window unless PriceAI marks its feed stale.
      if (!latest.stale) {
        await db("PATCH", "raw_offers?source_id=eq." + PRICEAI_SOURCE.id + "&hidden=eq.false", { last_seen_at: nowIso, expires_at: expiresAt }, { Prefer: "return=minimal" });
      }
      const summary = { snapshot_id: latest.snapshot_id, unchanged: true, stale: Boolean(latest.stale), added: 0, updated: 0, hidden: 0, durationMs: Date.now() - t0 };
      await finishRun(db, PRICEAI_SOURCE, startedAt, "success", summary, "PriceAI 快照未变化，已续期。");
      return { ...summary, subrequests: db.calls() + 1 };
    }

    const snapshot = await fetchJson(fetchImpl, latest.snapshot_url);
    const generatedAt = snapshot.generated_at || latest.generated_at || nowIso;
    const byUrl = new Map();
    const skippedInvalid = {};
    for (const product of snapshot.products || []) {
      const productId = priceaiProductId(product);
      for (const offer of product.top_offers || []) {
        const price = Number(offer.price);
        const invalid = invalidReason({ url: offer.url, title: offer.title, price, productId });
        if (invalid) { skippedInvalid[invalid] = (skippedInvalid[invalid] || 0) + 1; continue; }
        const stockCount = Number.isFinite(Number(offer.stock_count)) && offer.stock_count !== null ? Math.round(Number(offer.stock_count)) : null;
        if (byUrl.has(offer.url)) continue;
        const verified = offer.verified_at || offer.last_seen_at || product.snapshot_generated_at || generatedAt;
        byUrl.set(offer.url, offerRow({
          id: "import-priceai-" + hash24(offer.url),
          source: PRICEAI_SOURCE,
          storeName: offer.source_store_name || offer.source_name || "PriceAI 渠道",
          title: String(offer.title || "").slice(0, 500),
          price,
          status: isOutOfStock(offer.status !== "out_of_stock", stockCount) ? "out_of_stock" : "in_stock",
          url: offer.url,
          tags: ["PriceAI Top5", product.name].filter(Boolean),
          stockCount,
          productId,
          categorySlug: product.platform || "其他",
          capturedAt: nowIso,
          sourceUpdatedAt: verified,
          verifiedAt: verified,
          expiresAt: latest.stale ? nowIso : expiresAt,
          confidence: 0.6,
        }));
      }
    }

    // Skip items AI价网 already lists (same product URL) so the site does not show them twice.
    const urls = [...byUrl.keys()];
    let skippedDuplicate = 0;
    for (const part of chunk(urls, 60)) {
      const dup = await db("GET", "raw_offers?source_id=eq." + AIPRICE_SOURCE.id + "&hidden=eq.false&select=url&url=in." + encodeURIComponent(quoteIn(part)));
      for (const row of dup) if (byUrl.delete(row.url)) skippedDuplicate++;
    }

    const existing = await listSourceRows(db, PRICEAI_SOURCE.id, "id,hidden");
    const existingIds = new Set(existing.map((r) => r.id));
    const rows = [...byUrl.values()];
    const seen = new Set(rows.map((r) => r.id));
    await upsertRows(db, rows);
    const toHide = existing.filter((r) => !r.hidden && !seen.has(r.id)).map((r) => r.id);
    await hideRows(db, toHide, nowIso);

    const summary = {
      snapshot_id: latest.snapshot_id,
      unchanged: false,
      stale: Boolean(latest.stale),
      offers: rows.length,
      added: rows.filter((r) => !existingIds.has(r.id)).length,
      updated: rows.filter((r) => existingIds.has(r.id)).length,
      hidden: toHide.length,
      skippedInvalid,
      skippedDuplicate,
      durationMs: Date.now() - t0,
    };
    await finishRun(db, PRICEAI_SOURCE, startedAt, "success", summary, "PriceAI 同步 " + rows.length + " 条。");
    return { ...summary, subrequests: db.calls() + 2 };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try { await finishRun(db, PRICEAI_SOURCE, startedAt, "failed", { durationMs: Date.now() - t0 }, message.slice(0, 500)); } catch {}
    throw error;
  }
}

/**
 * Build AI价网 rows from the compact /api/shop-products.json payload (all categories).
 * Invalid offers (see offer-rules.mjs) are dropped and reported in "invalid" (id -> reason) so the sync can hide
 * rows that used to be listed; out-of-stock offers are kept (status out_of_stock) for the 缺货 section.
 */
export function buildAipriceRows(data, { nowIso, expiresAt }) {
  const shops = data.s || [];
  const byUrl = new Map();
  const skipped = { noCategory: 0, duplicateUrl: 0 };
  const invalid = new Map();
  let outOfStock = 0;
  const shared = sharedUrlSet((data.p || []).map((p) => ({ url: p[5], key: p[10], title: p[2] })));
  for (const p of data.p || []) {
    const category = p[11] || "";
    if (!category) { skipped.noCategory++; continue; }
    const title = String(p[2] || "");
    const price = Number(p[3]);
    const url = p[5];
    const productId = aipriceProductId(category, title);
    const updated = Number(p[8]) ? new Date(Number(p[8])).toISOString() : null;
    const reason = (url && shared.has(url) ? "generic_link" : null)
      || invalidReason({ url, title, price: p[3] === null ? null : price, productId, sourceUpdatedAt: updated });
    if (reason) {
      skipped[reason] = (skipped[reason] || 0) + 1;
      if (reason !== "no_url") invalid.set("import-aiprice-" + hash24(url), reason);
      continue;
    }
    const shop = shops[p[0]] || [];
    const stockRaw = p[6];
    const stock = stockRaw === null || stockRaw === undefined ? null : Number(stockRaw);
    const inStock = !isOutOfStock(Number(p[7]) === 1, Number.isFinite(stock) ? stock : null);
    const prev = byUrl.get(url);
    if (prev) {
      skipped.duplicateUrl++;
      if ((prev.inStock && !inStock) || (prev.inStock === inStock && prev.price <= price)) continue;
    }
    byUrl.set(url, { inStock, price, row: offerRow({
      id: "import-aiprice-" + hash24(url),
      source: AIPRICE_SOURCE,
      storeName: shop[1] || shop[8] || "AI价网店铺",
      title: title.slice(0, 500),
      price,
      status: inStock ? "in_stock" : "out_of_stock",
      url,
      tags: [inferBuyType(title, category), AIPRICE_CATEGORY_LABELS[category], shop[8], "AI价网"].filter(Boolean),
      stockCount: Number.isFinite(stock) ? Math.round(stock) : null,
      productId,
      categorySlug: aipriceCategorySlug(productId),
      capturedAt: nowIso,
      sourceUpdatedAt: updated,
      verifiedAt: nowIso,
      expiresAt,
      confidence: 0.55,
    }) });
  }
  const rows = [...byUrl.values()].map((v) => v.row);
  for (const row of rows) if (row.status === "out_of_stock") outOfStock++;
  return { rows, skipped, invalid, outOfStock };
}

const COMPARE_FIELDS = ["price", "status", "stock_count", "source_title", "canonical_product_id", "hidden", "category_slug"];

/** Sync AI价网 (Node only: the feed is ~17 MB of JSON). Upserts only changed rows, then renews expiry. */
export async function syncAiprice({ supabaseUrl, serviceKey, fetchImpl = fetch, data = null, dryRun = false } = {}) {
  const t0 = Date.now();
  const startedAt = new Date().toISOString();
  const nowIso = startedAt;
  const expiresAt = new Date(Date.now() + SYNC_TTL_HOURS * 3600000).toISOString();
  const payload = data || await fetchJson(fetchImpl, "https://aiprice.club/api/shop-products.json");
  const { rows, skipped, invalid, outOfStock } = buildAipriceRows(payload, { nowIso, expiresAt });
  if (dryRun) return { offers: rows.length, inStock: rows.length - outOfStock, outOfStock, skipped, durationMs: Date.now() - t0 };

  const db = restClient({ supabaseUrl, serviceKey, fetchImpl });
  // New products are inserted only if missing (never overwrites edits made in the DB).
  await db("POST", "canonical_products?on_conflict=id", AIPRICE_EXTRA_PRODUCTS.map((p) => ({ ...p, slug: p.id, is_active: true })), { Prefer: "resolution=ignore-duplicates,return=minimal" });
  const existing = await listSourceRows(db, AIPRICE_SOURCE.id, "id," + COMPARE_FIELDS.join(","));
  const byId = new Map(existing.map((r) => [r.id, r]));
  const changed = rows.filter((r) => {
    const old = byId.get(r.id);
    return !old || COMPARE_FIELDS.some((f) => String(old[f] ?? "") !== String(r[f] ?? ""));
  });
  await upsertRows(db, changed);
  const seen = new Set(rows.map((r) => r.id));
  const toHide = existing.filter((r) => !r.hidden && !seen.has(r.id)).map((r) => r.id);
  await hideRows(db, toHide, nowIso, (id) => (invalid.has(id) ? "invalid:" + invalid.get(id) : "gone"));
  // Server-side renew (a PATCH over ~70k rows hits the 8s statement timeout); only rewrites rows in the 2nd half of their TTL.
  const renewed = await db("POST", "rpc/renew_source_offers", { p_source_id: AIPRICE_SOURCE.id, p_now: nowIso, p_expires: expiresAt });
  const summary = {
    offers: rows.length,
    inStock: rows.length - outOfStock,
    outOfStock,
    renewed,
    added: changed.filter((r) => !byId.has(r.id)).length,
    updated: changed.filter((r) => byId.has(r.id)).length,
    unchanged: rows.length - changed.length,
    hidden: toHide.length,
    skipped,
    durationMs: Date.now() - t0,
  };
  await finishRun(db, AIPRICE_SOURCE, startedAt, "success", summary, "AI价网 同步 " + rows.length + " 条。");
  return summary;
}
