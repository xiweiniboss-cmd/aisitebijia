import { sessionResponse, unauthorized } from "@/lib/admin-session";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const password = process.env.ADMIN_PASSWORD;
  if (!password || body?.password !== password) {
    return Response.json({ ok: false, message: "后台密码不正确。" }, { status: 401 });
  }
  return sessionResponse(password);
}

export async function DELETE(request: Request) {
  if (request.headers.get("x-admin-client") !== "console") return unauthorized();
  return sessionResponse(null);
}
