import { stringMeta } from "@/lib/utils";
import { z } from "zod";
import { probeSource } from "../../../../../../scripts/collect-prices.mjs";
import { readPendingSubmission, recordSubmissionProbeResult } from "@/lib/submissions";
import { reviewAction } from "@/lib/admin-action";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  id: z.string().min(1),
});

export const POST = reviewAction(schema, "试采集失败。", async (payload) => {
  const { submission } = await readPendingSubmission(payload.id);
  const meta = submission.parsedMeta;
  const sourceUrl = stringMeta(meta, "canonical_source_url") || submission.url;
  const result = await probeSource({
    sourceId: stringMeta(meta, "suggested_source_id") || undefined,
    sourceName:
      submission.name ||
      stringMeta(meta, "suggested_source_name") ||
      submission.parsedTitle ||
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
