// Cloudflare Workers entry: vinext request handler + Cron Triggers (replaces vercel.json "crons").
import { explorerKV, type ExplorerKV } from "../src/lib/explorer-kv";
import vinext from "vinext/server/fetch-handler";
import { createLiveChat, type LiveChatEnv } from "./live-chat.js";

type ScheduledController = { cron: string; scheduledTime: number };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };
type SnapshotEnv = { EXPLORER_KV?: ExplorerKV };
type CronEnv = SnapshotEnv & { CRON_SECRET?: string; CRON_PUBLIC_BASE_URL?: string; [key: string]: unknown };

type ChatEnv = LiveChatEnv & SnapshotEnv & { TURNSTILE_SITE_KEY?: string; [key: string]: unknown };

// Same backend as the parse sites: sessions land in D1 parse_log with site "aisitebijia",
// so the allfeedback admin lists them and replies there.
const liveChat = createLiveChat("aisitebijia");

function chatJson(data: object, status: number) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

async function handleChat(request: Request, env: ChatEnv, pathname: string): Promise<Response> {
  if (pathname === "/api/turnstile-key") {
    return chatJson({ ok: true, siteKey: String(env.TURNSTILE_SITE_KEY || "").trim() }, 200);
  }
  if (!env.PARSE_DB) console.error("[live-chat] PARSE_DB binding is missing");
  try {
    const response = await liveChat.handle(request, env);
    if (!response) return chatJson({ ok: false, error: "接口不存在" }, 404);
    if (response.status >= 500) console.error("[live-chat]", request.method, pathname, "responded", response.status);
    return response;
  } catch (error) {
    console.error("[live-chat]", request.method, pathname, "failed:", error instanceof Error ? error.message : String(error));
    return chatJson({ ok: false, error: "对话服务暂不可用，请稍后再试" }, 500);
  }
}

const worker = {
  ...vinext,
  async fetch(request: Request, env: ChatEnv, ctx: ExecutionContext) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/chat/") || pathname === "/api/turnstile-key") {
      return handleChat(request, env, pathname);
    }
    return explorerKV.run(env.EXPLORER_KV, () => vinext.fetch(request, env as never, ctx as never));
  },
  async scheduled(controller: ScheduledController, env: CronEnv, ctx: ExecutionContext) {
    if (!env.CRON_SECRET) {
      console.warn("[cron] CRON_SECRET is not set; skipping scheduled job");
      return;
    }
    // "0 2 * * *" = daily own-source collector; the other schedule syncs PriceAI every 10 minutes.
    const path = controller.cron === "0 2 * * *" ? "/api/cron/collect-prices" : "/api/cron/sync-prices";
    const base = env.CRON_PUBLIC_BASE_URL || "https://aisitebijia.internal";
    const request = new Request(new URL(path, base), {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    ctx.waitUntil(
      Promise.resolve(explorerKV.run(env.EXPLORER_KV, () => vinext.fetch(request, env as never, ctx as never)))
        .then(async (res: Response) => console.log("[cron]", path, res.status, (await res.text()).slice(0, 500)))
        .catch((err: unknown) => console.error("[cron]", path, "failed", err)),
    );
  },
};

export default worker;
