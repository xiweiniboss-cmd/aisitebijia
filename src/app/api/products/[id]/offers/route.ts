import { NextRequest } from "next/server";
import { quoteResponse } from "@/app/api/quote-response";
import { listPublicProductOffers } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const stock = request.nextUrl.searchParams.get("stock");
  const result = await listPublicProductOffers(id, stock);

  return quoteResponse(result);
}
