import { listSubmissions } from "@/lib/submissions";
import { isAdminRequest, unauthorized } from "@/lib/admin-session";

export async function GET(request: Request) {
  if (!await isAdminRequest(request)) return unauthorized();
  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "pending";
    if (status !== "pending" && status !== "approved" && status !== "rejected") {
      return Response.json({ ok: false, message: "提交状态无效。" }, { status: 400 });
    }
    const submissions = await listSubmissions(status);
    return Response.json({ ok: true, submissions }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json(
      { ok: false, message: error instanceof Error ? error.message : "读取失败。" },
      { status: 500 },
    );
  }
}
