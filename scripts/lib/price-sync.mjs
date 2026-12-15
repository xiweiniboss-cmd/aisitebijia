// Hourly price sync for snapshot sources (PriceAI official feed; AI价网 optional, off by default).
// Uses plain fetch + Supabase REST so it runs both in Node (CLI / CI) and inside the Cloudflare Worker.
import { priceAiProducts } from "./priceai-products.mjs";
import { createHash } from "node:crypto";
import { invalidReason, isOutOfStock, sharedUrlSet } from "./offer-rules.mjs";

const USER_AGENT = "aisitebijia-price-sync/1.0 (+https://aisitebijia.xiweiniboss.workers.dev)";
// Rows expire this long after the last successful sync. 6h tolerates a missed hourly run (the box loop sleeps sometimes);
// anything older is "stale" and is neither listed nor counted.
const SYNC_TTL_HOURS = 6;
const SYNC_RULES = "20261215.2";

// Reproduce the supplied export from the immutable public mirror. Only the digest and
// snapshot metadata are committed. Missing listings retain the original expiry.
const EXPORT = {
  id: "20261215144127-64521a254a4e",
  generatedAt: "2026-12-15T14:41:27.790Z",
  productsSha256: "c138a96642b44efe7b9c020bf59807c26b6c236b2682fc6bae1d4828987849ca",
};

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
  "chatgpt-codex-credits": "chatgpt-codex-credits",
  "chatgpt-codex-service": "chatgpt-misc",
  "claude-team-standard": "claude-team-standard",
  "claude-team-premium": "claude-team-premium",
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
  "gemini-ultra-5x": "gemini-ultra-5x",
  "gemini-plus": "gemini-plus",
  "super-grok": "super-grok",
  "grok-super": "super-grok",
  "super-grok-lite": "grok-plus", // PriceAI "SuperGrok Lite" top offers are Gr0k Plus listings
  "super-grok-heavy": "grok-ultra", // PriceAI heavy = SuperGrok Heavy / Ultra (原heavy)
  "gemini-free-account": "email-account", // Gmail accounts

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

