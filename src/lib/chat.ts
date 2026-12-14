import "server-only";
import { z } from "zod";
import { requireAdminPassword } from "./env";
import { getSupabaseServerClient } from "./supabase";

// A conversation is a private feedback submission, never a pending channel.
// The existing table has RLS and is only accessible to the server role.
const chatStatus = "feedback_chat";
const threadKey = z.string().regex(/^chat_[0-9a-f]{64}$/);
type Message = {
  id: number;
  sender: "visitor" | "admin";
  body: string;
  created_at: string;
  read_at: string | null;
};
type Conversation = {
  revision: number;
  messages: Message[];
};

const action = z.union([
  z.object({ body: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ readThrough: z.number().int().positive() }).strict(),
]);

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function fail(message: string, status: number) {
  return json({ message }, status);
}

async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

// The route determines the role. A public request can only look up its own cookie.
export async function chatRequest(request: Request, role: "visitor" | "admin") {
  const admin = role === "admin";
  if (admin) {
    try {
      requireAdminPassword(request.headers.get("x-admin-password"));
    } catch {
      return fail("请先登录管理后台。", 401);
    }
  }

  const url = new URL(request.url);
  const query = url.searchParams;
  const post = request.method === "POST";
  const statusOnly = !admin && !post && query.has("status");
  const secure = url.protocol === "https:";
  const name = secure ? "__Host-bijia-chat" : "bijia-chat";
  const cookie = request.headers.get("cookie")?.split(";").map(part => part.trim())
    .find(part => part.startsWith(name + "="))?.slice(name.length + 1);
  const token = z.uuid().safeParse(cookie).data;

  if (!admin && !token) {
    if (statusOnly) return json({ unread: 0, active: false });
    if (post) return fail("请允许本站使用 Cookie 后重新打开对话。", 400);
    // Establish the cookie before sending, so blocked cookies cannot orphan messages.
    const response = json({ messages: [], more: false });
    response.headers.set("Set-Cookie", name + "=" + crypto.randomUUID() +
      "; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000" + (secure ? "; Secure" : ""));
    return response;
  }

  const db = getSupabaseServerClient();
  if (!db) return fail("在线反馈暂不可用，请稍后再试。", 503);

  const thread = admin ? query.get("thread") : "chat_" + await tokenHash(token!);
  if (thread === null ? post : !threadKey.safeParse(thread).success) {
    return fail("请选择有效的会话。", 400);
  }

  try {
    const rows = () => db.from("channel_submissions");
    if (!thread) {
      const offset = z.coerce.number().int().nonnegative().parse(query.get("offset") ?? 0);
      const { data } = await rows()
        .select("id,updated_at:parsed_meta->>updated_at,latest:parsed_meta->>latest,unread:parsed_meta->admin_unread")
        .eq("status", chatStatus).order("parsed_meta->>updated_at", { ascending: false })
        .order("id").range(offset, offset + 30).throwOnError();
      return json({ threads: data.slice(0, 30), more: data.length > 30 });
    }

    if (statusOnly) {
      const { data } = await rows().select("unread:parsed_meta->visitor_unread")
        .eq("status", chatStatus).eq("id", thread).maybeSingle().throwOnError();
      return json({ unread: data?.unread ?? 0, active: !!data });
    }

    const load = async () => {
      const { data } = await rows().select("parsed_meta")
        .eq("status", chatStatus).eq("id", thread).maybeSingle().throwOnError();
      return data?.parsed_meta as Conversation | undefined;
    };
    if (!post) {
      const history = await load();
      const before = query.has("before") ? z.coerce.number().int().positive().parse(query.get("before")) : Infinity;
      const messages = (history?.messages ?? []).filter(m => m.id < before);
      return json({ messages: messages.slice(-50), more: messages.length > 50 });
    }

    if (!request.headers.get("content-type")?.startsWith("application/json") ||
        (request.headers.get("sec-fetch-site") ?? "same-origin") !== "same-origin") {
      return fail("请从本站发送消息。", 403);
    }
    if (Number(request.headers.get("content-length")) > 8192) return fail("消息过长。", 413);
    const payload = action.safeParse(await request.json().catch(() => null));
    if (!payload.success) return fail("请填写 1 至 1000 字的消息。", 400);
    const input = payload.data;

    // Compare-and-swap the revision so simultaneous sends and read receipts
    // cannot overwrite each other. A competing first insert also retries.
    for (let attempt = 0; attempt < 14; attempt++) {
      const current = await load();
      if (!current && admin) return fail("会话不存在。", 404);
      const messages = current?.messages ?? [];
      const now = new Date().toISOString();
      if ("body" in input) {
        const cutoff = Date.now() - 60_000;
        if (!admin && messages.filter(m => m.sender === role && Date.parse(m.created_at) > cutoff).length >= 12) {
          return fail("发送太频繁，请稍后再试。", 429);
        }
        messages.push({ id: messages.length + 1, sender: role, body: input.body, created_at: now, read_at: null });
      } else {
        const unread = messages.filter(m => m.id <= input.readThrough && m.sender !== role && !m.read_at);
        if (!unread.length) return json({ ok: true });
        for (const message of unread) message.read_at = now;
      }
      const last = messages[messages.length - 1];
      const parsed_meta = {
        revision: (current?.revision ?? 0) + 1,
        messages,
        updated_at: last.created_at,
        latest: Array.from(last.body).slice(0, 160).join(""),
        admin_unread: messages.filter(m => m.sender === "visitor" && !m.read_at).length,
        visitor_unread: messages.filter(m => m.sender === "admin" && !m.read_at).length,
      };
      if (!current) {
        const { error } = await rows().insert({
          id: thread, url: "urn:aisitebijia:feedback", status: chatStatus, parsed_meta,
        });
        if (!error) return json({ ok: true });
        if (error.code !== "23505") throw error;
      } else {
        const { data } = await rows().update({ parsed_meta })
          .eq("id", thread).eq("status", chatStatus).eq("parsed_meta->>revision", current.revision)
          .select("id").maybeSingle().throwOnError();
        if (data) return json({ ok: true });
      }
      await new Promise(resolve => setTimeout(resolve, 20 + Math.random() * 100));
    }
    return fail("会话正在更新，请稍后重试。", 409);
  } catch (error) {
    if (error instanceof z.ZodError) return fail("分页参数无效。", 400);
    return fail("暂时无法连接在线反馈，请稍后重试。", 503);
  }
}
