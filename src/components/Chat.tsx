import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { imageTypes, validChatImage } from "@/lib/chat-image";
import type { Session } from "./FeedbackLink";
import "./chat.css";

type Visitor = { session: Session | null; saveSession: (value: Session | null) => void; close: () => void };
type Message = { id: number; body: string; sender: "user" | "admin"; att_type?: string; created_at: string };
type Thread = {
  id: string; page: string; last_msg: string; last_msg_at: string;
  status: "open" | "closed"; unread_admin: number;
};
type Auth = { password?: string; sessionId?: string; token?: string };

function headers({ password, token }: Auth): Record<string, string> {
  if (password) return { "x-admin-password": password };
  return token ? { "x-chat-token": token } : {};
}

function endpoint(path: string, auth: Auth) {
  return "/api/chat/" + path + "?sessionId=" + encodeURIComponent(auth.sessionId || "");
}

function time(value: string) {
  return new Date(value).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function ChatImage({ auth, id }: { auth: Auth; id: number }) {
  const [src, setSrc] = useState("");
  const { sessionId, token, password } = auth;
  useEffect(() => {
    const controller = new AbortController();
    const credentials = { sessionId, password, token };
    let local = "";
    fetch(endpoint("file", credentials) + "&id=" + id, {
      headers: headers(credentials), signal: controller.signal, cache: "no-store",
    }).then(async (response) => {
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      local = URL.createObjectURL(blob);
      setSrc(local);
    }).catch(() => { if (!controller.signal.aborted) setSrc("failed"); });
    return () => {
      controller.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [sessionId, password, token, id]);

  if (!src || src === "failed") return <span>{src ? "图片加载失败" : "图片加载中…"}</span>;
  return (
    <a href={src} target="_blank" rel="noreferrer" aria-label="查看图片">
      {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated blob URL */}
      <img src={src} alt="聊天图片" onLoad={(event) => {
        // The private blob arrives after the message list has already scrolled.
        const row = event.currentTarget.closest(".chat-row");
        const log = row?.parentElement;
        if (log && row === log.lastElementChild) log.scrollTop = log.scrollHeight;
      }} />
    </a>
  );
}

type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

function Verification({ siteKey }: { siteKey: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const win = window as Window & { turnstile?: Turnstile };
    const script = document.createElement("script");
    let widget: string | undefined;
    function render() {
      if (!box.current) return;
      try {
        widget = win.turnstile!.render(box.current, {
          sitekey: siteKey, size: "flexible", "error-callback": () => setFailed(true),
        });
      } catch { setFailed(true); }
    }
    if (win.turnstile) render();
    else {
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.onload = render;
      script.onerror = () => setFailed(true);
      document.head.appendChild(script);
    }
    return () => {
      script.remove();
      if (widget) win.turnstile?.remove(widget);
    };
  }, [siteKey]);
  return <div ref={box}>{failed && "验证加载失败，请重新打开对话。"}</div>;
}

function Room({ initial, saveSession, onSent, threadStatus }: {
  initial: Auth; threadStatus?: Thread["status"]; saveSession?: Visitor["saveSession"]; onSent?: () => void;
}) {
  const [auth, setAuth] = useState(initial);
  const [messages, setMessages] = useState<Message[]>([]);
  const [presence, setPresence] = useState("正在连线…");
  const [closed, setClosed] = useState(threadStatus === "closed");
  const [siteKey, setSiteKey] = useState("");
  const [verification, setVerification] = useState(0);
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cursor = useRef(0);
  const admin = !!auth.password;

  useEffect(() => {
    let pending: AbortController | null = null;
    async function poll() {
      if (pending || document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      try {
        do {
          const response = await fetch(endpoint("messages", auth) + "&afterId=" + cursor.current, {
            headers: headers(auth), signal: controller.signal, cache: "no-store",
          });
          const result = await response.json();
          if (controller.signal.aborted || document.hidden) return;
          if (response.status === 404 && saveSession && auth.sessionId && result.code === "session_missing") {
            saveSession(null);
            setAuth({});
            setMessages([]);
            cursor.current = 0;
            setError("上次对话已结束，可以重新留言。");
            return;
          }
          if (!response.ok || !Array.isArray(result.messages)) throw new Error();
          setOffline(false);
          setPresence(result.presence);
          setClosed(result.closed);
          setSiteKey(result.siteKey || "");
          const batch: Message[] = result.messages;
          if (!batch.length) break;
          const replies = batch.filter((m) => m.sender === "admin");
          if (!admin && result.unread && replies.length) setNotice(result.unread);
          cursor.current = batch[batch.length - 1].id;
          setMessages((items) => [...items, ...batch]);
          if (batch.length < 100) break;
        } while (!document.hidden);
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      } finally {
        pending = null;
      }
    }
    void poll();
    const timer = setInterval(poll, 2500);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      pending?.abort();
      document.removeEventListener("visibilitychange", poll);
    };
  }, [auth, refresh, saveSession, admin, threadStatus]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(0), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function pick(candidate?: File) {
    if (!candidate) return;
    if (!await validChatImage(candidate).catch(() => false)) {
      setFile(null);
      setError("请选择 5 MB 以内的 PNG、JPEG、GIF 或 WebP 图片。");
      return;
    }
    setError("");
    setFile(candidate);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || closed || (!body.trim() && !file)) return;
    const form = new FormData(event.currentTarget);
    if (siteKey && !form.get("cf-turnstile-response")) return setError("请先完成人机验证。");
    form.set("verification", String(form.get("cf-turnstile-response") || ""));
    form.set("body", body.trim());
    form.set("page", location.pathname);
    if (file) form.set("image", file);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint("send", auth), { method: "POST", headers: headers(auth), body: form });
      const data = await response.json();
      if (!response.ok || !data.sessionId) {
        setError(data.message || "暂时无法发送，请重试。");
        setVerification((n) => n + 1);
        return;
      }
      if (data.token) {
        const session = { sessionId: data.sessionId, token: data.token };
        saveSession?.(session);
        setAuth(session);
      }
      setSiteKey("");
      setBody("");
      setFile(null);
      setRefresh((n) => n + 1);
      onSent?.();
    } catch {
      setError("发送失败，请检查网络后重试。");
      setVerification((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat-room">
      {!admin && <div className="chat-presence">{offline ? "暂时无法连线" : presence}</div>}
      <div className="chat-log" role="log" aria-label="消息记录" ref={list}>
        {!admin && (
          <p className="chat-welcome si-scroll">
            <span className="si-ink" aria-hidden="true" />
            <strong>祀</strong>
            管理员好，我是祀。报价有误、链接失效，或想推荐新渠道？发文字或截图就好。
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className="chat-row" data-mine={(m.sender === "admin") === admin}>
            <small>{m.sender === "admin" ? "站长" : "管理员"} · {time(m.created_at)}</small>
            <div className={m.sender === "admin" ? "si-scroll" : "chat-user"}>
              {m.sender === "admin" && <span className="si-ink" aria-hidden="true" />}
              {m.body}{m.att_type && <ChatImage auth={auth} id={m.id} />}
            </div>
          </div>
        ))}
      </div>
      {notice > 0 && <p className="chat-notice" role="status"><b>{notice}</b> 管理员，站长回复你啦！</p>}
      {offline && <p role="status">连接中断，正在重试…</p>}
      {error && <p role="alert">{error}</p>}
      {closed ? <p>对话已关闭，请等待站长重开。</p> : (
        <form onSubmit={send} onPaste={(event) => {
          const pasted = event.clipboardData.files[0];
          if (pasted) { event.preventDefault(); void pick(pasted); }
        }}>
          {siteKey && <Verification key={verification} siteKey={siteKey} />}
          {file && <div className="chat-pick">{file.name}<button type="button" onClick={() => setFile(null)}>移除</button></div>}
          <div className="chat-compose">
            <input hidden ref={input} type="file" accept={imageTypes.join(",")} onChange={(event) => {
              void pick(event.target.files?.[0]);
              event.target.value = "";
            }} />
            <button type="button" aria-label="添加图片" disabled={busy} onClick={() => input.current?.click()}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8" cy="8" r="1.5" /><path d="m3 17 6-5 4 4 3-3 5 4" />
              </svg>
            </button>
            <textarea rows={1} aria-label="输入消息" placeholder={admin ? "回复管理员…" : "输入反馈或粘贴截图…"}
              value={body} disabled={busy} maxLength={2000} onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
                }
              }} />
            <button type="submit" disabled={busy || (!body.trim() && !file)}>发送</button>
          </div>
        </form>
      )}
    </div>
  );
}

