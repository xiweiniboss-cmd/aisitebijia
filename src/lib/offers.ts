import { isPlaceholderPrice } from "../../scripts/lib/offer-rules.mjs";
import type { RawOffer } from "./types";

export const platformOptions = [
  "ChatGPT",
  "Claude",
  "Gemini",
  "Grok",
  "API/CDK",
  "邮箱",
  "接码",
  "其他",
] as const;

export const productTypeOptions = [
  "订阅/会员",
  "成品账号",
  "邮箱/账号",
  "API额度",
  "接码/验证",
  "虚拟卡",
  "工具账号",
  "辅助服务",
  "礼品卡",
  "其他",
] as const;

export function productTypeLabel(type: string) {
  if (type === "会员充值") return "订阅/会员";
  if (type === "成品号") return "成品账号";
  return type;
}

export function offerTimestamp(offer: RawOffer) {
  return offer.verifiedAt || offer.lastSeenAt || offer.capturedAt || offer.sourceUpdatedAt;
}

export function inPriceRange(price: number | null, min?: number | null, max?: number | null) {
  if (min == null && max == null) return true;
  if (price === null) return false;
  if (min != null && price < min) return false;
  if (max != null && price > max) return false;
  return true;
}

function isListable(offer: RawOffer): boolean {
  if (!hasUsablePrice(offer) || !offer.url) return false;
  if (offer.effectiveStatus === "stale" || offer.effectiveStatus === "failed") return false;
  if (offer.freshnessStatus === "expired" || offer.freshnessStatus === "failed") return false;
  return !isExpired(offer.expiresAt);
}

export function isAvailable(offer: RawOffer): boolean {
  return offer.status !== "out_of_stock" && offer.effectiveStatus !== "unavailable" && isListable(offer);
}

/**
 * A valid offer the source marks out of stock: shown only in the collapsed 缺货 section, never in the main list,
 * lowest price or in-stock stats. Expired / stale / failed or unusable rows are invalid, not out of stock.
 */
export function isOutOfStockListing(offer: RawOffer): boolean {
  return !offer.hidden && offer.status === "out_of_stock" && isListable(offer);
}

function isExpired(value: string | null | undefined): boolean {
  if (!value) return false;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp <= Date.now();
}

export function hasUsablePrice(offer: RawOffer): offer is RawOffer & { price: number } {
  return typeof offer.price === "number" && Number.isFinite(offer.price) && !isPlaceholderPrice(offer.price);
}

export function collectOfferFlags(offer: RawOffer): string[] {
  const flags = new Set<string>();

  if (!isAvailable(offer)) flags.add("缺货");
  if (offer.tags.some((tag) => tag.includes("无质保"))) flags.add("无质保");

  return Array.from(flags);
}
