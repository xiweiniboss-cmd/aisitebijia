import type { ExplorerProductSummary } from "@/lib/types";

export function cardData(product: ExplorerProductSummary) {
  const { id, displayName, platform, productType, lowestPrice, inStockCount, offerCount, latestSeenAt } = product;
  return { id, displayName, platform, productType, lowestPrice, inStockCount, offerCount, latestSeenAt, currency: product.lowestOffer?.currency };
}
