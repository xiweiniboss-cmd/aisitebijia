import { z } from "zod";
import { isAdminRequest, unauthorized } from "./admin-session";

function reviewStatus(message: string) {
  if (message.includes("已被处理")) return 409;
  if (message.includes("不存在")) return 404;
  return 500;
}

export function adminAction<T>(
  schema: z.ZodType<T>,
  fallback: string,
  action: (payload: T) => Promise<object>,
  errorStatus: (message: string) => number = () => 500,
) {
  return async (request: Request) => {
    if (!await isAdminRequest(request)) return unauthorized();
    const body = await request.json().catch(() => undefined);
    try {
      const payload = schema.parse(body);
      return Response.json({ ok: true, ...await action(payload) });
    } catch (error) {
      const message = error instanceof Error ? error.message : fallback;
      return Response.json(
        { ok: false, message },
        { status: error instanceof z.ZodError ? 400 : errorStatus(message) },
      );
    }
  };
}

export function reviewAction<T>(schema: z.ZodType<T>, fallback: string, action: (payload: T) => Promise<object>) {
  return adminAction(schema, fallback, action, reviewStatus);
}
