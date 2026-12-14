import "server-only";
import { z } from "zod";
import { getAdminPasswordFromRequest } from "./admin";
import { requireAdminPassword } from "./env";
import { getSupabaseServerClient } from "./supabase";
import { imageLimit, validChatImage } from "./chat-image";

type Database = NonNullable<ReturnType<typeof getSupabaseServerClient>>;
type Action = "status" | "messages" | "send" | "file" | "sessions" | "manage";
const bucket = "chat-images";
const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function json(data: object, status = 200) {
  return Response.json(data, { status, headers: noStore });
}

function fail(message: string, status: number) {
  return json({ message }, status);
}

async function hash(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}

async function manage(db: Database, url: URL, action: Action, sid: string | null) {
  const op = url.searchParams.get("action");
  if (action === "sessions") {
    const offset = z.coerce.number().int().nonnegative().parse(url.searchParams.get("offset") || 0);
    const { data } = await db.from("chat_sessions")
      .select("id, page, unread_admin, last_msg, last_sender, last_msg_at, status")
      .order("updated_at", { ascending: false }).range(offset, offset + 40).throwOnError();
    return json({ sessions: data.slice(0, 40), more: data.length > 40 });
  }

  await db.from("chat_presence").upsert({ k: "admin", last_seen: new Date().toISOString() }).throwOnError();
  if (op === "presence") return json({ ok: true });
  if (!sid || !["open", "closed", "delete"].includes(op || "")) return fail("请选择会话和操作。", 400);
  // Block new sends before enumerating attachments. Leave the closed session
  // available for a retry if Storage fails, instead of losing the object keys.
  await db.from("chat_sessions").update({ status: op === "open" ? "open" : "closed" }).eq("id", sid).throwOnError();
  if (op === "delete") {
    let cursor = 0;
    for (;;) {
      const { data } = await db.from("chat_messages").select("id,att_key").eq("session_id", sid)
        .not("att_key", "is", null).gt("id", cursor).order("id").limit(100).throwOnError();
      if (!data.length) break;
      const { error } = await db.storage.from(bucket).remove(data.map((row) => row.att_key));
      if (error) throw error;
      cursor = data[data.length - 1].id;
    }
    await db.from("chat_sessions").delete().eq("id", sid).throwOnError();
  }
  return json({ ok: true });
}

async function attachment(db: Database, sid: string, id: number) {
  const { data } = await db.from("chat_messages").select("att_key,att_type")
    .eq("session_id", sid).eq("id", id).maybeSingle().throwOnError();
  if (!data?.att_key) return fail("找不到图片。", 404);
  const file = await db.storage.from(bucket).download(data.att_key);
  if (file.error) return fail("图片读取失败。", 502);
  return new Response(file.data, {
    headers: { ...noStore, "Content-Type": data.att_type, "Content-Security-Policy": "default-src 'none'" },
  });
}

