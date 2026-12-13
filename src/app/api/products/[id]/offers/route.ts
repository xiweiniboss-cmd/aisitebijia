import { NextRequest, NextResponse } from "next/server";
import { listPublicProductOffers } from "@/lib/data";

export const revalidate = 300;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const stock = request.nextUrl.searchParams.get("stock");
  const result = await listPublicProductOffers(id, stock);

  return NextResponse.json(result, {
    headers: {
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
