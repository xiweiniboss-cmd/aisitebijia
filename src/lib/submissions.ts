import "server-only";
import { deriveBaseUrl, mapSourceRow, normalizeCollectorKind, updateSourceState, upsertRawOffers, upsertSource } from "./admin";
import { getSupabaseServerClient } from "./supabase";
import type { ChannelSubmission, CollectionMethod, CollectorKind, OfferInput, Source, SubmissionStatus } from "./types";
import { normalizeStatus, numberValue, stableId, stringValue } from "./utils";

type SubmissionProbeResult = {
  sourceId?: string;
  sourceName?: string;
  sourceUrl?: string;
  baseUrl?: string;
  kind?: string | null;
  status?: string;
  offerCount?: number;
  offers?: Array<Record<string, unknown>>;
  ms?: number;
  message?: string;
  finishedAt?: string;
};

function mapSubmissionRow(row: Record<string, unknown>): ChannelSubmission {
  return {
    id: String(row.id),
    url: String(row.url || ""),
    name: row.name ? String(row.name) : null,
    contact: row.contact ? String(row.contact) : null,
    notes: row.notes ? String(row.notes) : null,
    parsedTitle: row.parsed_title ? String(row.parsed_title) : null,
    parsedMeta:
      row.parsed_meta && typeof row.parsed_meta === "object" && !Array.isArray(row.parsed_meta)
        ? (row.parsed_meta as Record<string, unknown>)
        : {},
    status: String(row.status || "pending") as SubmissionStatus,
    reviewerNote: row.reviewer_note ? String(row.reviewer_note) : null,
    approvedSourceId: row.approved_source_id ? String(row.approved_source_id) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
  };
}

function isRuntimeCollectionIssue(message: string): boolean {
  const text = message.toLowerCase();
  return (
    text.includes("验证") ||
    text.includes("风控") ||
    text.includes("captcha") ||
    text.includes("challenge") ||
    text.includes("waf") ||
    text.includes("安全")
  );
}

export async function listSubmissions(status: SubmissionStatus = "pending"): Promise<ChannelSubmission[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("channel_submissions")
    .select("*")
    .eq("status", status)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data || []).map(mapSubmissionRow);
}

export async function readPendingSubmission(id: string) {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置。");

  const { data: row, error } = await supabase
    .from("channel_submissions")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!row) throw new Error("提交记录不存在。");
  if (row.status !== "pending") throw new Error("该提交已被处理。");

  const submission = mapSubmissionRow(row);
  return { supabase, submission };
}

export async function recordSubmissionProbeResult(
  id: string,
  result: SubmissionProbeResult,
): Promise<ChannelSubmission> {
  const { submission } = await readPendingSubmission(id);
  const checkedAt = new Date().toISOString();
  const success = result.status === "success" && Number(result.offerCount || 0) > 0;
  const collectorKind = normalizeCollectorKind(result.kind) || normalizeCollectorKind(submission.parsedMeta.suggested_collector_kind);
  const runtimeIssue = !success && isRuntimeCollectionIssue(result.message || "");
  const knownCollector = collectorKind && collectorKind !== "browser" && collectorKind !== "unsupported";
  const supportStatus = success ? "probe_success" : knownCollector ? "known_collector_probe_failed" : "needs_collector";
  const supportReason = success
    ? `试采集成功，识别到 ${Number(result.offerCount || 0)} 条报价。`
    : runtimeIssue && knownCollector
      ? `已识别 ${collectorKind} 采集器，但本次运行触发验证或风控；可先确认解析器入库，后续云端和本地采集脚本都会继续尝试。`
      : result.message || "当前采集器暂不支持，需要加入采集器待办后补解析脚本。";
  const nextMeta = {
    ...submission.parsedMeta,
    probe_result: result,
    probe_checked_at: checkedAt,
    suggested_collector_kind: collectorKind || submission.parsedMeta.suggested_collector_kind,
    review_stage: success ? "ready_to_approve" : knownCollector ? "known_collector_probe_failed" : "needs_collector_review",
    support_status: supportStatus,
    support_reason: supportReason,
  };

  return updatePendingSubmission(id, { parsed_meta: nextMeta });
}

export async function markSubmissionCollectorTodo(id: string, note?: string | null): Promise<ChannelSubmission> {
  const { submission } = await readPendingSubmission(id);
  const todoAt = new Date().toISOString();
  const reason = note?.trim() || "当前没有可用自动采集器，需要补解析脚本后重新试采集。";
  const nextMeta = {
    ...submission.parsedMeta,
    review_stage: "collector_todo",
    collector_todo_at: todoAt,
    collector_todo_reason: reason,
    support_status: "needs_collector",
    support_reason: reason,
  };

  return updatePendingSubmission(id, { parsed_meta: nextMeta, reviewer_note: reason });
}

