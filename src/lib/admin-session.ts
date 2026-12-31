import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const cookieName = "aisitebijia-admin";
const lifetimeSeconds = 8 * 60 * 60;

function signature(expires: string, password: string) {
  return createHmac("sha256", password).update(`aisitebijia-admin:v1:${expires}`).digest("base64url");
}

export function sessionResponse(password: string | null) {
  const expires = String(Date.now() + lifetimeSeconds * 1000);
  const value = password ? `${expires}.${signature(expires, password)}` : "";
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return Response.json({ ok: true }, {
    headers: {
      "Cache-Control": "private, no-store",
      "Set-Cookie": `${cookieName}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${password ? lifetimeSeconds : 0}${secure}`,
    },
  });
}

export async function hasAdminSession() {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return false;
  const value = (await cookies()).get(cookieName)?.value;
  if (!value) return false;
  const parts = /^(\d{13})\.([\w-]{43})$/.exec(value);
  if (!parts || Number(parts[1]) <= Date.now()) return false;
  return timingSafeEqual(Buffer.from(parts[2]), Buffer.from(signature(parts[1], password)));
}

// Browser requests must explicitly opt into cookie authentication. Keep the
// password/Bearer interfaces for existing collection scripts.
export async function hasConsoleSession(request: Request) {
  return request.headers.get("x-admin-client") === "console" && hasAdminSession();
}

export async function isAdminRequest(request: Request, allowCron = false) {
  const authorization = request.headers.get("authorization");
  const credential = request.headers.get("x-admin-password") ||
    (authorization?.startsWith("Bearer ") ? authorization.slice(7) : null);
  if (credential) {
    return credential === process.env.ADMIN_PASSWORD || (allowCron && credential === process.env.CRON_SECRET);
  }
  return hasConsoleSession(request);
}

export function unauthorized() {
  return Response.json({ ok: false, message: "未授权，请重新登录。" }, { status: 401 });
}
