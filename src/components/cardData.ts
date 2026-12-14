import type { ExplorerProductSummary } from "@/lib/types";

const showcaseTiers: Partial<Record<string, string[]>> = {
  ChatGPT: [
    "chatgpt-free-account", "chatgpt-go", "chatgpt-plus", "chatgpt-team-business",
    "chatgpt-pro-5x", "chatgpt-pro-20x", "chatgpt-pro-500",
  ],
  Claude: ["claude-account", "claude-pro-month", "claude-max-5x", "claude-max-20x"],
  Gemini: ["gemini-plus", "gemini-pro-year", "gemini-ultra"],
  Grok: ["grok-account", "grok-plus", "super-grok", "grok-ultra"],
};

export function nextShowcaseTier(current: ExplorerProductSummary, deck: ExplorerProductSummary[]) {
  const tiers = showcaseTiers[current.platform];
  if (!tiers) return;
  const index = tiers.indexOf(current.slug);
  if (index < 0) return;

  for (let offset = 1; offset < tiers.length; offset++) {
    const slug = tiers[(index + offset) % tiers.length];
    const next = deck.find((item) => item.platform === current.platform && item.slug === slug && item.offerCount > 0);
    if (next) return next;
  }
}

export function cardData(product: ExplorerProductSummary) {
  const { id, displayName, platform, productType, lowestPrice, inStockCount, offerCount, latestSeenAt } = product;
  return { id, displayName, platform, productType, lowestPrice, inStockCount, offerCount, latestSeenAt, currency: product.lowestOffer?.currency };
}
