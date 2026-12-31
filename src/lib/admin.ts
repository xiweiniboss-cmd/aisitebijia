import "server-only";
import { collectorKind } from "../../scripts/lib/collectors.mjs";
import { canonicalCatalog, classifyOffer } from "./catalog";
import { freshnessFields } from "./freshness";
import { getSupabaseServerClient } from "./supabase";
import type { CollectionMethod, CollectorKind, OfferInput, RawOffer, Source } from "./types";
import { normalizeStatus, parseTags, slugify, stableId } from "./utils";

export async function upsertSource(input: {
  id?: string | null;
  name: string;
  entryUrl: string;
  baseUrl?: string | null;
  collectionMethod?: CollectionMethod;
  collectorKind?: CollectorKind | null;
  enabled?: boolean;
  notes?: string | null;
}): Promise<Source> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法保存来源。");

  const source: Source = {
    id: input.id || slugify(input.name || input.entryUrl),
    name: input.name,
    baseUrl: input.baseUrl || deriveBaseUrl(input.entryUrl),
    entryUrl: input.entryUrl,
    collectionMethod: input.collectionMethod || "manual",
    collectorKind: input.collectorKind ?? null,
    enabled: input.enabled ?? true,
    notes: input.notes || null,
    updatedAt: new Date().toISOString(),
  };

  const row: Record<string, unknown> = {
    id: source.id,
    name: source.name,
    base_url: source.baseUrl,
    entry_url: source.entryUrl,
    collection_method: source.collectionMethod,
    enabled: source.enabled,
    notes: source.notes,
    updated_at: source.updatedAt,
  };
  if (input.collectorKind !== undefined) row.collector_kind = source.collectorKind;

  const { error } = await supabase.from("sources").upsert(row);

  if (error) throw error;
  return source;
}

export async function updateSourceState(input: {
  id: string;
  enabled?: boolean;
  collectionMethod?: CollectionMethod;
  collectorKind?: CollectorKind | null;
  notes?: string | null;
}): Promise<Source> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法更新来源。");

  const row: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (typeof input.enabled === "boolean") row.enabled = input.enabled;
  if (input.collectionMethod) row.collection_method = input.collectionMethod;
  if (input.collectorKind !== undefined) row.collector_kind = input.collectorKind || null;
  if (input.notes !== undefined) row.notes = input.notes;

  const { data, error } = await supabase
    .from("sources")
    .update(row)
    .eq("id", input.id)
    .select("*")
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("来源不存在。");
  return mapSourceRow(data);
}

export async function deleteSource(input: {
  id: string;
  deleteOffers?: boolean;
}): Promise<{ deletedOfferCount: number }> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法删除来源。");

  let deletedOfferCount = 0;
  if (input.deleteOffers) {
    const { count, error: offerError } = await supabase
      .from("raw_offers")
      .delete({ count: "exact" })
      .eq("source_id", input.id);
    if (offerError) throw offerError;
    deletedOfferCount = count || 0;
  }

  const { error } = await supabase.from("sources").delete().eq("id", input.id);
  if (error) throw error;

  return { deletedOfferCount };
}

function buildRawOffer(input: OfferInput, sourceId: string, method: CollectionMethod): RawOffer {
  const now = new Date().toISOString();
  const tags = parseTags(input.tags || "");
  const status = normalizeStatus(input.status || "");
  const trustFields = freshnessFields({ method, status, verifiedAt: now });
  const canonical = classifyOffer(input.sourceTitle, { tags });
  return {
    id: rawOfferInputId(input),
    sourceId,
    sourceName: input.sourceName,
    sourceStoreName: input.sourceStoreName || input.sourceName,
    sourceTitle: input.sourceTitle,
    price: input.price ?? null,
    currency: input.currency || "CNY",
    status,
    url: input.url,
    tags,
    stockCount: input.stockCount ?? null,
    hidden: false,
    canonicalProductId: canonical.id,
    categorySlug: canonical.platform,
    capturedAt: now,
    sourceUpdatedAt: now,
    lastSeenAt: now,
    verifiedAt: now,
    expiresAt: trustFields.expires_at,
    sourcePriority: trustFields.source_priority,
    confidence: trustFields.confidence,
    effectiveStatus: trustFields.effective_status,
    freshnessStatus: trustFields.freshness_status,
  };
}

export async function upsertRawOffer(input: OfferInput): Promise<RawOffer> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法保存报价。");

  await ensureCanonicalProducts(supabase);

  const sourceId = input.sourceId || slugify(input.sourceName || input.sourceUrl);
  const source = await upsertSource({
    id: sourceId,
    name: input.sourceName,
    entryUrl: input.sourceUrl,
    collectionMethod: "manual",
    notes: "由后台调试补录或采集助手自动创建。",
  });

  const offer = buildRawOffer(input, sourceId || source.id, "manual");
  const { error } = await supabase.from("raw_offers").upsert(toRawOfferRow(offer));
  if (error) throw error;

  return offer;
}

