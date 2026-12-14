import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";

export function quoteResponse(result: { stale?: boolean } | null) {
  if (!result) {
    return NextResponse.json(
      { error: "报价数据暂时无法加载，请稍后刷新" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(result, {
    headers: {
      "Cache-Control": result.stale || !isSupabaseConfigured()
        ? "no-store"
        : "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
