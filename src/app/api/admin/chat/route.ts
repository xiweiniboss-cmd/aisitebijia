import { handleChat } from "@/lib/chat";

export function GET(request: Request) {
  return handleChat(request, "sessions");
}

export function POST(request: Request) {
  return handleChat(request, "manage");
}