export async function upsertRawOffers(
  offers: OfferInput[],
  options: { collectionMethod?: CollectionMethod } = {},
): Promise<number> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法保存报价。");

  await ensureCanonicalProducts(supabase);

  const rows = [];
  const collectionMethod = options.collectionMethod || "browser";

  // One upsert per distinct source, not per offer: keeps Supabase calls (Workers subrequests) low.
  const sourceCache = new Map<string, Promise<Source>>();

  for (const offer of offers) {
    const sourceKey = [offer.sourceId, offer.sourceName, offer.sourceUrl].join("|");
    let sourcePromise = sourceCache.get(sourceKey);
    if (!sourcePromise) {
      sourcePromise = upsertSource({
        id: offer.sourceId,
        name: offer.sourceName,
        entryUrl: offer.sourceUrl,
        collectionMethod,
        notes: collectionMethod === "http" ? "由自动价格采集脚本维护。" : "由半自动浏览器采集助手创建。",
      });
      sourceCache.set(sourceKey, sourcePromise);
    }
    const source = await sourcePromise;
    rows.push(toRawOfferRow(buildRawOffer(offer, source.id, collectionMethod)));
  }

  if (!rows.length) return 0;

  const { error } = await supabase.from("raw_offers").upsert(rows);
  if (error) throw error;

  return rows.length;
}

export async function ensureCanonicalProducts(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  updatedAt?: string,
) {
  const { error } = await supabase.from("canonical_products").upsert(
    canonicalCatalog.map((product) => ({
      id: product.id,
      slug: product.slug,
      display_name: product.displayName,
      platform: product.platform,
      product_type: product.productType,
      spec: product.spec,
      summary: product.summary,
      aliases: product.aliases,
      is_active: true,
      updated_at: updatedAt ?? new Date().toISOString(),
    })),
  );

  if (error) throw error;
}

export function rawOfferInputId(offer: Pick<OfferInput, "sourceName" | "sourceStoreName" | "sourceTitle" | "url">): string {
  return stableId(offer.sourceName, offer.sourceStoreName, offer.sourceTitle, offer.url);
}

export async function recordSourceCollectionResult(input: {
  sourceId: string;
  status: "success" | "partial" | "failed";
  checkedAt: string;
  message?: string | null;
  seenOfferIds?: string[];
  fullSnapshot?: boolean;
}) {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法记录来源采集状态。");

  const { data: existing } = await supabase
    .from("sources")
    .select("consecutive_failures,last_success_at")
    .eq("id", input.sourceId)
    .maybeSingle();

  // Skip failure if another channel succeeded recently (within 1 hour)
  if (input.status === "failed" && existing?.last_success_at) {
    const ageMs = Date.now() - new Date(existing.last_success_at).getTime();
    if (ageMs < 60 * 60 * 1000) return;
  }

  const previousFailures = Number(existing?.consecutive_failures || 0);
  const consecutiveFailures = input.status === "failed" ? previousFailures + 1 : 0;
  const healthStatus =
    input.status === "success"
      ? "healthy"
      : input.status === "partial"
        ? "partial"
        : consecutiveFailures >= 3
          ? "failing"
          : "retrying";

  const { error: sourceError } = await supabase
    .from("sources")
    .update({
      health_status: healthStatus,
      last_checked_at: input.checkedAt,
      last_success_at: input.status === "failed" ? existing?.last_success_at || null : input.checkedAt,
      consecutive_failures: consecutiveFailures,
      last_error: input.status === "failed" ? input.message || "采集失败，等待重试。" : null,
      updated_at: input.checkedAt,
    })
    .eq("id", input.sourceId);

  if (sourceError) throw sourceError;

  if (input.status === "failed") {
    await recordOfferCollectionFailure(input.sourceId, input.checkedAt, input.message || null, consecutiveFailures);
    return;
  }

  await clearOfferCollectionFailure(input.sourceId);

  if (input.status === "success" && input.fullSnapshot && input.seenOfferIds?.length) {
    await hideMissingOffersAsDelisted(input.sourceId, input.seenOfferIds, input.checkedAt);
  }
}

