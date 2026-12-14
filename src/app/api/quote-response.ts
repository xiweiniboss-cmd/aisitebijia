import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";

export function quoteResponse(result: { generatedAt: string; stale?: boolean } | null) {
  if (!result) {
    return NextResponse.json(
      { error: "报价数据暂时无法加载，请稍后刷新" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  // A snapshot hit must not restart the five-minute shared cache lifetime.
  const age = Math.max(0, Math.ceil((Date.now() - Date.parse(result.generatedAt)) / 1000));
  return NextResponse.json(result, {
    headers: {
      "Cache-Control": result.stale || !isSupabaseConfigured()
        ? "no-store"
        : `public, s-maxage=${Math.max(0, 300 - age)}, stale-while-revalidate=600`,
    },
  });
}
