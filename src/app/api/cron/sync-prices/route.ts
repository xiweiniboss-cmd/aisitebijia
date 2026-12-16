import { publishExplorerSnapshot } from "@/lib/data";
import { syncPriceAi } from "../../../../../scripts/lib/price-sync.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Every 10 minutes (Worker cron "*/10 * * * *"): sync PriceAI's official public feed into raw_offers.
// AI价网 is not synced here: its feed is ~17 MB and its robots.txt disallows /api/.
export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}

async function run(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return Response.json({ ok: false, error: "Supabase is not configured" }, { status: 500 });
  }

  const force = new URL(request.url).searchParams.get("force") === "1";
  try {
    const result = await syncPriceAi({ supabaseUrl, serviceKey, force });
    await publishExplorerSnapshot().catch((error) => {
      console.error("[cron] Could not publish homepage snapshot:", error);
    });
    return Response.json({ ok: true, priceai: result });
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
