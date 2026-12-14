import { z } from "zod";
import { probeSource } from "../../../../../../scripts/collect-prices.mjs";
import { recordSubmissionProbeResult } from "@/lib/admin";
import { reviewAction } from "@/lib/admin-action";
import { getSupabaseServerClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  id: z.string().min(1),
});

export const POST = reviewAction(schema, "试采集失败。", async (payload) => {
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error("Supabase 尚未配置。");

  const { data: submission, error } = await supabase
    .from("channel_submissions")
    .select("id,url,name,parsed_title,parsed_meta,status")
    .eq("id", payload.id)
    .maybeSingle();

  if (error) throw error;
  if (!submission) throw new Error("提交记录不存在。");
  if (submission.status !== "pending") throw new Error("该提交已被处理。");

  const meta = asRecord(submission.parsed_meta);
  const sourceUrl = stringMeta(meta, "canonical_source_url") || submission.url;
  const result = await probeSource({
    sourceId: stringMeta(meta, "suggested_source_id") || undefined,
    sourceName:
      submission.name ||
      stringMeta(meta, "suggested_source_name") ||
      submission.parsed_title ||
      undefined,
    sourceUrl,
    baseUrl: stringMeta(meta, "base_url") || undefined,
    collectorKind: stringMeta(meta, "suggested_collector_kind") || undefined,
    rawOffers: [{ url: submission.url }],
    limit: 12,
  });
  const updated = await recordSubmissionProbeResult(payload.id, result);

  return { result, submission: updated };
});

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringMeta(meta: Record<string, unknown>, key: string): string | null {
  const value = meta[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
