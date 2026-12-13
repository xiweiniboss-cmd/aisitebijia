import type { RawOffer } from "@/lib/types";

// Imported records may carry the former site name as their aggregator label.
function sourceName(offer: RawOffer) {
  return offer.sourceId === "priceai-cc-snapshot" ? "外部报价快照" : offer.sourceName;
}

export function sourceLabel(offer: RawOffer) {
  return offer.sourceStoreName || sourceName(offer) || "未记录渠道";
}

export function sourceSecondaryLabel(offer: RawOffer) {
  const name = sourceName(offer);
  return name && name !== sourceLabel(offer) ? name : null;
}