export async function approveSubmission(
  id: string,
  overrides: {
    name?: string | null;
    collectionMethod?: CollectionMethod;
    collectorKind?: CollectorKind | null;
  } = {},
): Promise<{ submission: ChannelSubmission; source: Source; importedOfferCount: number; matchedExistingSource: boolean }> {
  const { supabase, submission } = await readPendingSubmission(id);
  const canonicalSourceUrl = stringValue(submission.parsedMeta.canonical_source_url) || submission.url;
  const baseUrl = deriveBaseUrl(canonicalSourceUrl);
  const suggestedMethod = getSuggestedCollectionMethod(submission.parsedMeta);
  const suggestedCollectorKind = normalizeCollectorKind(submission.parsedMeta.suggested_collector_kind);
  const selectedCollectorKind = overrides.collectorKind || suggestedCollectorKind;
  const suggestedId = stringValue(submission.parsedMeta.suggested_source_id);
  const existingSource = suggestedId ? await getSourceById(suggestedId) : null;
  const fallbackName =
    overrides.name?.trim() ||
    submission.name ||
    stringValue(submission.parsedMeta.suggested_source_name) ||
    submission.parsedTitle ||
    (baseUrl ? new URL(baseUrl).host : submission.url);

  let source =
    existingSource ||
    await upsertSource({
      id: suggestedId,
      name: fallbackName,
      entryUrl: canonicalSourceUrl,
      baseUrl,
      collectionMethod: overrides.collectionMethod || suggestedMethod || "http",
      collectorKind: selectedCollectorKind,
      enabled: true,
      notes: submission.notes ? `用户提交：${submission.notes}` : "由用户提交渠道入口审核通过。",
    });

  if (existingSource && selectedCollectorKind) {
    source = await updateSourceState({
      id: existingSource.id,
      collectorKind: selectedCollectorKind || existingSource.collectorKind || null,
    });
  }

  const importedOffers = getProbeOffersForImport(submission.parsedMeta, source, canonicalSourceUrl);
  const hasRunnableCollector =
    selectedCollectorKind &&
    selectedCollectorKind !== "auto" &&
    selectedCollectorKind !== "browser" &&
    selectedCollectorKind !== "unsupported";
  if (!existingSource && !importedOffers.length && !hasRunnableCollector) {
    throw new Error("请先试采集成功；或手动指定一个已支持采集器后再通过。");
  }

  const importedOfferCount = importedOffers.length
    ? await upsertRawOffers(importedOffers, { collectionMethod: source.collectionMethod === "manual" ? "http" : source.collectionMethod })
    : 0;

  const reviewedAt = new Date().toISOString();
  if (importedOfferCount) {
    const { error: logError } = await supabase.from("crawl_runs").insert({
      id: stableId(source.name, submission.url, reviewedAt),
      source_id: source.id,
      source_name: source.name,
      mode: source.collectionMethod === "manual" ? "http" : source.collectionMethod,
      status: "success",
      started_at: reviewedAt,
      finished_at: reviewedAt,
      success_count: importedOfferCount,
      failure_count: 0,
      message: `审核通过时从试采集结果入库 ${importedOfferCount} 条报价。`,
      details: {
        review_action: "submission_approve",
        submission_id: submission.id,
        matched_existing_source: Boolean(existingSource),
        collector: selectedCollectorKind || null,
      },
    });
    if (logError) throw logError;
  }

  const nextMeta = {
    ...submission.parsedMeta,
    review_stage: "approved",
    approved_at: reviewedAt,
    approved_source_id: source.id,
    approved_offer_count: importedOfferCount,
    matched_existing_source: Boolean(existingSource),
    approved_collector_kind: selectedCollectorKind || null,
    approved_source_url: canonicalSourceUrl,
  };
  const { data: updated, error: updateError } = await supabase
    .from("channel_submissions")
    .update({
      status: "approved",
      approved_source_id: source.id,
      parsed_meta: nextMeta,
      reviewed_at: reviewedAt,
    })
    .eq("id", id)
    .select("*")
    .maybeSingle();
  if (updateError) throw updateError;

  return {
    submission: updated ? mapSubmissionRow(updated) : { ...submission, status: "approved", approvedSourceId: source.id, reviewedAt },
    source,
    importedOfferCount,
    matchedExistingSource: Boolean(existingSource),
  };
}

export async function rejectSubmission(id: string, note?: string | null): Promise<ChannelSubmission> {
  return updatePendingSubmission(id, {
    status: "rejected",
    reviewer_note: note?.trim() || null,
    reviewed_at: new Date().toISOString(),
  });
}

async function updatePendingSubmission(id: string, changes: Record<string, unknown>) {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置。");

  const { data, error } = await supabase
    .from("channel_submissions")
    .update(changes)
    .eq("id", id)
    .eq("status", "pending")
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("提交记录不存在或已被处理。");

  return mapSubmissionRow(data);
}

async function getSourceById(id: string): Promise<Source | null> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("sources")
    .select("id,name,base_url,entry_url,collection_method,collector_kind,enabled,notes,updated_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data ? mapSourceRow(data) : null;
}

function getProbeOffersForImport(
  meta: Record<string, unknown>,
  source: Source,
  fallbackUrl: string,
): OfferInput[] {
  const probe = getStoredProbeResult(meta);
  if (!probe || probe.status !== "success" || !Array.isArray(probe.offers)) return [];

  const offers: OfferInput[] = [];
  for (const offer of probe.offers) {
    const sourceTitle = stringValue(offer.sourceTitle) || stringValue(offer.title);
    const url = stringValue(offer.url) || fallbackUrl;
    if (!sourceTitle || !url) continue;

    offers.push({
      sourceId: source.id,
      sourceName: source.name,
      sourceUrl: source.entryUrl || fallbackUrl,
      sourceStoreName: stringValue(offer.sourceStoreName) || source.name,
      sourceTitle,
      price: numberValue(offer.price),
      currency: stringValue(offer.currency) || "CNY",
      status: normalizeStatus(stringValue(offer.status)),
      url,
      tags: Array.isArray(offer.tags) ? offer.tags.map(String).filter(Boolean) : [],
      stockCount: numberValue(offer.stockCount),
    });
  }

  return offers;
}

function getStoredProbeResult(meta: Record<string, unknown>): SubmissionProbeResult | null {
  const value = meta.probe_result;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as SubmissionProbeResult)
    : null;
}

function getSuggestedCollectionMethod(meta: Record<string, unknown>): CollectionMethod | null {
  const value = typeof meta.suggested_collection_method === "string" ? meta.suggested_collection_method : "";
  return value === "public_json" || value === "browser" || value === "http" || value === "manual"
    ? value
    : null;
}
