import type { RawOffer } from "@/lib/types";

export function sourceLabel(offer: RawOffer) {
  return offer.sourceStoreName || offer.sourceName || "未记录渠道";
}

export function sourceSecondaryLabel(offer: RawOffer) {
  const name = offer.sourceName;
  return name && name !== sourceLabel(offer) ? name : null;
}