function priceaiProductId(product) {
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
const AIPRICE_EXTRA_PRODUCTS = [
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
  "gemini-ultra-5x": "gemini-ultra-5x",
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


// Title guards: AI价网 puts some non-GPT tools into gpt / gpt-pro categories (e.g. "【人工充值】Devin Pro",
// "Lovable Pro", "Heygen Pro"), and a few rows of other platforms into Claude/Gemini/Grok buckets.
// A row is moved only when its title names another product AND does not name the platform of the bucket.
const OTHER_BRAND_RE = /devin|lovable|\bmanus|heygen|\bgamma\b|bolt\.new|\bkling|可灵|\brunway|\bfigma|grammarly|beautiful\.ai|\bpoe\b|disney\+?|adobe|shadowrocket|小火箭|apple\s?id|即梦|dreamina/i;
const GPT_WORD_RE = /chatgpt|gpt|openai|codex|sora|\bgp\b|\bg\s?p\s?t/i;
const CLAUDE_WORD_RE = /claude|克劳德|cluade|caude|\bcc\s?(pro|max)|anthropic/i;
const GEMINI_WORD_RE = /gemini|google|谷歌|antigravity|反重力/i;
const GROK_WORD_RE = /grok|gr[o0-9._ ]{0,2}k|g[o0]rk|\bgro\b|xai|马斯克|supergro/i;

function familyOf(productId) {
  const p = String(productId || "");
  if (p.startsWith("chatgpt-")) return "gpt";
  if (p.startsWith("claude-")) return "claude";
  if (p.startsWith("gemini-")) return "gemini";
  if (p.startsWith("grok-") || p === "super-grok") return "grok";
  return null;
}

/** Returns a corrected canonical product id, or the given one when no guard applies. */
function guardProductId(productId, title) {
  const fam = familyOf(productId);
  if (!fam) return productId;
  const t = String(title || "").toLowerCase();
  // Gemini listings that mention Claude only as a bundled model still belong to Gemini.
  if (fam === "claude" && /^[^a-z0-9\u4e00-\u9fff]*(?:高质量)?\s*(?:反重力)?\s*gemini/.test(t)) return /ultra/.test(t) ? "gemini-ultra" : /plus/.test(t) ? "gemini-plus" : "gemini-pro-year";
  const own = { gpt: GPT_WORD_RE, claude: CLAUDE_WORD_RE, gemini: GEMINI_WORD_RE, grok: GROK_WORD_RE }[fam].test(t);
  if (own) return productId;
  if (OTHER_BRAND_RE.test(t)) return "other-tool-account" === productId ? productId : (fam === "gpt" && /disney|apple\s?id|shadowrocket|小火箭|gamma|\bpoe\b/.test(t) ? "other-product" : "other-tool-account");
  // another AI platform named instead of the bucket's own platform
  if (fam === "gpt" && GROK_WORD_RE.test(t) && !GEMINI_WORD_RE.test(t) && !CLAUDE_WORD_RE.test(t)) {
    if (/plus/.test(t)) return "grok-plus";
    if (/ultra|heavy/.test(t)) return "grok-ultra";
    return "super-grok";
  }
  if (fam === "gemini" && GROK_WORD_RE.test(t)) return /ultra|heavy|50x/.test(t) ? "grok-ultra" : /plus/.test(t) ? "grok-plus" : "super-grok";
  if (fam === "grok" && /即梦|dreamina/.test(t)) return "other-tool-account";
  return productId;
}


// PriceAI files some listings under the wrong tier (its "Pro 200刀档 成品号" bucket contained "pro 10x",
// "哈吉米 Pro 20刀" = $20 Plus, and a multi-tier "Pro 320 / Max 1380" Claude listing priced at the Pro level).
// Title checks re-map those rows; short-lived items (独享7天, 周抛, 日抛, 7 day, 可以使用24小时) leave the tier
// product for the family's catch-all bucket so they stay visible but never set the tier's lowest price.
const TIER_PRODUCTS = new Set(["chatgpt-plus", "chatgpt-go", "chatgpt-team-business", "chatgpt-pro-5x", "chatgpt-pro-20x", "chatgpt-pro-500", "chatgpt-pro-unspecified",
  "claude-pro-month", "claude-max-5x", "claude-max-20x", "gemini-plus", "gemini-pro-year", "gemini-ultra", "grok-plus", "super-grok", "grok-ultra"]);
const SHORT_LIVED_RE = /周抛|日抛|\b[1-7]\s*day|独享\s*[1-7]\s*天|短期|[1-7]\s*天左右|可以使用\s*\d+\s*小时|\d+\s*分钟|半天/i;

function guardPriceAiTier(productId, title) {
  if (!TIER_PRODUCTS.has(productId)) return productId;
  const t = String(title || "").toLowerCase().replace(/\s+/g, " ");
  const gptTier = /^chatgpt-pro-(5x|20x|500)$/.test(productId);
  if (gptTier || productId === "chatgpt-plus") {
    const says20x = /20\s*x|x\s*20|200\s*(刀|美|\$)|pro\s*200|\$\s*200/.test(t);
    const says5x = /\b5\s*x|x\s*5|100\s*(刀|美|\$)|pro\s*100/.test(t);
    const says10x = /\b10\s*x|x\s*10|pro\s*10(?!0)/.test(t);
    const saysPlus20 = /(pro\s*)?[\$￥]?\s*20\s*(刀|美元|美金|\$)|\$\s*20\b/.test(t) && !says20x && !/200/.test(t);
    if (saysPlus20 && /\bplus\b/.test(t) === false && productId !== "chatgpt-plus" && /pro/.test(t)) return "chatgpt-plus";
    if (gptTier && says10x && !says20x && !says5x) return "chatgpt-pro-unspecified";
    if (productId === "chatgpt-pro-20x" && says5x && !says20x) return "chatgpt-pro-5x";
    if (productId === "chatgpt-pro-5x" && says20x && !says5x) return "chatgpt-pro-20x";
  }
  if (/^claude-max/.test(productId) && /pro\s*\d+\s*\/\s*max|\/\s*max\s*\d+\s*\//.test(t) && !/20\s*x|x\s*20/.test(t)) return "other-product";
  if (SHORT_LIVED_RE.test(t) && !/月|30\s*天|一个月/.test(t)) {
    if (productId.startsWith("chatgpt-")) return "chatgpt-misc";
    return "other-product";
  }
  return productId;
}

function priceaiProductIdFor(product, title) {
  const t = String(title || "").normalize("NFKC").toLowerCase().replace(/×/g, "x");
  const base = priceaiProductId(product);
  if (product.slug === "chatgpt-plus" && /试用/.test(product.name)) return "chatgpt-plus-trial";
  if (product.slug === "super-grok" && /premium/i.test(product.name)) return "grok-premium";
  if (/claude/.test(t) && /team/.test(t) && /standard|1\.25/.test(t)) return "claude-team-standard";
  if (/claude/.test(t) && /team/.test(t) && /premium|6\.25/.test(t)) return "claude-team-premium";
  if (/^chatgpt-pro-/.test(base) && /pro\s*10\s*x\b/.test(t)) return "chatgpt-pro-10x";
  if (base.startsWith("chatgpt-") && /(?:晚[上间]?|当天)\d+点踢|剩余\d+-\d+天|\d+号到期|(?<!非)速刷/.test(t)) return "chatgpt-misc";
  if (product.slug === "notion-business") return "other-tool-account";
  if (product.slug === "suno-account" && /下载/.test(t)) return "other-product";
  return guardPriceAiTier(guardProductId(base, title), title);
}

/** AI价网 category -> canonical product id (broad gpt / gpt-pro categories are classified by title). */
function aipriceProductIdRaw(category, title) {
  if (/^gpt(-|$)/.test(category)) {
    return AIPRICE_CATEGORY_MAP[category] ||
      classifyBroad(title, category === "gpt-pro" ? "chatgpt-pro-unspecified" : "chatgpt-misc");
  }
  if (AIPRICE_FIXED_MAP[category]) return AIPRICE_FIXED_MAP[category];
  if (AIPRICE_TOOL_CATEGORIES.has(category)) return "other-tool-account";
  return classifyAmbiguous(category, title);
}

function aipriceProductId(category, title) {
  return guardProductId(aipriceProductIdRaw(category, title), title);
}

const PRODUCT_PLATFORM = {
  "claude-pro-month": "Claude", "claude-max-5x": "Claude", "claude-max-20x": "Claude", "claude-account": "Claude",
  "gemini-pro-year": "Gemini", "gemini-ultra": "Gemini", "gemini-plus": "Gemini",
  "super-grok": "Grok", "grok-account": "Grok", "grok-plus": "Grok", "grok-ultra": "Grok",
  "openai-api-cdk": "API/CDK", "email-account": "邮箱", "phone-verification": "接码",
};
function aipriceCategorySlug(productId) {
  if (productId.startsWith("chatgpt-")) return "ChatGPT";
  return PRODUCT_PLATFORM[productId] || "其他";
}

// Title-based 买法 inference (the zip used AI价网's own labels where available plus a similar inference).
function inferBuyType(title, category) {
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


// The existing reconciliation RPC checks hidden but not expiry when matching URLs.
// Retire only expired mirrors of this batch. The next AI价网 sync upserts any returning
// listing because hidden is one of its change-detection fields.
async function retireExpiredMirrors(db, rows, nowIso) {
  const ids = rows.map(row => "import-aiprice-" + hash24(row.url));
  for (const batch of chunk(ids, 80)) {
    const filter = "raw_offers?source_id=eq." + AIPRICE_SOURCE.id +
      "&hidden=eq.false&expires_at=lte." + encodeURIComponent(nowIso) +
      "&id=in." + encodeURIComponent(quoteIn(batch));
    await db("PATCH", filter, { hidden: true, hidden_reason: "expired", updated_at: nowIso }, { Prefer: "return=minimal" });
  }
}

// ---- PriceAI primary, AI价网 fills the gaps -------------------------------------------------------------
// A site product is "covered" by PriceAI when PriceAI currently has >= 1 visible, unexpired, valid, IN-STOCK offer
// mapped to it. Catch-all buckets are never covered: PriceAI's Top 5 there is a mix of unrelated products, so
// hiding AI价网 rows for the whole bucket would drop products PriceAI does not really cover.
/**
 * Re-evaluates which products PriceAI covers and hides/unhides AI价网 rows accordingly. Never deletes.
 * Idempotent; called at the end of both the PriceAI sync and the AI价网 sync.
 */
async function reconcilePriceAiPrimary(db) {
  return db("POST", "rpc/reconcile_priceai_primary", {});
}

// The same listing can appear under two storefront domains with different prices.
function listingKey(url) {
  const mirror = /^https?:\/\/(?:www\.)?16688\.(?:store|com\.cn)\/goods\/(G\d+)\/?$/i.exec(url);
  return mirror ? "16688:" + mirror[1] : url;
}

function shopKey(offer) {
  const title = String(offer.title || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  return offer.source_id && title ? JSON.stringify([offer.source_id, title]) : null;
}

export function buildPriceAiRows(snapshots, nowIso) {
  const rows = [];
  const skippedInvalid = {};
  const seenLinks = new Set();
  const seenShops = new Set();
  const skip = (reason) => { skippedInvalid[reason] = (skippedInvalid[reason] || 0) + 1; };
  // Process the newest feed first. Even a withdrawn listing must supersede its old copy.
  for (const snapshot of snapshots) {
    const meta = snapshot.meta || snapshot;
    const generatedAt = meta.generated_at;
    const supplemental = snapshot !== snapshots[0];
    const expiresAt = new Date(Date.parse(supplemental ? generatedAt : nowIso) + SYNC_TTL_HOURS * 3600000).toISOString();
    if (supplemental && (meta.stale || expiresAt <= nowIso)) continue;
    const items = [];
    for (const product of snapshot.products) {
      const candidates = [...(product.top_offers || []), ...(product.presets || []).flatMap(q => q.top_offers || [])];
      if (product.lowest_offer && !candidates.some(o => o.url === product.lowest_offer.url)) candidates.push(product.lowest_offer);
      for (const offer of candidates) items.push({ product, offer });
    }
    const shared = sharedUrlSet(items.map(({ offer }) => ({ url: offer.url, key: offer.id, title: offer.title })));
    const taken = new Set();
    const shops = new Set();
    for (const { product, offer } of items) {
      const key = listingKey(offer.url);
      const shop = shopKey(offer);
      taken.add(key);
      if (shop) shops.add(shop);
      if (seenLinks.has(key) || (shop && seenShops.has(shop))) { skip("newer_snapshot"); continue; }
      const price = Number(offer.price);
      const mappedId = priceaiProductIdFor(product, offer.title);
      const invalid = (shared.has(offer.url) && "shared_link") ||
        (offer.currency && offer.currency !== "CNY" && "currency") ||
        invalidReason({ url: offer.url, title: offer.title, price, productId: mappedId });
      if (invalid) { skip(invalid); continue; }
      const stockCount = Number.isFinite(Number(offer.stock_count)) && offer.stock_count != null ? Math.round(Number(offer.stock_count)) : null;
      const verified = offer.verified_at || offer.last_seen_at || product.snapshot_generated_at || generatedAt;
      const tier = priceAiProducts.find(p => p.id === mappedId);
      const label = tier?.displayName || (mappedId === "chatgpt-misc" ? "ChatGPT 其他服务或短期权益" : product.name);
      rows.push({ key, shop, row: offerRow({
        id: "import-priceai-" + hash24(offer.url),
        source: PRICEAI_SOURCE,
        storeName: offer.source_store_name || offer.source_name || "PriceAI 渠道",
        title: String(offer.title).slice(0, 500),
        price,
        status: isOutOfStock(["in_stock", "low_stock"].includes(offer.status), stockCount) ? "out_of_stock" : "in_stock",
        url: offer.url,
        tags: ["PriceAI", label, supplemental && "导入快照"].filter(Boolean),
        stockCount,
        productId: mappedId,
        categorySlug: tier?.platform || aipriceCategorySlug(mappedId),
        capturedAt: generatedAt,
        sourceUpdatedAt: verified,
        verifiedAt: verified,
        expiresAt: meta.stale ? nowIso : expiresAt,
        confidence: 0.6,
      }) });
    }
    for (const key of taken) seenLinks.add(key);
    for (const shop of shops) seenShops.add(shop);
  }
  // Within one snapshot prefer a live listing, then the lower price. Independent stores remain comparable.
  const links = new Set();
  const shops = new Set();
  const unique = [];
  rows.sort((a, b) => Number(a.row.status === "out_of_stock") - Number(b.row.status === "out_of_stock") || a.row.price - b.row.price);
  for (const { key, shop, row } of rows) {
    if (links.has(key) || (shop && shops.has(shop))) { skip("duplicate"); continue; }
    links.add(key);
    if (shop) shops.add(shop);
    unique.push(row);
  }
  return { rows: unique, skippedInvalid };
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

    const withExport = !latest.stale && latest.snapshot_id !== EXPORT.id &&
      Date.now() < Date.parse(EXPORT.generatedAt) + SYNC_TTL_HOURS * 3600000;
    // Never extend the expiry of supplementary quotes via the unchanged-feed shortcut.
    if (!force && !withExport && !last?.details?.supplement && last?.details?.rules === SYNC_RULES && lastId === latest.snapshot_id) {
      // Same snapshot: keep rows visible for another TTL window unless PriceAI marks its feed stale.
      if (!latest.stale) {
        await db("PATCH", "raw_offers?source_id=eq." + PRICEAI_SOURCE.id + "&hidden=eq.false", { last_seen_at: nowIso, expires_at: expiresAt }, { Prefer: "return=minimal" });
      }
      const reconciled = await reconcilePriceAiPrimary(db);
      const summary = { snapshot_id: latest.snapshot_id, rules: SYNC_RULES, reconciled, unchanged: true, stale: Boolean(latest.stale), added: 0, updated: 0, hidden: 0, durationMs: Date.now() - t0 };
      await finishRun(db, PRICEAI_SOURCE, startedAt, "success", summary, "PriceAI 快照未变化，已续期。");
      return { ...summary, subrequests: db.calls() + 1 };
    }

    const snapshot = await fetchJson(fetchImpl, latest.snapshot_url);
    if (snapshot.snapshot_id !== latest.snapshot_id || !snapshot.products?.length) throw new Error("Invalid PriceAI feed");
    const snapshots = [{ ...snapshot, stale: latest.stale }];
    if (withExport) {
      const archive = await fetchJson(fetchImpl, "https://data.priceai.cc/v1/snapshots/" + EXPORT.id + ".json");
      const digest = createHash("sha256").update(JSON.stringify(archive.products)).digest("hex");
      if (archive.snapshot_id !== EXPORT.id || archive.generated_at !== EXPORT.generatedAt || digest !== EXPORT.productsSha256) {
        throw new Error("PriceAI archive does not match the supplied export");
      }
      snapshots.push(archive);
    }
    const { rows, skippedInvalid } = buildPriceAiRows(snapshots, nowIso);
    if (!rows.length) throw new Error("Refusing to replace PriceAI with an empty snapshot");
    const tiers = priceAiProducts.map(({ id, displayName, productType, ...rest }) =>
      ({ ...rest, id, slug: id, display_name: displayName, product_type: productType, is_active: true }));
    await db("POST", "canonical_products?on_conflict=id", tiers, { Prefer: "resolution=ignore-duplicates,return=minimal" });
    const existing = await listSourceRows(db, PRICEAI_SOURCE.id, "id,hidden");
    const existingIds = new Set(existing.map((r) => r.id));
    const seen = new Set(rows.map((r) => r.id));
    await upsertRows(db, rows);
    const toHide = existing.filter((r) => !r.hidden && !seen.has(r.id)).map((r) => r.id);
    await hideRows(db, toHide, nowIso);
    if (!latest.stale) await retireExpiredMirrors(db, rows, nowIso);

    const reconciled = await reconcilePriceAiPrimary(db);
    const summary = {
      snapshot_id: latest.snapshot_id,
      rules: SYNC_RULES,
      supplement: withExport ? EXPORT.id : null,
      supplemented: rows.filter(row => row.tags.includes("导入快照")).length,
      reconciled,
      unchanged: false,
      stale: Boolean(latest.stale),
      offers: rows.length,
      added: rows.filter((r) => !existingIds.has(r.id)).length,
      updated: rows.filter((r) => existingIds.has(r.id)).length,
      hidden: toHide.length,
      skippedInvalid,
      durationMs: Date.now() - t0,
    };
    await finishRun(db, PRICEAI_SOURCE, startedAt, "success", summary, "PriceAI 同步 " + rows.length + " 条。");
    return { ...summary, subrequests: db.calls() + 1 + snapshots.length };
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
function buildAipriceRows(data, { nowIso, expiresAt }) {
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
  const reconciled = await reconcilePriceAiPrimary(db);
  const renewed = await db("POST", "rpc/renew_source_offers", { p_source_id: AIPRICE_SOURCE.id, p_now: nowIso, p_expires: expiresAt });
  const summary = {
    reconciled,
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
