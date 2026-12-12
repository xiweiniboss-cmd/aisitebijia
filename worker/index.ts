// Cloudflare Workers entry: vinext request handler + Cron Trigger (replaces vercel.json "crons").
import vinext from "vinext/server/fetch-handler";

type ScheduledController = { cron: string; scheduledTime: number };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };
type CronEnv = { CRON_SECRET?: string; CRON_PUBLIC_BASE_URL?: string; [key: string]: unknown };

export default {
  ...vinext,
  async scheduled(_controller: ScheduledController, env: CronEnv, ctx: ExecutionContext) {
    if (!env.CRON_SECRET) {
      console.warn("[cron] CRON_SECRET is not set; skipping /api/cron/collect-prices");
      return;
    }
    const base = env.CRON_PUBLIC_BASE_URL || "https://aisitebijia.internal";
    const request = new Request(new URL("/api/cron/collect-prices", base), {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    ctx.waitUntil(
      Promise.resolve(vinext.fetch(request, env as never, ctx as never))
        .then(async (res: Response) => console.log("[cron] collect-prices", res.status, (await res.text()).slice(0, 500)))
        .catch((err: unknown) => console.error("[cron] collect-prices failed", err)),
    );
  },
};
