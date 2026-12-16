import "server-only";

import { listSubmissions, mapSourceRow } from "./admin";
import {
  buildProductGroups, canonicalCatalog, compareGroups, compareOffers,
  emptyProductGroup, getCanonicalProduct, getOfferPriceMeta, resolveOfferProduct,
} from "./catalog";
import { inPriceRange, isAvailable, isOutOfStockListing, offerTimestamp } from "./offers";
import { PLACEHOLDER_PRICES } from "../../scripts/lib/offer-rules.mjs";
import { IMPORT_SOURCE_IDS, isImportedSourceId, NOT_IMPORTED_FILTER } from "./import-sources";
import { EXPLORER_KEY, EXPLORER_TTL_SECONDS, explorerKV } from "./explorer-kv";
import { readPublicData } from "./last-good";
import { seedRawOffers, seedSources } from "./sample-data";
import { getSupabaseServerClient } from "./supabase";
import type {
  AdminSummary,
  CanonicalProduct,
  CrawlRun,
  DashboardData,
  ExplorerData,
  ExplorerProductSummary,
  ProductGroup,
  RawOffer,
  Source,
} from "./types";

const PUBLIC_OFFER_LIMIT = 1200;
const SUPABASE_PAGE_SIZE = 1000;
// Snapshot imports hold tens of thousands of rows; cap how many one request returns.
const IMPORTED_PRODUCT_OFFER_LIMIT = 500;

// Read the small public Top 5 feed in a single scan. Only the much larger
// AI价网 archive needs bulk RPC counts and separate per-product queries.
const priceAiSource = "priceai-cc-snapshot";
const bulkSources = IMPORT_SOURCE_IDS.filter(id => id !== priceAiSource);

// Split imports into two disjoint sets BEFORE any product filter or limit.
// Fetch possible overrides with collected rows, and leave the bulk in Postgres.
// This is only a coarse PostgREST prefilter. catalog.ts decides the actual tier.
const reviewTitle = [
  "office|notion|专用|kyc|代认证|代过|门户验证",
  "试用|体验号|体验卡|白嫖|免费|free[[:space:]]+trial|[0零][[:space:]]*元|资格",
  "随机包|绑卡|不带[[:space:]]*pro|ulrta|ultra|gemini|google[[:space:]]*ai",
  "5.*20|20.*5|500|25[[:space:]]*[x×]|50[[:space:]]*[x×]|[x×][[:space:]]*25|[x×][[:space:]]*50|gpt[[:space:]-]*go",
].join("|");
// Aisou's direct collector and PriceAI link to the same items via different URL formats.
const aisouPattern = "*aisou.pro/*";
const reviewFilter = [
  `source_id.eq.${priceAiSource}`,
  `url.ilike.${aisouPattern}`,
  `source_title.imatch.${reviewTitle}`,
  "and(canonical_product_id.in.(gemini-plus,gemini-ultra),source_title.imatch.pro)",
  `price.in.(${PLACEHOLDER_PRICES.join(",")})`,
].join(",");

function remainingImports(count?: "exact") {
  return getSupabaseServerClient()!
    .from("raw_offers")
    .select("*", { count })
    .in("source_id", bulkSources)
    .eq("hidden", false)
    .not("url", "ilike", aisouPattern)
    .not("source_title", "imatch", reviewTitle)
    .or("canonical_product_id.not.in.(gemini-plus,gemini-ultra),source_title.not.imatch.pro")
    .not("price", "in", `(${PLACEHOLDER_PRICES.join(",")})`);
}

type ImportedProductStat = {
  productId: string;
  offerCount: number;
  inStockCount: number;
  outOfStockCount: number;
  latestSeenAt: string | null;
  lowestOffer: RawOffer | null;
};

export type StockSection = "available" | "out_of_stock";

/**
 * PostgREST filters for imported (snapshot) rows. "available" = the main list (in stock, unexpired, usable price/url);
 * "out_of_stock" = the 缺货 section (valid rows the source marks out of stock). Anything else is invalid and never listed.
 */
