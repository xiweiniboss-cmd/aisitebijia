import { handleChat } from "@/lib/chat";

export function POST(request: Request) {
  return handleChat(request, "send");
}
