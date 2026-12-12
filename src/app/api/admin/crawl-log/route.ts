import { getAdminPasswordFromRequest } from "@/lib/admin";
import { crawlLogSchema, recordCrawlLog } from "@/lib/crawl-log";
import { requireAdminOrCronPassword } from "@/lib/env";
import { z } from "zod";

export async function POST(request: Request) {
  try {
    requireAdminOrCronPassword(getAdminPasswordFromRequest(request));
    const payload = crawlLogSchema.parse(await request.json());
    return Response.json(await recordCrawlLog(payload));
  } catch (error) {
    return Response.json(
      { ok: false, message: error instanceof Error ? error.message : "记录采集结果失败。" },
      { status: error instanceof z.ZodError ? 400 : 500 },
    );
  }
}