function applyImportedStockSection<T extends {
  eq: (c: string, v: string) => T;
  neq: (c: string, v: string) => T;
  not: (c: string, op: string, v: unknown) => T;
  or: (f: string) => T;
}>(query: T, section: StockSection): T {
  let next = query
    .not("price", "is", null)
    .not("url", "is", null)
    .not("freshness_status", "in", "(expired,failed)")
    .or("expires_at.is.null,expires_at.gt." + new Date().toISOString());
  next = section === "out_of_stock"
    ? next.eq("status", "out_of_stock").not("effective_status", "in", "(stale,failed)")
    : next.neq("status", "out_of_stock").not("effective_status", "in", "(unavailable,stale,failed)");
  return next;
}

function stockSectionOf(stock: string | null | undefined): StockSection {
  return stock === "out_of_stock" ? "out_of_stock" : "available";
}

type OfferListFilters = {
  platform?: string | null;
  productType?: string | null;
  stock?: string | null;
  query?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  sort?: string | null;
  limit?: number;
};

async function readDashboardData(scope: "admin" | "public"): Promise<DashboardData> {
  const supabase = getSupabaseServerClient();

  if (!supabase) {
    return buildDashboard(seedRawOffers, seedSources, canonicalCatalog, false);
  }

  const [sourcesResult, offerRows, productsResult, importedStats] = await Promise.all([
    scope === "admin" ? supabase.from("sources").select("*").order("name") : { data: [], error: null },
    listVisibleRawOfferRows(scope === "admin"),
    supabase.from("canonical_products").select("*").eq("is_active", true),
    listImportedProductStats(),
  ]);

  if (sourcesResult.error || productsResult.error) {
    throw sourcesResult.error || productsResult.error;
  }

  const sources = (sourcesResult.data || []).map((row) => mapSourceRow(row, "dashboard"));
  const offers = offerRows.map(mapRawOffer);
  const products = (productsResult.data || []).map(mapCanonicalProduct);

  const remaining = await subtractReviewedImports(importedStats, offers);
  for (const offer of offers) {
    if (scope === "public" || isImportedSourceId(offer.sourceId)) applyReviewedTier(offer);
  }
  const dashboard = buildDashboard(mergeStorefrontLinks(offers), sources, products.length ? products : canonicalCatalog, true, remaining);
  if (scope === "admin") dashboard.rawOffers = offers.filter((offer) => !isImportedSourceId(offer.sourceId));
  return dashboard;
}

