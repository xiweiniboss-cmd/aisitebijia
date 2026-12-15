// One place that decides which offers are INVALID (never listed) and which are merely OUT OF STOCK
// (listed only in the collapsed 缺货 section). Used by every write path: AI价网 box sync, PriceAI Worker sync,
// the daily collector (crawl-log), the zip importer and scripts/cleanup-invalid-offers.mjs.
import { isPriceDiffListing } from "./price-diff.mjs";

// Account tiers where sub-¥1 prices are normal (普号 / free accounts sold in bulk).
const FREE_TIER_PRODUCT_IDS = new Set(["chatgpt-free-account", "claude-account", "grok-account"]);
const MIN_FREE_PRICE = 0.05; // ¥0.01-¥0.04 are placeholders even for free accounts
const MIN_PAID_PRICE = 1; // below ¥1 outside the free tier is a lure / placeholder price (引流价)
const MAX_PRICE = 50000;
const SOURCE_STALE_DAYS = 7; // the source itself has not touched the listing for a week

// Title rules for listings that are not the product of their bucket (kept narrow on purpose):
//  - guides sold as a download ("Claude 防封避坑指南") are not an account -> not_product
//  - YouTube Premium CDKs filed under the OpenAI API/CDK product -> not_product
//  - short-lived 速刷号 in the Claude Max tiers ("平均存活2-3天") are not a real Max subscription -> wrong_tier
//    ("非速刷" = explicitly NOT a 速刷号, so it is kept)
const GUIDE_RE = /避坑指南/;
const YOUTUBE_PREMIUM_RE = /youtube\s*premium/i;
const CLAUDE_MAX_PRODUCTS = new Set(["claude-max-5x", "claude-max-20x"]);
const SUASHUA_RE = /(^|[^非])速刷/;

/** @returns {string|null} */
function titleInvalidReason(title, productId) {
  const t = String(title || "");
  const p = String(productId || "");
  // Do not reject real offers that just say “下单前看说明” or “下单后联系客服”.
  const label = t.normalize("NFKC").replace(/[\s【】()[\]，。!！:：|｜]/g, "");
  if (!label || /^(?:请|点击|直接|自助|仅供|只供|只放|仅放|只需|专用)?下单(?:专用|链接|入口|用|即可|通道|页面|测试)?$/.test(label)
    || /(?:仅供|只供|仅用于|只用于|只是|只放|仅放)下单|下单占位|占位链接|测试链接|专拍链接|补差专用|^定金链接/.test(label)) return "order_only";
  if (/暂停下单|已下架|暂(?:时)?无货|^请勿下单|^禁止下单/.test(label)) return "not_for_sale";
  if (GUIDE_RE.test(t)) return "not_product";
  if (p === "openai-api-cdk" && YOUTUBE_PREMIUM_RE.test(t)) return "not_product";
  if (CLAUDE_MAX_PRODUCTS.has(p.replace(/-account$/, "")) && SUASHUA_RE.test(t)) return "wrong_tier";
  return null;
}

/**
 * A link that cannot lead to one specific product: the bare shop homepage (no path, query or fragment).
 * Shared links (one URL used by several different products) are detected by the sync, see sharedUrlSet().
 */
function isGenericLink(url) {
  try {
    const u = new URL(url);
    return (u.pathname === "/" || u.pathname === "") && !u.search && !u.hash;
  } catch {
    return false;
  }
}

/**
 * URLs used by more than one distinct product (different item key AND different title) in the same feed: the page
 * cannot be "the" product for any of them (e.g. one catalogue page listing Go/Plus/Pro tiers).
 * @param {Iterable<{url?: string|null, key?: string|null, title?: string|null}>} items
 * @returns {Set<string>}
 */
export function sharedUrlSet(items) {
  const seen = new Map();
  for (const it of items) {
    const url = String(it.url || "");
    if (!url) continue;
    const e = seen.get(url) || { keys: new Set(), titles: new Set() };
    e.keys.add(String(it.key ?? it.title ?? ""));
    e.titles.add(String(it.title || "").trim().toLowerCase());
    seen.set(url, e);
  }
  const out = new Set();
  for (const [url, e] of seen) if (e.keys.size > 1 && e.titles.size > 1) out.add(url);
  return out;
}

/**
 * @param {{ url?: string|null, title?: string|null, price?: number|null, productId?: string|null, freeTier?: boolean, sourceUpdatedAt?: string|number|Date|null }} offer
 * @returns {string|null} reason code, or null when the offer is valid (it may still be out of stock)
 */
export function invalidReason(offer) {
  const url = String(offer.url || "").trim();
  if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url)) return "no_url";
  if (isGenericLink(url)) return "generic_link";
  if (isPriceDiffListing(offer.title)) return "price_diff";
  const byTitle = titleInvalidReason(offer.title, offer.productId);
  if (byTitle) return byTitle;
  const price = Number(offer.price);
  if (offer.price === null || offer.price === undefined || !Number.isFinite(price) || price <= 0 || isPlaceholderPrice(price)) return "placeholder_price";
  const free = offer.freeTier ?? FREE_TIER_PRODUCT_IDS.has(String(offer.productId || ""));
  if (price < (free ? MIN_FREE_PRICE : MIN_PAID_PRICE)) return "placeholder_price";
  if (price >= MAX_PRICE) return "abnormal_high";
  if (offer.sourceUpdatedAt) {
    const t = new Date(offer.sourceUpdatedAt).getTime();
    if (Number.isFinite(t) && Date.now() - t > SOURCE_STALE_DAYS * 86400000) return "source_stale";
  }
  return null;
}

/** Source says out of stock: flag false, or an explicit stock count of 0 (null = unknown, treated as in stock). */
export function isOutOfStock(inStockFlag, stockCount) {
  if (!inStockFlag) return true;
  return stockCount === 0 || stockCount === "0";
}


// Shared with the read path so previously imported sentinel prices disappear too.
export const PLACEHOLDER_PRICES = [8888, 9999, 88888, 99999];

export function isPlaceholderPrice(price) {
  return PLACEHOLDER_PRICES.includes(price);
}
