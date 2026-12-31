import { recordCrawlLog } from "@/lib/crawl-log";
import { isAdminRequest, unauthorized } from "@/lib/admin-session";
import { z } from "zod";

export async function POST(request: Request) {
  if (!await isAdminRequest(request, true)) return unauthorized();
  try {
    const payload = await request.json().catch(() => null);
    return Response.json(await recordCrawlLog(payload));
  } catch (error) {
    return Response.json(
      { ok: false, message: error instanceof Error ? error.message : "记录采集结果失败。" },
      { status: error instanceof z.ZodError ? 400 : 500 },
    );
  }
}