async function recordOfferCollectionFailure(
  sourceId: string,
  failedAt: string,
  message: string | null,
  consecutiveFailures: number,
) {
  const supabase = getSupabaseServerClient();
  if (!supabase) return;

  const failureReason = message || "本次采集失败，旧报价暂不更新。";
  const { error: markError } = await supabase
    .from("raw_offers")
    .update({
      last_failed_at: failedAt,
      failure_reason: failureReason,
      updated_at: failedAt,
    })
    .eq("source_id", sourceId);

  if (markError) throw markError;

  const staleBefore = new Date(new Date(failedAt).getTime() - 24 * 60 * 60 * 1000).toISOString();
  if (consecutiveFailures < 3) return;

  const { error: expireError } = await supabase
    .from("raw_offers")
    .update({
      effective_status: "unavailable",
      freshness_status: "expired",
      last_failed_at: failedAt,
      failure_reason: `连续采集失败 ${consecutiveFailures} 次：${failureReason}`,
      updated_at: failedAt,
    })
    .eq("source_id", sourceId)
    .or(`verified_at.is.null,verified_at.lt.${staleBefore}`);

  if (expireError) throw expireError;
}

async function clearOfferCollectionFailure(sourceId: string) {
  const supabase = getSupabaseServerClient();
  if (!supabase) return;

  const { error } = await supabase
    .from("raw_offers")
    .update({
      last_failed_at: null,
      failure_reason: null,
    })
    .eq("source_id", sourceId);

  if (error) throw error;
}

async function hideMissingOffersAsDelisted(sourceId: string, seenOfferIds: string[], checkedAt: string) {
  const supabase = getSupabaseServerClient();
  if (!supabase) return;

  const seen = new Set(seenOfferIds);
  const { data, error } = await supabase
    .from("raw_offers")
    .select("id")
    .eq("source_id", sourceId)
    .eq("hidden", false);

  if (error) throw error;

  const missingIds = (data || [])
    .map((row) => String(row.id))
    .filter((id) => !seen.has(id));

  for (const ids of chunks(missingIds, 100)) {
    const { error: updateError } = await supabase
      .from("raw_offers")
      .update({
        hidden: true,
        hidden_reason: "gone",
        status: "out_of_stock",
        source_status: "out_of_stock",
        effective_status: "unavailable",
        freshness_status: "fresh",
        verified_at: checkedAt,
        last_failed_at: null,
        failure_reason: "完整采集未再返回该商品，疑似已下架；如源站后续重新返回会自动恢复展示。",
        updated_at: checkedAt,
      })
      .eq("source_id", sourceId)
      .eq("hidden", false)
      .in("id", ids);

    if (updateError) throw updateError;
  }
}

export function chunks<T>(items: T[], size: number): T[][] {
  const output: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    output.push(items.slice(index, index + size));
  }
  return output;
}

function toRawOfferRow(offer: RawOffer) {
  return {
    id: offer.id,
    source_id: offer.sourceId,
    source_name: offer.sourceName,
    source_store_name: offer.sourceStoreName,
    source_title: offer.sourceTitle,
    price: offer.price,
    currency: offer.currency,
    status: offer.status,
    url: offer.url,
    tags: offer.tags,
    stock_count: offer.stockCount,
    hidden: offer.hidden ?? false,
    ...(!offer.hidden ? { hidden_reason: null } : {}),
    canonical_product_id: offer.canonicalProductId,
    category_slug: offer.categorySlug,
    captured_at: offer.capturedAt,
    source_updated_at: offer.sourceUpdatedAt,
    last_seen_at: offer.lastSeenAt || offer.capturedAt,
    verified_at: offer.verifiedAt,
    expires_at: offer.expiresAt,
    source_priority: offer.sourcePriority,
    confidence: offer.confidence,
    source_status: offer.status,
    effective_status: offer.effectiveStatus,
    freshness_status: offer.freshnessStatus,
    last_failed_at: offer.lastFailedAt,
    failure_reason: offer.failureReason,
    updated_at: new Date().toISOString(),
  };
}

export function deriveBaseUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export function mapSourceRow(row: Record<string, unknown>, reader: "dashboard" | "admin" = "admin"): Source {
  return {
    id: String(row.id),
    name: String(row.name || ""),
    baseUrl: row.base_url ? String(row.base_url) : null,
    entryUrl: String(row.entry_url || row.base_url || ""),
    collectionMethod: String(row.collection_method || (reader === "dashboard" ? "manual" : "http")) as CollectionMethod,
    // Dashboard reads use strict matching. Admin edits historically trim the stored kind.
    collectorKind: reader === "dashboard" ? collectorKind(row.collector_kind) : normalizeCollectorKind(row.collector_kind),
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

export function normalizeCollectorKind(value: unknown): CollectorKind | null {
  return typeof value === "string" ? collectorKind(value.trim()) : null;
}
