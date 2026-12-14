import { handleChat } from "@/lib/chat";

export function GET(request: Request) {
  return handleChat(request, "messages");
}
