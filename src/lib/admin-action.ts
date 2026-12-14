import { z } from "zod";
import { getAdminPasswordFromRequest } from "./admin";
import { requireAdminPassword } from "./env";

// Review endpoints distinguish authorization and conflicts. Other admin writes
// historically return 500 for all non-validation errors.
function reviewStatus(message: string) {
  if (message.includes("未授权")) return 401;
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
    try {
      requireAdminPassword(getAdminPasswordFromRequest(request));
      const payload = schema.parse(await request.json());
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
