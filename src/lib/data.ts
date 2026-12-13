import "server-only";

import { listSubmissions } from "./admin";
import { buildProductGroups, canonicalCatalog, getOfferPriceMeta, isAvailable, isOutOfStockListing, resolveOfferProduct } from "./catalog";
import { IMPORT_SOURCE_IDS, NOT_IMPORTED_FILTER } from "./import-sources";
import { isSupabaseConfigured } from "./env";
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

export async function getDashboardData(): Promise<DashboardData> {
  return readDashboardData();
}

async function readDashboardData(): Promise<DashboardData> {
  const supabase = getSupabaseServerClient();

  if (!supabase) {
    return buildDashboard(seedRawOffers, seedSources, canonicalCatalog, false);
  }

  try {
    const [sourcesResult, offerRows, productsResult, importedStats] = await Promise.all([
      supabase.from("sources").select("*").order("name"),
      listVisibleRawOfferRows(),
      supabase.from("canonical_products").select("*").eq("is_active", true),
      listImportedProductStats(),
    ]);

    if (sourcesResult.error || productsResult.error) {
      throw sourcesResult.error || productsResult.error;
    }

    const sources = (sourcesResult.data || []).map(mapSource);
    const offers = offerRows.map(mapRawOffer);
    const products = (productsResult.data || []).map(mapCanonicalProduct);

    return buildDashboard(offers, sources, products.length ? products : canonicalCatalog, true, importedStats);
  } catch (error) {
    console.warn("Falling back to seed data because Supabase read failed:", error);
    return buildDashboard(seedRawOffers, seedSources, canonicalCatalog, isSupabaseConfigured());
  }
}

async function listVisibleRawOfferRows(): Promise<Record<string, unknown>[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];

  const rows: Record<string, unknown>[] = [];

  for (let from = 0; ; from += SUPABASE_PAGE_SIZE) {
    const to = from + SUPABASE_PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("raw_offers")
      .select("*")
      .eq("hidden", false)
      .or(NOT_IMPORTED_FILTER)
      .order("captured_at", { ascending: false })
      .range(from, to);

    if (error) throw error;

    rows.push(...(data || []));
    if (!data || data.length < SUPABASE_PAGE_SIZE) break;
  }

  return rows;
}

async function listImportedProductStats(): Promise<ImportedProductStat[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("imported_product_stats", {
    p_source_ids: IMPORT_SOURCE_IDS,
  });

  if (error) {
    console.warn("imported_product_stats failed; imported offers hidden from summaries:", error);
    return [];
  }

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

      group = {
        ...product,
        offers: [],
        offerCount: 0,
        inStockCount: 0,
        outOfStockCount: 0,
        lowestPrice: null,
        lowestPriceLabel: "暂无有货价",
        lowestPriceTone: "muted",
        lowestOffer: null,
        latestSeenAt: null,
        anomalyFlags: [],
      };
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

  return groups.sort((a, b) => {
    const stockDelta = Number(b.inStockCount > 0) - Number(a.inStockCount > 0);
    if (stockDelta !== 0) return stockDelta;

    return (a.lowestPrice ?? Number.MAX_SAFE_INTEGER) - (b.lowestPrice ?? Number.MAX_SAFE_INTEGER);
  });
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
    supabase
      .from("raw_offers")
      .select("*", { count: "exact" })
      .in("source_id", IMPORT_SOURCE_IDS)
      .eq("hidden", false),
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
  if (error) {
    console.warn("Imported offer query failed:", error);
    return { rows: [], total: 0 };
  }

  const productById = new Map(products.map((product) => [product.id, product]));
  const fallback = productById.get("other-product") || products[0];
  const rows = (data || []).map((row) => {
    const offer = mapRawOffer(row);
    return { offer, product: (offer.canonicalProductId && productById.get(offer.canonicalProductId)) || fallback };
  });

  return { rows, total: count ?? rows.length };
}

export async function getExplorerData(): Promise<ExplorerData> {
  const dashboard = await readDashboardData();

  return {
    generatedAt: dashboard.generatedAt,
    configured: dashboard.configured,
    products: dashboard.products.map(toExplorerProductSummary),
    sources: dashboard.sources,
    // Main-list offers only (in stock); out-of-stock ones are counted per product in outOfStockCount.
    offerTotal: dashboard.products.reduce((sum, product) => sum + product.offerCount, 0),
  };
}

