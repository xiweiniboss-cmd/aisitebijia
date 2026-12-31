import { z } from "zod";
import { createSubmission, SubmissionError } from "@/lib/create-submission";

const MAX_BATCH_SIZE = 10;
const BATCH_RATE_LIMIT_PER_HOUR = 30;

const schema = z.object({
  url: z.string().url().max(2048).optional().nullable(),
  urls: z.array(z.string().url().max(2048)).max(MAX_BATCH_SIZE).optional(),
  name: z.string().trim().max(200).optional().nullable(),
  contact: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  website: z.string().max(200).optional().nullable(),
});

function getClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return request.headers.get("x-real-ip");
}

function uniqueUrls(payload: z.infer<typeof schema>): string[] {
  const urls = payload.urls?.length ? payload.urls : payload.url ? [payload.url] : [];
  return Array.from(new Set(urls.map((url) => url.trim()).filter(Boolean)));
}

export async function POST(request: Request) {
  const result = schema.safeParse(await request.json().catch(() => null));
  if (!result.success) {
    return Response.json({ ok: false, message: "提交内容格式不正确，请检查链接。" }, { status: 400 });
  }
  const payload = result.data;
  if (payload.website) return Response.json({ ok: true });

  const urls = uniqueUrls(payload);
  if (!urls.length) {
    return Response.json({ ok: false, message: "请至少提交一个链接。" }, { status: 400 });
  }

  const submitterIp = getClientIp(request);
  const results = [];
  let firstErrorStatus = 500;

  for (const url of urls) {
    try {
      const submission = await createSubmission({
        url,
        name: payload.name ?? null,
        contact: payload.contact ?? null,
        notes: payload.notes ?? null,
        submitterIp,
        rateLimitPerHour: urls.length > 1 ? BATCH_RATE_LIMIT_PER_HOUR : undefined,
      });
      results.push({ url, ok: true, id: submission.id });
    } catch (error) {
      const known = error instanceof SubmissionError;
      if (!known) console.error("[submissions] failed", error);
      if (!results.length) firstErrorStatus = known ? error.status : 500;
      results.push({ url, ok: false, message: known ? error.message : "提交失败，请稍后再试。" });
    }
  }

  const accepted = results.filter((item) => item.ok).length;
  const summary = { accepted, failed: results.length - accepted, total: results.length };
  if (!accepted) {
    return Response.json({ ok: false, message: results[0].message, results, summary }, { status: firstErrorStatus });
  }
  return Response.json({ ok: true, results, summary });
}
