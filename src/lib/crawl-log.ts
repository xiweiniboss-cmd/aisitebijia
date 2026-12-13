import {
  rawOfferInputId,
  recordSourceCollectionResult,
  upsertRawOffers,
  upsertSource,
} from "@/lib/admin";
import { classifyOffer } from "@/lib/catalog";
import { getSupabaseServerClient } from "@/lib/supabase";
import { stableId } from "@/lib/utils";
import { z } from "zod";
import { invalidReason } from "../../scripts/lib/offer-rules.mjs";

export const offerSchema = z.object({
  sourceId: z.string().min(1).optional(),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url(),
  sourceStoreName: z.string().optional(),
  sourceTitle: z.string().min(1),
  price: z.number().nonnegative().nullable().optional(),
  currency: z.string().optional(),
  status: z.enum(["in_stock", "low_stock", "out_of_stock", "unknown"]).optional(),
  url: z.string().url(),
  tags: z.array(z.string()).optional(),
  stockCount: z.number().int().nullable().optional(),
});

export const crawlLogSchema = z.object({
  sourceId: z.string().min(1).optional(),
  sourceName: z.string().min(1),
  sourceUrl: z.string().url(),
  mode: z.enum(["browser", "http", "manual"]).default("browser"),
  status: z.enum(["success", "partial", "failed"]).default("success"),
  message: z.string().optional(),
  offers: z.array(offerSchema).default([]),
  details: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Persist one collector result (source upsert, raw offers, source health, crawl_runs row).
 * Shared by POST /api/admin/crawl-log and the in-Worker cron collector, so the cron job
 * never has to fetch its own public URL (Workers cannot reliably call themselves over workers.dev).
 */
export async function recordCrawlLog(input: unknown): Promise<{ ok: true; successCount: number }> {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置，无法保存采集结果。");

  const payload = crawlLogSchema.parse(input);
  const startedAt = new Date().toISOString();
  const source = await upsertSource({
    id: payload.sourceId,
    name: payload.sourceName,
    entryUrl: payload.sourceUrl,
    collectionMethod: payload.mode,
    collectorKind: collectorKindFromDetails(payload.details),
    notes: "由采集日志自动维护。",
  });
  const offers = payload.offers
    // Invalid offers (no URL, 补差价, placeholder/bait price, ...) are never stored; out-of-stock ones are, for the 缺货 section.
    .filter((offer) => !invalidReason({
      url: offer.url,
      title: offer.sourceTitle,
      price: offer.price ?? null,
      productId: classifyOffer(offer.sourceTitle, { tags: offer.tags }).id,
    }))
    .map((offer) => ({
    ...offer,
    sourceId: offer.sourceId || payload.sourceId || source.id,
    // An explicit stock count of 0 means out of stock even if the shop page still says in stock.
    status: offer.stockCount === 0 ? ("out_of_stock" as const) : offer.status,
  }));
  const successCount = await upsertRawOffers(offers, { collectionMethod: payload.mode });
  const finishedAt = new Date().toISOString();
  const seenOfferIds = offers.map(rawOfferInputId);

  await recordSourceCollectionResult({
    sourceId: source.id,
    status: payload.status,
    checkedAt: finishedAt,
    message: payload.message || null,
    seenOfferIds,
    fullSnapshot: payload.status === "success",
  });

  const { error } = await supabase.from("crawl_runs").insert({
    id: stableId(payload.sourceName, payload.sourceUrl, startedAt),
    source_id: source.id,
    source_name: payload.sourceName,
    mode: payload.mode,
    status: payload.status,
    started_at: startedAt,
    finished_at: finishedAt,
    success_count: successCount,
    failure_count: Math.max(0, payload.offers.length - successCount),
    message: payload.message || `采集到 ${successCount} 条报价。`,
    details: payload.details || {},
  });

  if (error) throw error;

  return { ok: true, successCount };
}

function collectorKindFromDetails(details: Record<string, unknown> | undefined) {
  const value = details?.collector;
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