async function send(request: Request, db: Database, sid: string | null, admin: boolean,
  ip: string, ipHash: string, needsCheck: boolean) {
  if (Number(request.headers.get("content-length")) > imageLimit + 32 * 1024) return fail("图片不能超过 5 MB。", 413);
  const form = await request.formData().catch(() => null);
  if (!form) return fail("消息格式错误。", 400);
  const body = String(form.get("body") || "").trim();
  const file = form.get("image");
  if ((!body && !file) || body.length > 2000) return fail("请发送图片或不超过 2000 字的消息。", 400);
  if (file && typeof file !== "string" && file.size > imageLimit) return fail("图片不能超过 5 MB。", 413);
  if (file !== null && (typeof file === "string" || !await validChatImage(file))) {
    return fail("请上传 5 MB 以内的 PNG、JPEG、GIF 或 WebP 图片。", 400);
  }

  const url = new URL(request.url);
  if (needsCheck) {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({
        secret: process.env.TURNSTILE_SECRET_KEY!, response: String(form.get("verification") || ""), remoteip: ip,
      }),
    });
    const result = await response.json() as { success: boolean; hostname?: string };
    if (!response.ok || !result.success || result.hostname !== url.hostname) return fail("请重新完成人机验证。", 403);
  }
  if (!admin) {
    const { data } = await db.rpc("chat_reserve", { ip_key: ipHash, new_session: !sid, image: !!file }).throwOnError();
    if (!data) return fail("发送过快或已达今日上限，请稍后再试。", 429);
  }

  const sessionId = sid || crypto.randomUUID();
  const token = sid ? null : crypto.randomUUID() + crypto.randomUUID();
  const page = String(form.get("page") || "/");
  const key = file ? sessionId + "/" + crypto.randomUUID() : null;
  if (file && key) {
    const { error } = await db.storage.from(bucket).upload(key, await file.arrayBuffer(), { contentType: file.type });
    if (error) return fail("图片上传失败，请稍后重试。", 502);
  }
  const { error } = await db.rpc("chat_append", {
    sid: sessionId, new_hash: token ? await hash(token) : null, verified: needsCheck,
    msg: {
      sender: admin ? "admin" : "user", body, site: url.hostname,
      page: /^\/(?!\/)/.test(page) ? page.split(/[?#]/)[0].slice(0, 500) : "/",
      ip_hash: ipHash, ua: request.headers.get("user-agent")?.slice(0, 200) || "",
      att_key: key, att_name: file?.name.slice(0, 150), att_size: file?.size, att_type: file?.type,
    },
  });
  if (error) {
    if (key) await db.storage.from(bucket).remove([key]);
    if (error.code === "P0001") return fail("对话已关闭。", 409);
    throw error;
  }
  return json({ sessionId, token });
}

export async function handleChat(request: Request, action: Action) {
  try {
    const url = new URL(request.url);
    if (request.method === "POST" && request.headers.get("origin") !== url.origin) return fail("仅允许本站发送。", 403);
    const management = action === "sessions" || action === "manage";
    const admin = management || request.headers.has("x-admin-password");
    if (admin) {
      try {
        requireAdminPassword(getAdminPasswordFromRequest(request));
      } catch {
        return fail("请先登录后台。", 401);
      }
    }
    const db = getSupabaseServerClient();
    if (!db) return fail("在线反馈暂不可用。", 503);
    const params = url.searchParams;
    const sid = z.uuid().nullable().parse(params.get("sessionId") || null);
    if (management) return await manage(db, url, action, sid);
    if (!sid && (admin || action === "file")) return fail("缺少会话。", 400);

    const token = request.headers.get("x-chat-token");
    if (sid && !admin && !token) return fail("缺少会话凭证。", 403);
    const query = db.from("chat_sessions").select("unread_admin,unread_user,status,verified_until,ip_hash,last_id");
    const authorized = sid && !admin ? query.eq("token_hash", await hash(token!)) : query;
    const session = sid ? (await authorized.eq("id", sid).maybeSingle().throwOnError()).data : null;
    if (sid && !session) return json({ code: "session_missing", message: "对话不存在或凭证已失效。" }, 404);
    if (action === "file") return await attachment(db, sid!, z.coerce.number().int().positive().parse(params.get("id")));

    const ip = request.headers.get("cf-connecting-ip") || "local";
    const ipHash = await hash(ip);
    const siteKey = process.env.TURNSTILE_SECRET_KEY && process.env.TURNSTILE_SITE_KEY;
    const needsCheck = !admin && !!siteKey && !(session?.ip_hash === ipHash && Date.parse(session.verified_until) > Date.now());
    if (action === "send") {
      if (session?.status === "closed") return fail("对话已关闭。", 409);
      return await send(request, db, sid, admin, ip, ipHash, needsCheck);
    }

    const presence = await db.from("chat_presence").select("last_seen").eq("k", "admin").maybeSingle().throwOnError();
    const info = {
      presence: presenceText(presence.data?.last_seen), unread: session?.unread_user || 0,
      closed: session?.status === "closed", siteKey: needsCheck ? siteKey : null,
    };
    if (action === "status" || !sid) return json({ ...info, messages: [] });
    const afterId = z.coerce.number().int().nonnegative().parse(params.get("afterId") || 0);
    const { data } = await db.from("chat_messages").select("id,sender,body,att_name,att_type,created_at")
      .eq("session_id", sid).gt("id", afterId).order("id").limit(100).throwOnError();
    const unread = admin ? "unread_admin" : "unread_user";
    const last = data.length ? data[data.length - 1].id : afterId;
    // Don't clear a concurrent reply or messages beyond this page.
    if (session?.[unread] && last >= session.last_id) {
      await db.from("chat_sessions").update({ [unread]: 0 }).eq("id", sid).eq("last_id", session.last_id).throwOnError();
    }
    return json({ ...info, messages: data });
  } catch (error) {
    if (error instanceof z.ZodError) return fail("参数格式错误。", 400);
    return fail("对话服务暂不可用，请稍后再试。", 503);
  }
}

function presenceText(lastSeen?: string) {
  if (!lastSeen) return "站长暂离";
  const minutes = Math.floor((Date.now() - Date.parse(lastSeen)) / 60000);
  if (minutes < 3) return "站长在线";
  if (minutes < 60) return "站长 " + minutes + " 分钟前在线";
  if (minutes < 1440) return "站长 " + Math.floor(minutes / 60) + " 小时前在线";
  return "站长 " + Math.floor(minutes / 1440) + " 天前在线";
}
