import { platformOptions } from "@/lib/offers";
import type { ExplorerProductSummary } from "@/lib/types";

// Start with one popular product per platform, then include the rest of the catalog.
export function orderShowcase(products: ExplorerProductSummary[]) {
  const byCount = [...products].sort((a, b) => b.offerCount - a.offerCount);
  const plus = byCount.find((item) => item.id === "chatgpt-plus" && item.inStockCount > 0);
  const featured = platformOptions.flatMap((platform) => {
    if (platform === "ChatGPT" && plus) return [plus];
    return byCount.filter((item) => item.platform === platform).slice(0, 1);
  });
  const deck = [...featured, ...byCount.filter((item) => !featured.includes(item))];
  // Keep two different platforms on either side of the first selection.
  if (featured.length >= 3) {
    const [previous] = deck.splice(1, 1);
    deck.push(previous);
  }
  return deck;
}

const showcaseTiers: Partial<Record<string, string[]>> = {
  ChatGPT: [
    "chatgpt-free-account", "chatgpt-go", "chatgpt-plus-trial", "chatgpt-plus-discount", "chatgpt-plus", "chatgpt-plus-year", "chatgpt-team-day", "chatgpt-team-business",
    "chatgpt-pro-5x", "chatgpt-pro-5x-account", "chatgpt-pro-10x", "chatgpt-pro-20x", "chatgpt-pro-20x-account", "chatgpt-pro-500", "chatgpt-pro-500-account",
  ],
  Claude: ["claude-account", "claude-pro-month", "claude-pro-month-account", "claude-team-standard", "claude-team-premium", "claude-max-5x", "claude-max-5x-account", "claude-max-20x", "claude-max-20x-account"],
  Gemini: ["gemini-plus", "gemini-pro-year", "gemini-pro-recharge", "gemini-ultra-5x", "gemini-ultra"],
  Grok: ["grok-account", "grok-plus", "grok-premium", "super-grok", "grok-ultra"],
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