function Drawer({ session, close, saveSession }: Visitor) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    window.dispatchEvent(new Event("feedback-visibility"));
    return () => {
      sheet.close();
      window.dispatchEvent(new Event("feedback-visibility"));
    };
  }, []);
  return createPortal(
    <dialog ref={dialog} className="chat-sheet" aria-label="在线反馈" onCancel={close}
      onClick={(event) => { if (event.target === dialog.current) close(); }}>
      <div>
        <header><h2>在线反馈</h2><button type="button" aria-label="关闭对话" onClick={close}>×</button></header>
        <Room initial={session || {}} saveSession={saveSession} />
      </div>
    </dialog>, document.body,
  );
}

function Inbox({ password }: { password: string }) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [active, setActive] = useState<Thread | null>(null);
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const reload = () => setRefresh((n) => n + 1);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/admin/chat?offset=" + offset, {
          headers: headers({ password }), signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.sessions)) throw new Error();
        if (controller.signal.aborted) return;
        setThreads(data.sessions);
        setMore(data.more);
      } catch {
        if (!controller.signal.aborted) setError("无法读取对话，请检查登录及数据库配置。");
      }
    }
    void load();
    const timer = setInterval(load, 2500);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [password, offset, refresh]);

  async function change(action: "open" | "closed" | "delete") {
    if (!active || (action === "delete" && !window.confirm("永久删除此对话及全部图片？"))) return;
    try {
      const response = await fetch("/api/admin/chat?sessionId=" + active.id + "&action=" + action, {
        method: "POST", headers: headers({ password }),
      });
      if (!response.ok) throw new Error();
      setActive(action === "delete" ? null : { ...active, status: action });
      setError("");
      reload();
    } catch { setError("操作未完成，请重试。"); }
  }

  return (
    <div className="chat-inbox">
      <aside>
        {error && <p role="alert">{error}</p>}
        {!threads.length && <p>暂无对话</p>}
        {threads.map((item) => (
          <button key={item.id} type="button" aria-pressed={active?.id === item.id} onClick={() => setActive(item)}>
            <strong>{item.status === "closed" ? "已关闭" : "管理员"} · {time(item.last_msg_at)}</strong>
            {!!item.unread_admin && <b>{item.unread_admin}</b>}
            <span>{item.last_msg}</span><small>{item.page}</small>
          </button>
        ))}
        {offset > 0 && <button onClick={() => setOffset(offset - 40)}>上一页</button>}
        {more && <button onClick={() => setOffset(offset + 40)}>下一页</button>}
      </aside>
      {active ? (
        <section>
          <header>
            <strong>{active.page}</strong>
            <button onClick={() => void change(active.status === "closed" ? "open" : "closed")}>
              {active.status === "closed" ? "重开" : "关闭对话"}
            </button>
            <button onClick={() => void change("delete")}>删除对话</button>
          </header>
          <Room key={active.id} threadStatus={active.status} initial={{ password, sessionId: active.id }} onSent={reload} />
        </section>
      ) : <p>选择一条对话查看消息。</p>}
    </div>
  );
}

export default function Chat(props: Visitor | { password: string }): ReactElement | null {
  return "password" in props ? <Inbox {...props} /> : <Drawer {...props} />;
}
