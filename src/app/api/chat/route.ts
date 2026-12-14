import { chatRequest } from "@/lib/chat";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return chatRequest(request, "visitor");
}

export const POST = GET;
