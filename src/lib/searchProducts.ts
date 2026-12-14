import { getCanonicalProduct } from "./catalog";
import type { ExplorerProductSummary } from "./types";

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}

export function searchTerms(query: string) {
  return [...new Set(normalize(query).split(" ").filter(Boolean))];
}

export function searchProducts(products: ExplorerProductSummary[], query: string) {
  const terms = searchTerms(query);
  const phrase = terms.join(" ");
  const isProductName = terms.length > 1 && products.some((product) => normalize(product.displayName).includes(phrase));
  const matches = [];

  for (const product of products) {
    const name = normalize(product.displayName);
    const slug = normalize(product.slug);
    // Imported products can carry an older copy of the catalog aliases.
    const canonical = getCanonicalProduct(product.id);
    const aliases = canonical.id === product.id ? canonical.aliases : [];
    const brands = normalize([product.platform, ...product.aliases, ...aliases].join(" "));
    const details = normalize([product.productType, product.spec, product.summary].join(" "));
    let offers: string | undefined;

    function scoreTerm(term: string) {
      // "pro" is a tier, not the beginning of "product" in the fallback slug.
      const slugMatch = term === "pro" ? slug.split("-").includes(term) : slug.includes(term);
      if (name.startsWith(term) || (slugMatch && slug.startsWith(term))) return 5;
      if (name.includes(term) || slugMatch) return 4;
      if (brands.includes(term)) return 3;
      if (details.includes(term)) return 2;
      offers ??= normalize(product.offerSearchText);
      if (offers.includes(term)) return 1;
      return 0;
    }

    const scores = terms.map((term) =>
      term === "gpt" || term === "chatgpt" ? Math.max(scoreTerm("gpt"), scoreTerm("chatgpt")) : scoreTerm(term),
    );
    if (scores.includes(0)) continue;
    // This field combines unrelated shops and titles. Don't assemble a product
    // name from scattered words when the product itself matched no terms.
    if (isProductName && scores.every((score) => score === 1) && !offers?.includes(phrase)) continue;
    // Every term needs a product match to qualify for the combobox.
    matches.push({ product, offerOnly: scores.includes(1), score: scores.reduce((sum, n) => sum + n, 0) });
  }

  return matches.sort((a, b) =>
    Number(a.offerOnly) - Number(b.offerOnly) ||
    b.score - a.score ||
    Number(b.product.inStockCount > 0) - Number(a.product.inStockCount > 0) ||
    (a.product.lowestPrice ?? Infinity) - (b.product.lowestPrice ?? Infinity) ||
    b.product.offerCount - a.product.offerCount,
  );
}
