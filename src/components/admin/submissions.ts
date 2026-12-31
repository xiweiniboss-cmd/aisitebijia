import { type ChannelSubmission, type CollectionMethod, type CollectorKind, type OfferStatus } from "@/lib/types";
import { numberValue, stringMeta } from "@/lib/utils";
import { collectorKind } from "../../../scripts/lib/collectors.mjs";
import { safeDomain } from "./sources";

type ProbeOffer = {
  sourceStoreName?: string | null;
  sourceTitle: string;
  price: number | null;
  currency: string;
  status: OfferStatus;
  url: string;
  tags?: string[];
  stockCount?: number | null;
};

export type ProbeResult = {
  sourceId?: string;
  sourceName?: string;
  sourceUrl?: string;
  baseUrl?: string;
  kind: string | null;
  status: "success" | "empty" | "failed" | "unsupported";
  offerCount: number;
  offers: ProbeOffer[];
  ms?: number;
  message?: string;
  finishedAt?: string;
};

export function filterSubmissions(items: ChannelSubmission[], query: string) {
  if (!query.trim()) return items;
  const term = query.trim().toLowerCase();
  return items.filter((item) =>
    [item.name, item.parsedTitle, item.url].some((value) => value?.toLowerCase().includes(term)),
  );
}

export function collectionMethodMeta(meta: Record<string, unknown>, key: string): CollectionMethod | null {
  const value = stringMeta(meta, key);
  if (value === "public_json" || value === "browser" || value === "http" || value === "manual") return value;
  return null;
}

export function collectorKindMeta(meta: Record<string, unknown>, key: string): CollectorKind | null {
  return collectorKind(stringMeta(meta, key));
}

export function omitKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}

export function isAlreadyHandled(message: unknown): boolean {
  return typeof message === "string" && (message.includes("已被处理") || message.includes("不存在"));
}

export function replaceSubmission(items: ChannelSubmission[], next: ChannelSubmission): ChannelSubmission[] {
  let replaced = false;
  const updated = items.map((item) => {
    if (item.id !== next.id) return item;
    replaced = true;
    return next;
  });
  return replaced ? updated : [next, ...items];
}

export function isCollectorTodo(submission: ChannelSubmission): boolean {
  return stringMeta(submission.parsedMeta || {}, "review_stage") === "collector_todo";
}

export function buildCollectorContext(submission: ChannelSubmission): string {
  const meta = submission.parsedMeta || {};
  const probe = probeResultFromMeta(meta);
  const domain = stringMeta(meta, "domain") || safeDomain(submission.url) || "";
  const reason =
    stringMeta(meta, "collector_todo_reason") ||
    stringMeta(meta, "support_reason") ||
    probe?.message ||
    "当前没有可用自动采集器，需要补解析脚本后重新试采集。";

  return [
    "请为 可乐AI比价 新增采集器支持：",
    `- 来源 URL：${submission.url}`,
    `- 域名：${domain}`,
    `- 失败原因：${reason}`,
    `- 当前识别类型：${stringMeta(meta, "suggested_collector_kind") || probe?.kind || "unsupported"}`,
    `- 推荐渠道名：${stringMeta(meta, "suggested_source_name") || submission.name || submission.parsedTitle || domain}`,
    `- 页面样例：${submission.url}`,
    "- 期望输出字段：sourceTitle, price, status, url, stockCount",
    `- 验证方式：npm run collect:prices -- --source ${stringMeta(meta, "suggested_source_id") || domain || "<source-id>"}`,
  ].join("\n");
}

export function suggestedSourceIdForSubmission(submission: ChannelSubmission): string | null {
  return stringMeta(submission.parsedMeta || {}, "suggested_source_id");
}

export function probeResultFromMeta(meta: Record<string, unknown>): ProbeResult | null {
  const value = meta.probe_result;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const status = stringMeta(record, "status");
  if (status !== "success" && status !== "empty" && status !== "failed" && status !== "unsupported") return null;
  return {
    sourceId: stringMeta(record, "sourceId") || undefined,
    sourceName: stringMeta(record, "sourceName") || undefined,
    sourceUrl: stringMeta(record, "sourceUrl") || undefined,
    baseUrl: stringMeta(record, "baseUrl") || undefined,
    kind: stringMeta(record, "kind"),
    status,
    offerCount: numberValue(record.offerCount) || 0,
    offers: Array.isArray(record.offers)
      ? record.offers.map(mapProbeOffer).filter((o): o is ProbeOffer => Boolean(o))
      : [],
    ms: numberValue(record.ms) || undefined,
    message: stringMeta(record, "message") || undefined,
    finishedAt: stringMeta(record, "finishedAt") || undefined,
  };
}

function mapProbeOffer(value: unknown): ProbeOffer | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const sourceTitle = stringMeta(record, "sourceTitle");
  const url = stringMeta(record, "url");
  if (!sourceTitle || !url) return null;
  return {
    sourceStoreName: stringMeta(record, "sourceStoreName"),
    sourceTitle,
    price: numberValue(record.price),
    currency: stringMeta(record, "currency") || "CNY",
    status: offerStatusMeta(record, "status"),
    url,
    tags: Array.isArray(record.tags) ? record.tags.map(String).filter(Boolean) : [],
    stockCount: numberValue(record.stockCount),
  };
}

function offerStatusMeta(meta: Record<string, unknown>, key: string): OfferStatus {
  const value = stringMeta(meta, key);
  return value === "out_of_stock" ? "out_of_stock" : "in_stock";
}