// Compare timestamps across BOTH stock states before filtering, so a stale
// "available" listing cannot override a more recent "out of stock" (or vice versa).
function mergeStorefrontLinks(offers: RawOffer[]) {
  const result: RawOffer[] = [];
  const items = new Map<string, RawOffer>();
  const time = (offer: RawOffer) => Date.parse(offerTimestamp(offer) || "") || 0;
  // One feed is upserted at once, but hiding withdrawn links takes a separate
  // transaction. Never display old and new generations together during a sync.
  let generation = 0;
  for (const offer of offers) {
    if (offer.sourceId === priceAiSource && offer.capturedAt) {
      generation = Math.max(generation, Date.parse(offer.capturedAt) || 0);
    }
  }
  for (const offer of offers) {
    if (offer.sourceId === priceAiSource && generation && Date.parse(offer.capturedAt || "") !== generation) continue;
    const item = /^https?:\/\/(?:www\.)?aisou\.pro\/(?:item\/|\?commodity=)(\d+)\/?(?:[?#&].*)?$/i.exec(offer.url)?.[1];
    if (!item) {
      result.push(offer);
      continue;
    }
    if (!isAvailable(offer) && !isOutOfStockListing(offer)) continue;
    const previous = items.get(item);
    if (!previous || time(offer) > time(previous) ||
      (time(offer) === time(previous) && offer.sourceId === priceAiSource)) {
      items.set(item, offer);
    }
  }
  return result.concat([...items.values()]);
}

// Keep public offer metadata consistent with its resolved group, without writing back.
function applyReviewedTier(offer: RawOffer) {
  const product = resolveOfferProduct(offer);
  offer.canonicalProductId = product.id;
  offer.categorySlug = product.platform;
  return offer;
}

async function listVisibleRawOfferRows(includeExpiredLocal = false): Promise<Record<string, unknown>[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];

  const rows: Record<string, unknown>[] = [];

  // Seek past the primary key instead of evaluating the title regex again
  // for all preceding pages. Use the same expiry cutoff for the entire scan.
  const cutoff = new Date().toISOString();
  let cursor: string | undefined;
  for (;;) {
    const query = supabase
      .from("raw_offers")
      .select("*")
      .eq("hidden", false)
      .or(`${NOT_IMPORTED_FILTER},and(or(${reviewFilter}),price.not.is.null,url.not.is.null,` +
        `freshness_status.not.in.(expired,failed),or(expires_at.is.null,expires_at.gt.${cutoff}),` +
        "or(status.eq.out_of_stock,effective_status.not.in.(unavailable,stale,failed)))")
      .order("id")
      .limit(SUPABASE_PAGE_SIZE);
    // Discard expired rows before the expensive title checks on public reads.
    // Admin still needs expired non-imported rows for review.
    if (!includeExpiredLocal) query.or("expires_at.is.null,expires_at.gt." + cutoff);
    if (cursor !== undefined) query.gt("id", cursor);
    const { data, error } = await query;

    if (error) throw error;

    rows.push(...(data || []));
    if (!data || data.length < SUPABASE_PAGE_SIZE) break;
    cursor = data[data.length - 1].id;
  }

  return rows;
}

async function listImportedProductStats(): Promise<ImportedProductStat[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("imported_product_stats", {
    p_source_ids: bulkSources,
  });

  if (error) throw error;

  return ((data || []) as Record<string, unknown>[]).map((row) => ({
    productId: String(row.canonical_product_id),
    offerCount: Number(row.offer_count || 0),
    inStockCount: Number(row.in_stock_count || 0),
    outOfStockCount: Number(row.out_of_stock_count || 0),
    latestSeenAt: row.latest_seen_at ? String(row.latest_seen_at) : null,
    lowestOffer:
      row.lowest_offer && typeof row.lowest_offer === "object"
        ? mapRawOffer(row.lowest_offer as Record<string, unknown>)
        : null,
  }));
}

// The RPC includes the reviewed rows under their old ids. Remove their original
// contributions once before buildProductGroups adds them under the resolved ids.
async function subtractReviewedImports(stats: ImportedProductStat[], offers: RawOffer[]) {
  const byId = new Map(stats.map((stat) => [stat.productId, stat]));
  for (const offer of offers) {
    if (!offer.sourceId || !bulkSources.includes(offer.sourceId)) continue;
    const stat = byId.get(offer.canonicalProductId || "");
    if (!stat) continue;
    // Count according to the original RPC even for newly hidden sentinel prices.
    if (offer.status !== "out_of_stock") {
      stat.offerCount--;
      stat.inStockCount--;
      if (stat.lowestOffer?.id === offer.id) stat.lowestOffer = null;
    } else {
      stat.outOfStockCount--;
    }
  }

  await Promise.all(stats.map(async (stat) => {
    if (stat.inStockCount <= 0 || stat.lowestOffer) return;
    const { data, error } = await applyImportedStockSection(
      remainingImports().eq("canonical_product_id", stat.productId), "available",
    ).order("price").order("verified_at", { ascending: false }).limit(1);
    if (error) throw error;
    if (data?.length) stat.lowestOffer = mapRawOffer(data[0]);
  }));
  return stats.filter((stat) => stat.inStockCount > 0 || stat.outOfStockCount > 0);
}

function mergeImportedStats(
  groups: ProductGroup[],
  stats: ImportedProductStat[],
  products: CanonicalProduct[],
): ProductGroup[] {
  if (!stats.length) return groups;

  const byId = new Map(groups.map((group) => [group.id, group]));

  for (const stat of stats) {
    let group = byId.get(stat.productId);

    if (!group) {
      const product =
        products.find((item) => item.id === stat.productId) ||
        canonicalCatalog.find((item) => item.id === stat.productId);
      if (!product) continue;

      group = emptyProductGroup(product);
      byId.set(group.id, group);
      groups.push(group);
    }

    group.offerCount += stat.offerCount;
    group.inStockCount += stat.inStockCount;
    group.outOfStockCount += stat.outOfStockCount;

    const lowest = stat.lowestOffer;
    if (lowest) {
      group.offers.push(lowest);
      if (lowest.price !== null && (group.lowestPrice === null || lowest.price < group.lowestPrice)) {
        const meta = getOfferPriceMeta(lowest);
        group.lowestOffer = lowest;
        group.lowestPrice = lowest.price;
        group.lowestPriceLabel = meta.label;
        group.lowestPriceTone = meta.tone;
      }
    }

    if (stat.latestSeenAt && (!group.latestSeenAt || stat.latestSeenAt > group.latestSeenAt)) {
      group.latestSeenAt = stat.latestSeenAt;
    }
  }

  return groups.sort(compareGroups);
}

function sanitizeSearchTerm(value: string): string {
  return value.replace(/[,()*%\\:"'.]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

async function queryImportedOffers(
  filters: OfferListFilters,
  products: ExplorerProductSummary[],
  limit: number,
): Promise<{ rows: { offer: RawOffer; product: ExplorerProductSummary }[]; total: number }> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return { rows: [], total: 0 };

  const platformFilter = filters.platform && filters.platform !== "全部" ? filters.platform : null;
  const typeFilter = filters.productType && filters.productType !== "全部" ? filters.productType : null;

  let query = applyImportedStockSection(
    remainingImports("exact"),
    stockSectionOf(filters.stock),
  );

  if (platformFilter || typeFilter) {
    const productIds = products
      .filter((product) => (!platformFilter || product.platform === platformFilter) && (!typeFilter || product.productType === typeFilter))
      .map((product) => product.id);
    if (!productIds.length) return { rows: [], total: 0 };
    query = query.in("canonical_product_id", productIds);
  }

  const term = sanitizeSearchTerm(filters.query || "");
  if (term) {
    const lowered = term.toLowerCase();
    const matchedIds = products
      .filter((product) =>
        [product.displayName, product.platform, product.productType, product.spec].join(" ").toLowerCase().includes(lowered),
      )
      .map((product) => product.id);
    const clauses = [`source_title.ilike.*${term}*`, `source_store_name.ilike.*${term}*`];
    if (matchedIds.length) clauses.push(`canonical_product_id.in.(${matchedIds.join(",")})`);
    query = query.or(clauses.join(","));
  }

  if (filters.minPrice !== null && filters.minPrice !== undefined) query = query.gte("price", filters.minPrice);
  if (filters.maxPrice !== null && filters.maxPrice !== undefined) query = query.lte("price", filters.maxPrice);

  if (filters.sort === "updated") {
    query = query.order("source_updated_at", { ascending: false, nullsFirst: false });
  } else if (filters.sort === "channels") {
    query = query.order("source_store_name", { ascending: true });
  } else if (filters.sort === "price") {
    query = query.order("price", { ascending: true, nullsFirst: false });
  } else {
    query = query.order("effective_status", { ascending: true }).order("price", { ascending: true, nullsFirst: false });
  }

  const { data, error, count } = await query.limit(limit);
  if (error) throw error;

  const productById = new Map(products.map((product) => [product.id, product]));
  const fallback = productById.get("other-product") || products[0];
  const rows = (data || []).map((row) => {
    const offer = mapRawOffer(row);
    return { offer, product: (offer.canonicalProductId && productById.get(offer.canonicalProductId)) || fallback };
  });

  return { rows, total: count ?? rows.length };
}

// Only the authenticated sync job writes KV. A failed refresh leaves the
// previous snapshot intact and never extends its lifetime.
export async function publishExplorerSnapshot() {
  const kv = explorerKV.getStore();
  if (!kv) return;
  const data = await readExplorerData();
  if (data.configured) {
    await kv.put(EXPLORER_KEY, JSON.stringify(data), { expirationTtl: EXPLORER_TTL_SECONDS });
  }
}

export function getExplorerData() {
  return readPublicData("explorer", readExplorerData);
}

// The detail page requests its list just after rendering the summary. Keep
// one bounded set of classified rows in this worker for that second request.
// Never reuse these for the admin or for subtracting imports from fresh RPC stats.
const MAX_REVIEWED_ROWS = 15_000;
let recentReviewed: { offers: RawOffer[]; generatedAt: string } | undefined;

async function readExplorerData(): Promise<ExplorerData> {
  const dashboard = await readDashboardData("public");
  recentReviewed = dashboard.configured && dashboard.rawOffers.length <= MAX_REVIEWED_ROWS
    ? { offers: dashboard.rawOffers, generatedAt: dashboard.generatedAt }
    : undefined;

  return {
    generatedAt: dashboard.generatedAt,
    configured: dashboard.configured,
    products: dashboard.products.map((product) => {
      // Imported aliases can be stale. Include the same catalog aliases used by search
      // here so the browser need not download the entire catalog.
      const summary = toExplorerProductSummary(product);
      const canonical = getCanonicalProduct(product.id);
      if (canonical.id === product.id) summary.aliases = [...product.aliases, ...canonical.aliases];
      return summary;
    }),
    // Main-list offers only (in stock); out-of-stock ones are counted per product in outOfStockCount.
    offerTotal: dashboard.products.reduce((sum, product) => sum + product.offerCount, 0),
  };
}

export async function getAdminSummary(): Promise<AdminSummary> {
  const { configured, sources, products, rawOffers } = await readDashboardData("admin");
  // Only counts are rendered. Keep the full products and raw offer rows on the server.
  const offerCountBySource = new Map<string, number>();
  for (const { sourceId } of rawOffers) {
    if (sourceId) offerCountBySource.set(sourceId, (offerCountBySource.get(sourceId) || 0) + 1);
  }
  const summary = { configured, sources, productCount: products.length, offerCount: rawOffers.length, offerCountBySource };
  const supabase = getSupabaseServerClient();

  if (!supabase) {
    return {
      ...summary,
      crawlRuns: [],
      pendingSubmissions: [],
    };
  }

  const [{ data, error }, pendingSubmissions] = await Promise.all([
    supabase
      .from("crawl_runs")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(30),
    listSubmissions("pending").catch(() => []),
  ]);

  return {
    ...summary,
    crawlRuns: error ? [] : (data || []).map(mapCrawlRun),
    pendingSubmissions,
  };
}

export async function getPublicProductSummary(id: string) {
  const data = await getExplorerData();
  if (!data) return null;
  const product = data.products.find((item) => item.id === id || item.slug === id);
  // An older snapshot cannot establish that a product does not exist.
  if (!product && data.stale) return null;
  return { product, configured: data.configured, stale: data.stale };
}

export function listPublicProductOffers(id: string, stock: string | null = null) {
  const section = stockSectionOf(stock);
  return readPublicData(`product:${section}:${id}`, () => readProductOffers(id, section));
}

async function readProductOffers(id: string, section: StockSection) {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    const dashboard = await readDashboardData("public");
    const product = dashboard.products.find((item) => item.id === id || item.slug === id);
    const offers = (product?.offers ?? []).filter(
      (offer) => product && resolveOfferProduct(offer, canonicalCatalog).id === product.id && section === "available",
    );
    return { offers, total: offers.length, section, generatedAt: dashboard.generatedAt };
  }

  const { data: productRows, error: productError } = await supabase
    .from("canonical_products")
    .select("*")
    .eq("is_active", true);
  if (productError) throw productError;

  const products = (productRows || []).map(mapCanonicalProduct);
  const product =
    products.find((item) => item.id === id || item.slug === id) ||
    canonicalCatalog.find((item) => item.id === id || item.slug === id);

  if (!product) {
    return {
      offers: [],
      total: 0,
      section,
      generatedAt: new Date().toISOString(),
    };
  }

  const importedQuery = applyImportedStockSection(
    remainingImports("exact").eq("canonical_product_id", product.id),
    section,
  )
    .order("price", { ascending: true, nullsFirst: false })
    .limit(IMPORTED_PRODUCT_OFFER_LIMIT);

  const recent = recentReviewed && Date.now() - Date.parse(recentReviewed.generatedAt) < 60_000
    ? recentReviewed
    : undefined;
  const reviewed = recent?.offers ?? listVisibleRawOfferRows().then((rows) => mergeStorefrontLinks(rows.map(mapRawOffer).map(applyReviewedTier)));
  const [
    reviewedOffers,
    { data: importedRows, error: importedError, count: importedCount },
  ] = await Promise.all([reviewed, importedQuery]);
  if (importedError) throw importedError;

  const collected = reviewedOffers
    .filter((offer) => resolveOfferProduct(offer, products.length ? products : canonicalCatalog).id === product.id)
    .filter((offer) => (section === "out_of_stock" ? isOutOfStockListing(offer) : isAvailable(offer)));
  // Only rows outside the review set still use the stored product id.
  const imported = (importedRows || []).map(mapRawOffer);
  const offers = [...collected, ...imported].sort(compareOffers).slice(0, PUBLIC_OFFER_LIMIT);

  return {
    offers: offers.map(publicOffer),
    total: collected.length + (importedCount ?? imported.length),
    section,
    generatedAt: recent?.generatedAt ?? new Date().toISOString(),
  };
}

export function listPublicOffers(filters: OfferListFilters = {}) {
  return readPublicData(`offers:${JSON.stringify(filters)}`, () => readOffers(filters));
}

async function readOffers(filters: OfferListFilters) {
  const dashboard = await readDashboardData("public");
  const products = dashboard.products.map(toExplorerProductSummary);
  const normalizedQuery = (filters.query || "").trim().toLowerCase();
  const limit = Math.min(Math.max(filters.limit || PUBLIC_OFFER_LIMIT, 1), PUBLIC_OFFER_LIMIT);

  const importedPromise = queryImportedOffers(filters, products, limit);

  const rows = dashboard.rawOffers
    .filter((offer) => !offer.hidden)
    .map((offer) => {
      const product = resolveExplorerProduct(offer, products);
      return { offer: publicOffer(offer), product };
    })
    .filter(({ offer, product }) => {
      const haystack = [
        offer.sourceTitle,
        offer.sourceName,
        offer.sourceStoreName || "",
        product.displayName,
        product.platform,
        product.productType,
        product.spec,
      ]
        .join(" ")
        .toLowerCase();

      if (normalizedQuery && !haystack.includes(normalizedQuery)) return false;
      if (filters.platform && filters.platform !== "全部" && product.platform !== filters.platform) return false;
      if (filters.productType && filters.productType !== "全部" && product.productType !== filters.productType) return false;
      // Main list = in stock only; stock=out_of_stock shows the valid-but-out-of-stock offers; invalid/stale are never listed.
      if (filters.stock === "out_of_stock" ? !isOutOfStockListing(offer) : !isAvailable(offer)) return false;
      return inPriceRange(offer.price, filters.minPrice, filters.maxPrice);
    });

  const imported = await importedPromise;
  const total = rows.length + imported.total;
  const combined = imported.rows.length ? rows.concat(imported.rows) : rows;
  combined.sort((a, b) => {
    if (filters.sort === "updated") {
      return (offerTimestamp(b.offer) || "").localeCompare(offerTimestamp(a.offer) || "");
    }

    if (filters.sort === "channels") {
      return sourceLabel(a.offer).localeCompare(sourceLabel(b.offer), "zh-CN");
    }

    if (filters.sort === "price") {
      return (a.offer.price ?? Number.MAX_SAFE_INTEGER) - (b.offer.price ?? Number.MAX_SAFE_INTEGER);
    }

    return compareOffers(a.offer, b.offer);
  });

  return {
    rows: combined.slice(0, limit),
    total,
    limited: total > limit,
    generatedAt: dashboard.generatedAt,
  };
}

function buildDashboard(
  offers: RawOffer[],
  sources: Source[],
  products: CanonicalProduct[],
  configured: boolean,
  importedStats: ImportedProductStat[] = [],
): DashboardData {
  return {
    generatedAt: new Date().toISOString(),
    configured,
    products: mergeImportedStats(buildProductGroups(offers, products), importedStats, products),
    sources,
    rawOffers: offers,
  };
}

// Keep feed metadata server-side. Only project after grouping and deduplication,
// since both need the original source id and tier tags.
function publicOffer(offer: RawOffer): RawOffer {
  if (offer.sourceId !== priceAiSource) return offer;
  const store = offer.sourceStoreName?.trim();
  const merchant = store && !/^priceai\b/i.test(store) ? store : null;
  return {
    ...offer,
    id: offer.id.replace(/^import-priceai-/, "quote-"),
    sourceId: null,
    sourceName: merchant || "未记录渠道",
    sourceStoreName: merchant,
    tags: offer.tags.filter(tag => !/^priceai\b/i.test(tag)),
  };
}

function toExplorerProductSummary({ offers, lowestOffer, ...summary }: ProductGroup): ExplorerProductSummary {
  return { ...summary, lowestOffer: lowestOffer && publicOffer(lowestOffer), offerSearchText: buildOfferSearchText(offers) };
}

function buildOfferSearchText(offers: RawOffer[]): string {
  const parts = new Set<string>();

  for (const offer of offers) {
    if (parts.size >= 24) break;
    const { sourceTitle, sourceName, sourceStoreName } = publicOffer(offer);
    [sourceTitle, sourceName, sourceStoreName || ""]
      .filter(Boolean)
      .forEach((value) => parts.add(value));
  }

  return Array.from(parts).join(" ").slice(0, 3000);
}

function resolveExplorerProduct(
  offer: RawOffer,
  products: ExplorerProductSummary[],
): ExplorerProductSummary {
  const classified = resolveOfferProduct(offer, products);
  return products.find((item) => item.id === classified.id) || products.find((item) => item.id === "other-product") || products[0];
}

function sourceLabel(offer: RawOffer): string {
  return offer.sourceStoreName || offer.sourceName || "未记录渠道";
}

function mapRawOffer(row: Record<string, unknown>): RawOffer {
  return {
    id: String(row.id),
    sourceId: row.source_id ? String(row.source_id) : null,
    sourceName: String(row.source_name || ""),
    sourceStoreName: row.source_store_name ? String(row.source_store_name) : null,
    sourceTitle: String(row.source_title || ""),
    price: row.price === null || row.price === undefined ? null : Number(row.price),
    currency: String(row.currency || "CNY"),
    status: String(row.status || "unknown") as RawOffer["status"],
    url: String(row.url || ""),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    stockCount: row.stock_count === null || row.stock_count === undefined ? null : Number(row.stock_count),
    hidden: Boolean(row.hidden),
    canonicalProductId: row.canonical_product_id ? String(row.canonical_product_id) : null,
    categorySlug: row.category_slug ? String(row.category_slug) : null,
    capturedAt: row.captured_at ? String(row.captured_at) : null,
    sourceUpdatedAt: row.source_updated_at ? String(row.source_updated_at) : null,
    lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : null,
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    sourcePriority:
      row.source_priority === null || row.source_priority === undefined
        ? null
        : Number(row.source_priority),
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    effectiveStatus: row.effective_status ? String(row.effective_status) as RawOffer["effectiveStatus"] : null,
    freshnessStatus: row.freshness_status ? String(row.freshness_status) as RawOffer["freshnessStatus"] : null,
    lastFailedAt: row.last_failed_at ? String(row.last_failed_at) : null,
    failureReason: row.failure_reason ? String(row.failure_reason) : null,
  };
}

// Historical database labels describe a combined account/recharge bucket.
const splitTiers = new Set(["chatgpt-plus", "chatgpt-team-business", "chatgpt-pro-5x", "chatgpt-pro-20x", "chatgpt-pro-500",
  "claude-pro-month", "claude-max-5x", "claude-max-20x", "gemini-pro-year", "gemini-ultra", "super-grok", "phone-verification"]);

function mapCanonicalProduct(row: Record<string, unknown>): CanonicalProduct {
  if (splitTiers.has(String(row.id))) return getCanonicalProduct(String(row.id));
  return {
    id: String(row.id),
    slug: String(row.slug || row.id),
    displayName: String(row.display_name || row.slug || row.id),
    platform: String(row.platform || "其他"),
    productType: String(row.product_type || "其他"),
    spec: String(row.spec || ""),
    summary: String(row.summary || ""),
    aliases: Array.isArray(row.aliases) ? row.aliases.map(String) : [],
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapCrawlRun(row: Record<string, unknown>): CrawlRun {
  return {
    id: String(row.id),
    sourceId: row.source_id ? String(row.source_id) : null,
    sourceName: row.source_name ? String(row.source_name) : null,
    mode: String(row.mode || "manual") as CrawlRun["mode"],
    status: String(row.status || "failed") as CrawlRun["status"],
    startedAt: String(row.started_at || new Date().toISOString()),
    finishedAt: row.finished_at ? String(row.finished_at) : null,
    successCount: Number(row.success_count || 0),
    failureCount: Number(row.failure_count || 0),
    message: row.message ? String(row.message) : null,
    details:
      row.details && typeof row.details === "object"
        ? (row.details as Record<string, unknown>)
        : null,
  };
}