export async function getAdminSummary(): Promise<AdminSummary> {
  const dashboard = await getDashboardData();
  const supabase = getSupabaseServerClient();

  if (!supabase) {
    return {
      ...dashboard,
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

  if (error) {
    return {
      ...dashboard,
      crawlRuns: [],
      pendingSubmissions,
    };
  }

  return {
    ...dashboard,
    crawlRuns: (data || []).map(mapCrawlRun),
    pendingSubmissions,
  };
}

export async function getProductGroup(id: string) {
  const dashboard = await getDashboardData();
  return dashboard.products.find((product) => product.id === id || product.slug === id) || null;
}

export async function getPublicProductGroup(id: string) {
  const dashboard = await readDashboardData();
  return dashboard.products.find((product) => product.id === id || product.slug === id) || null;
}

export async function getPublicProductSummary(id: string) {
  const product = await getPublicProductGroup(id);
  return product ? toExplorerProductSummary(product) : null;
}

export async function listPublicProductOffers(id: string, stock: string | null = null) {
  const section = stockSectionOf(stock);
  const supabase = getSupabaseServerClient();

  if (supabase) {
    try {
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

      const collectedQuery = supabase
        .from("raw_offers")
        .select("*")
        .eq("hidden", false)
        .eq("canonical_product_id", product.id)
        .or(NOT_IMPORTED_FILTER)
        .order("price", { ascending: true, nullsFirst: false })
        .limit(PUBLIC_OFFER_LIMIT);
      const importedQuery = applyImportedStockSection(
        supabase
          .from("raw_offers")
          .select("*", { count: "exact" })
          .in("source_id", IMPORT_SOURCE_IDS)
          .eq("hidden", false)
          .eq("canonical_product_id", product.id),
        section,
      )
        .order("price", { ascending: true, nullsFirst: false })
        .limit(IMPORTED_PRODUCT_OFFER_LIMIT);

      const [
        { data: offerRows, error: offerError },
        { data: importedRows, error: importedError, count: importedCount },
      ] = await Promise.all([collectedQuery, importedQuery]);
      if (offerError) throw offerError;
      if (importedError) console.warn("Imported product offers query failed:", importedError);

      const collected = (offerRows || [])
        .map(mapRawOffer)
        .filter((offer) => resolveOfferProduct(offer, products.length ? products : canonicalCatalog).id === product.id)
        .filter((offer) => (section === "out_of_stock" ? isOutOfStockListing(offer) : isAvailable(offer)));
      // Imported offers carry their category from the snapshot; trust canonical_product_id.
      const imported = importedError ? [] : (importedRows || []).map(mapRawOffer);
      const offers = [...collected, ...imported].sort(comparePublicOffers);

      return {
        offers,
        total: collected.length + (importedError ? 0 : importedCount ?? imported.length),
        section,
        generatedAt: new Date().toISOString(),
      };
    } catch (error) {
      console.warn("Falling back to cached product offers because Supabase read failed:", error);
    }
  }

  const product = await getPublicProductGroup(id);
  const offers = (product?.offers ?? []).filter(
    (offer) => product && resolveOfferProduct(offer, canonicalCatalog).id === product.id && section === "available",
  );

  return {
    offers,
    total: offers.length,
    section,
    generatedAt: new Date().toISOString(),
  };
}

export async function listPublicOffers(filters: OfferListFilters = {}) {
  const dashboard = await readDashboardData();
  const products = dashboard.products.map(toExplorerProductSummary);
  const normalizedQuery = (filters.query || "").trim().toLowerCase();
  const limit = Math.min(Math.max(filters.limit || PUBLIC_OFFER_LIMIT, 1), PUBLIC_OFFER_LIMIT);

  const importedPromise = queryImportedOffers(filters, products, limit);

  let rows = dashboard.rawOffers
    .filter((offer) => !offer.hidden)
    .map((offer) => {
      const product = resolveExplorerProduct(offer, products);
      return { offer, product };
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
      if (filters.stock === "out_of_stock" ? !isOutOfStockListing(offer) : !isOfferAvailableForPublicList(offer)) return false;
      if (offer.price === null && (filters.minPrice != null || filters.maxPrice != null)) return false;
      if (offer.price !== null && filters.minPrice !== null && filters.minPrice !== undefined && offer.price < filters.minPrice) return false;
      if (offer.price !== null && filters.maxPrice !== null && filters.maxPrice !== undefined && offer.price > filters.maxPrice) return false;

      return true;
    });

  rows = rows.sort((a, b) => {
    if (filters.sort === "updated") {
      return (offerTimestamp(b.offer) || "").localeCompare(offerTimestamp(a.offer) || "");
    }

    if (filters.sort === "channels") {
      return sourceLabel(a.offer).localeCompare(sourceLabel(b.offer), "zh-CN");
    }

    if (filters.sort === "price") {
      return (a.offer.price ?? Number.MAX_SAFE_INTEGER) - (b.offer.price ?? Number.MAX_SAFE_INTEGER);
    }

    return comparePublicOffers(a.offer, b.offer);
  });

  const imported = await importedPromise;
  const total = rows.length + imported.total;

  if (imported.rows.length) {
    rows = [...rows, ...imported.rows].sort((a, b) => {
      if (filters.sort === "updated") {
        return (offerTimestamp(b.offer) || "").localeCompare(offerTimestamp(a.offer) || "");
      }
      if (filters.sort === "channels") {
        return sourceLabel(a.offer).localeCompare(sourceLabel(b.offer), "zh-CN");
      }
      if (filters.sort === "price") {
        return (a.offer.price ?? Number.MAX_SAFE_INTEGER) - (b.offer.price ?? Number.MAX_SAFE_INTEGER);
      }
      return comparePublicOffers(a.offer, b.offer);
    });
  }

  return {
    rows: rows.slice(0, limit),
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
    importedOfferCount: importedStats.reduce((sum, stat) => sum + stat.offerCount, 0),
  };
}

function toExplorerProductSummary(product: DashboardData["products"][number]): ExplorerProductSummary {
  return {
    id: product.id,
    slug: product.slug,
    displayName: product.displayName,
    platform: product.platform,
    productType: product.productType,
    spec: product.spec,
    summary: product.summary,
    aliases: product.aliases,
    updatedAt: product.updatedAt,
    offerCount: product.offerCount,
    inStockCount: product.inStockCount,
    outOfStockCount: product.outOfStockCount,
    lowestPrice: product.lowestPrice,
    lowestPriceLabel: product.lowestPriceLabel,
    lowestPriceTone: product.lowestPriceTone,
    lowestOffer: product.lowestOffer,
    latestSeenAt: product.latestSeenAt,
    anomalyFlags: product.anomalyFlags,
    offerSearchText: buildOfferSearchText(product.offers),
  };
}

function buildOfferSearchText(offers: RawOffer[]): string {
  const parts = new Set<string>();

  for (const offer of offers) {
    if (parts.size >= 24) break;
    [offer.sourceTitle, offer.sourceName, offer.sourceStoreName || ""]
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

function isOfferAvailableForPublicList(offer: RawOffer): boolean {
  if (offer.status === "out_of_stock") return false;
  if (typeof offer.price !== "number" || !Number.isFinite(offer.price)) return false;
  if (!offer.url) return false;
  if (offer.effectiveStatus && ["unavailable", "stale", "failed"].includes(offer.effectiveStatus)) return false;
  if (offer.freshnessStatus && ["expired", "failed"].includes(offer.freshnessStatus)) return false;
  if (offer.expiresAt) {
    const timestamp = new Date(offer.expiresAt).getTime();
    if (Number.isFinite(timestamp) && timestamp <= Date.now()) return false;
  }

  return true;
}

function comparePublicOffers(a: RawOffer, b: RawOffer): number {
  const availableDelta = Number(isOfferAvailableForPublicList(b)) - Number(isOfferAvailableForPublicList(a));
  if (availableDelta !== 0) return availableDelta;

  const priceDelta = (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER);
  if (priceDelta !== 0) return priceDelta;

  return (offerTimestamp(b) || "").localeCompare(offerTimestamp(a) || "");
}

function offerTimestamp(offer: RawOffer): string | null | undefined {
  return offer.verifiedAt || offer.lastSeenAt || offer.capturedAt || offer.sourceUpdatedAt;
}

function sourceLabel(offer: RawOffer): string {
  return offer.sourceStoreName || offer.sourceName || "未记录渠道";
}

export function mapSource(row: Record<string, unknown>): Source {
  return {
    id: String(row.id),
    name: String(row.name || ""),
    baseUrl: row.base_url ? String(row.base_url) : null,
    entryUrl: String(row.entry_url || row.base_url || ""),
    collectionMethod: String(row.collection_method || "manual") as Source["collectionMethod"],
    collectorKind: normalizeCollectorKind(row.collector_kind),
    enabled: Boolean(row.enabled),
    notes: row.notes ? String(row.notes) : null,
    healthStatus: row.health_status ? String(row.health_status) as Source["healthStatus"] : null,
    lastCheckedAt: row.last_checked_at ? String(row.last_checked_at) : null,
    lastSuccessAt: row.last_success_at ? String(row.last_success_at) : null,
    consecutiveFailures:
      row.consecutive_failures === null || row.consecutive_failures === undefined
        ? null
        : Number(row.consecutive_failures),
    lastError: row.last_error ? String(row.last_error) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function normalizeCollectorKind(value: unknown): Source["collectorKind"] {
  if (
    value === "auto" ||
    value === "kami" ||
    value === "dujiao" ||
    value === "shopApi" ||
    value === "xiaoheiwan" ||
    value === "opensoraHtml" ||
    value === "makerichHtml" ||
    value === "beibeiHtml" ||
    value === "browser" ||
    value === "unsupported"
  ) {
    return value;
  }
  return null;
}

export function mapRawOffer(row: Record<string, unknown>): RawOffer {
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

export function mapCanonicalProduct(row: Record<string, unknown>): CanonicalProduct {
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
