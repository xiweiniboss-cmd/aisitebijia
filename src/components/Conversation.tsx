"use client";

import { Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

type Message = {
  id: number;
  body: string;
  sender: "visitor" | "admin";
  created_at: string;
  read_at: string | null;
};
type History = { messages: Message[]; more: boolean };
type Thread = { id: string; latest: string; updated_at: string; unread: number };

async function request<T>(url: string, password?: string, payload?: object): Promise<T> {
  const response = await fetch(url, {
    method: payload ? "POST" : "GET",
    cache: "no-store",
    headers: {
      ...(password ? { "x-admin-password": password } : {}),
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "加载失败，请稍后重试。");
  return data;
}

function useFeed<T>(url: string, password?: string, merge?: (prev: T | undefined, next: T) => T) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      clearTimeout(timer);
      if (document.hidden || busy || stopped) return;
      busy = true;
      try {
        const result = await request<T>(url, password);
        if (!stopped) {
          setData(prev => merge ? merge(prev, result) : result);
          setError("");
        }
      } catch (e) {
        if (!stopped) setError(e instanceof Error ? e.message : "暂时无法加载，请稍后重试。");
      } finally {
        busy = false;
        if (!stopped) timer = setTimeout(update, 5000);
      }
    }
    void update();
    document.addEventListener("visibilitychange", update);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [url, password, revision, merge]);

  return { data, setData, error, refresh: () => setRevision(i => i + 1) };
}

// Polls replace the latest page. Keep older messages only if the pages overlap.
function mergeHistory(prev: History | undefined, next: History): History {
  if (!prev || !next.more) return next;
  const overlap = prev.messages.findIndex(m => m.id === next.messages[0]?.id);
  if (overlap < 0) return next;
  return { more: prev.more, messages: [...prev.messages.slice(0, overlap), ...next.messages] };
}

function timestamp(value: string) {
  return new Date(value).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function Conversation({ admin }: { admin?: { password: string; thread: string } }) {
  const url = admin ? "/api/admin/chat?thread=" + admin.thread : "/api/chat";
  const password = admin?.password;
  const me = admin ? "admin" : "visitor";
  const { data, setData, error, refresh } = useFeed<History>(url, password, mergeHistory);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const current = data?.messages ?? [];
  const latest = current[current.length - 1]?.id;

  useEffect(() => {
    const el = list.current;
    if (el && latest) el.scrollTop = el.scrollHeight;
  }, [latest]);

  useEffect(() => {
    if (!latest || document.hidden || !data?.messages.some(m => m.sender !== me && !m.read_at)) return;
    void request(url, password, { readThrough: latest }).catch(() => { /* Retry on the next poll. */ });
  }, [data, latest, me, password, url]);

  async function loadEarlier() {
    const before = current[0]?.id;
    setNotice("");
    try {
      const page = await request<History>(url + (admin ? "&" : "?") + "before=" + before, password);
      setData(prev => prev && prev.messages[0]?.id === before
        ? { more: page.more, messages: [...page.messages, ...prev.messages] }
        : prev);
    } catch {
      setNotice("加载更早消息失败，请重试。");
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || sending || !data) return;
    setSending(true);
    setNotice("");
    try {
      await request(url, password, { body: draft.trim() });
      setDraft("");
      refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "发送失败，请重试。");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <div ref={list} role="log" aria-label="消息记录" className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
        {data?.more && <button type="button" onClick={loadEarlier}
          className="block w-full cursor-pointer text-xs underline">查看更早消息</button>}
        {!data && !error && <p>正在加载消息…</p>}
        {data && !current.length && <p className="rounded-xl bg-slate-500/15 p-4 leading-6">
          博士，想反馈哪条报价？请附上商品名或链接，方便站长核对。请勿发送密码或付款信息。
        </p>}
        {current.map(message => (
          <div key={message.id} className={message.sender === me ? "text-right" : ""}>
            <p className="mb-1 text-xs opacity-75">
              {message.sender === me ? "我" : admin ? "访客" : "站长"} · {timestamp(message.created_at)}
            </p>
            <p className={"inline-block max-w-[90%] rounded-xl px-3 py-2 text-left whitespace-pre-wrap [overflow-wrap:anywhere] " +
              (message.sender === me ? "bg-[#54f2ce] text-[#062821]" : "bg-slate-500/20")}>{message.body}</p>
          </div>
        ))}
      </div>
      {(error || notice) && <p role="alert" className="px-4 py-2 text-rose-400">{notice || error}</p>}
      <form onSubmit={send} className="flex items-end gap-2 border-t border-slate-400/25 p-3">
        <textarea aria-label="消息内容" value={draft} maxLength={1000} readOnly={sending} rows={2}
          onChange={e => setDraft(e.target.value)} placeholder={admin ? "回复访客…" : "输入消息…"}
          className="min-w-0 flex-1 resize-none rounded-xl border border-slate-400/35 p-3 !text-base focus:outline-teal-500" />
        <button type="submit" disabled={!draft.trim() || sending || !data}
          className="flex h-11 cursor-pointer items-center gap-1 rounded-xl bg-[#54f2ce] px-3 !font-bold text-[#062821] disabled:opacity-50">
          <Send size={16} />{sending ? "发送中" : "发送"}
        </button>
      </form>
    </div>
  );
}

export function ChatInbox({ password }: { password: string }) {
  const [thread, setThread] = useState("");
  const [offset, setOffset] = useState(0);
  const { data, error } = useFeed<{ threads: Thread[]; more: boolean }>("/api/admin/chat?offset=" + offset, password);

  return (
    <div role="tabpanel" id="tabpanel-chat" className="grid min-w-0 rounded-xl border border-slate-200 bg-white md:grid-cols-[290px_1fr]">
      <div className={(thread ? "hidden md:block " : "") + "max-h-[70dvh] overflow-auto border-r border-slate-200 p-3"}>
        <h2 className="px-2 py-3 font-semibold">在线反馈</h2>
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p>正在加载会话…</p>}
        {data && !data.threads.length && <p className="p-2 text-sm">暂无会话</p>}
        {data?.threads.map(item => (
          <button key={item.id} type="button" aria-pressed={thread === item.id} onClick={() => setThread(item.id)}
            className="block w-full cursor-pointer rounded-lg p-3 text-left hover:bg-slate-50 aria-pressed:bg-teal-50">
            <span className="flex items-center gap-2 text-sm font-semibold">
              访客 {item.id.slice(-8)}
              {!!item.unread && <b className="rounded-full bg-rose-600 px-2 text-xs text-white">{item.unread}</b>}
              <time className="ml-auto text-xs text-slate-500">{timestamp(item.updated_at)}</time>
            </span>
            <span className="mt-1 block truncate text-sm text-slate-600">{item.latest}</span>
          </button>
        ))}
        <div className="flex justify-between p-2 text-sm">
          {offset > 0 && <button onClick={() => setOffset(offset - 30)}>上一页</button>}
          {data?.more && <button onClick={() => setOffset(offset + 30)}>下一页</button>}
        </div>
      </div>
      {thread ? (
        <div className="flex h-[min(620px,70dvh)] min-w-0 flex-col">
          <div className="flex items-center gap-4 border-b border-slate-200 p-4">
            <button className="md:hidden" onClick={() => setThread("")}>← 会话列表</button>
            <strong>访客 {thread.slice(-8)}</strong>
          </div>
          <Conversation key={thread} admin={{ password, thread }} />
        </div>
      ) : <p className="hidden min-h-80 place-items-center text-slate-500 md:grid">选择会话查看消息和回复</p>}
    </div>
  );
}
