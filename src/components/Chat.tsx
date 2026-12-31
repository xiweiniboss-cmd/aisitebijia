import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { CloudUpload, ImagePlus, MessagesSquare, SendHorizontal, X } from "lucide-react";
import { useDropzone } from "react-dropzone";
import { presenceText, type Session } from "./FeedbackChat";
import "./chat.css";

// Visitor side of the parse sites' live chat (allfeedback shared/live-chat.js).
// Replies come from the allfeedback admin; this panel only polls and sends.
type Props = { session: Session | null; saveSession: (value: Session | null) => void; close: () => void };
type Message = {
  id: number; sender: "user" | "admin"; body: string;
  attKey: string; attType: string; attName: string; attSize: number; createdAt: number;
};
type Reply = {
  ok?: boolean; error?: string; code?: string; exists?: boolean; messages?: Message[]; message?: Message;
  sessionId?: string; token?: string; adminOnline?: boolean; adminLastSeenMinutesAgo?: number | null;
  humanRequired?: boolean; humanVerified?: boolean;
};
type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

const fileLimit = 20 * 1024 * 1024;
const fileTypes = [
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/heic", "image/heif", "image/avif", "image/bmp",
  "video/mp4", "video/quicktime", "video/webm", "video/x-m4v", "video/3gpp",
];
const openPollMs = 2500;
const statusPollMs = 25000;

function time(value: number) {
  return new Date(value).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

async function readReply(response: Response): Promise<Reply> {
  try {
    return await response.json();
  } catch {
    return { ok: false, error: "服务暂时不可用（" + response.status + "）" };
  }
}

function Attachment({ session, message }: { session: Session; message: Message }) {
  const [src, setSrc] = useState("");
  const { sessionId, token } = session;
  useEffect(() => {
    const controller = new AbortController();
    let local = "";
    fetch("/api/chat/file?key=" + encodeURIComponent(message.attKey) + "&sid=" + encodeURIComponent(sessionId), {
      headers: { "X-Chat-Token": token }, signal: controller.signal, credentials: "same-origin",
    }).then(async (response) => {
      if (!response.ok) throw new Error("file " + response.status);
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      local = URL.createObjectURL(blob);
      setSrc(local);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      console.warn("[chat] attachment failed", error instanceof Error ? error.message : error);
      setSrc("failed");
    });
    return () => {
      controller.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [sessionId, token, message.attKey]);

  if (!src || src === "failed") return <span className="chat-att">{src ? "附件加载失败" : "附件加载中…"}</span>;
  const keepBottom = (row: Element | null) => {
    // The private blob arrives after the list has already scrolled.
    const log = row?.parentElement;
    if (log && row === log.lastElementChild) log.scrollTop = log.scrollHeight;
  };
  if (message.attType.startsWith("video/")) {
    return <video className="chat-att" src={src} controls playsInline preload="metadata"
      onLoadedMetadata={(event) => keepBottom(event.currentTarget.closest(".chat-row"))} />;
  }
  return (
    <a className="chat-att" href={src} target="_blank" rel="noreferrer" aria-label="查看图片">
      {/* eslint-disable-next-line @next/next/no-img-element -- private, authenticated blob URL */}
      <img src={src} alt={message.attName || "聊天图片"}
        onLoad={(event) => keepBottom(event.currentTarget.closest(".chat-row"))} />
    </a>
  );
}

let scriptLoad: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  const win = window as Window & { turnstile?: Turnstile };
  if (win.turnstile) return Promise.resolve();
  scriptLoad ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { scriptLoad = null; script.remove(); reject(new Error("turnstile script failed")); };
    document.head.appendChild(script);
  });
  return scriptLoad;
}

function Verification({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const win = window as Window & { turnstile?: Turnstile };
    let widget: string | undefined;
    let live = true;
    loadTurnstile().then(() => {
      if (!live || !box.current || !win.turnstile) return;
      widget = win.turnstile.render(box.current, {
        sitekey: siteKey, size: "flexible", action: "chat",
        callback: (token: string) => onToken(token),
        "expired-callback": () => onToken(""),
        "error-callback": () => { setFailed(true); onToken(""); },
      });
    }).catch((error) => {
      console.warn("[chat] verification unavailable", error instanceof Error ? error.message : error);
      if (live) setFailed(true);
    });
    return () => {
      live = false;
      if (widget) win.turnstile?.remove(widget);
    };
  }, [siteKey, onToken]);
  return (
    <div className="chat-verify">
      <span>{failed ? "人机验证加载失败，请关闭对话后重试。" : "发送前请完成人机验证"}</span>
      <div ref={box} />
    </div>
  );
}

export default function Chat({ session: initial, saveSession, close }: Props): ReactElement | null {
  const [session, setSession] = useState(initial);
  const [messages, setMessages] = useState<Message[]>([]);
  const [presence, setPresence] = useState("正在连线…");
  const [needsHuman, setNeedsHuman] = useState(false);
  const [siteKey, setSiteKey] = useState("");
  const [human, setHuman] = useState("");
  const [round, setRound] = useState(0);
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [tick, setTick] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const cursor = useRef(0);

  const forget = useCallback((notice: string) => {
    saveSession(null);
    setSession(null);
    setMessages([]);
    cursor.current = 0;
    setError(notice);
  }, [saveSession]);

  const merge = useCallback((batch: Message[]) => {
    if (!batch.length) return;
    setMessages((items) => {
      const seen = new Set(items.map((m) => m.id));
      const fresh = batch.filter((m) => !seen.has(m.id));
      return fresh.length ? [...items, ...fresh].sort((a, b) => a.id - b.id) : items;
    });
  }, []);

  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    window.dispatchEvent(new Event("feedback-visibility"));
    return () => {
      sheet.close();
      window.dispatchEvent(new Event("feedback-visibility"));
    };
  }, []);

  // Presence and whether this visitor still has a 15-minute human pass.
  useEffect(() => {
    let controller: AbortController | null = null;
    async function status() {
      if (document.hidden) return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const response = await fetch("/api/chat/status" + (session ? "?sessionId=" + encodeURIComponent(session.sessionId) : ""), {
          headers: session ? { "X-Chat-Token": session.token } : {},
          cache: "no-store", credentials: "same-origin", signal: current.signal,
        });
        const data = await readReply(response);
        if (!response.ok || !data.ok) throw new Error(data.error || "status " + response.status);
        setOffline(false);
        setPresence(presenceText(data));
        setNeedsHuman(!!data.humanRequired && !data.humanVerified);
        if (session && data.exists === false) forget("上次对话已结束，可以重新留言。");
      } catch (failure) {
        if (current.signal.aborted) return;
        console.warn("[chat] status failed", failure instanceof Error ? failure.message : failure);
        setOffline(true);
      }
    }
    void status();
    const timer = setInterval(status, statusPollMs);
    document.addEventListener("visibilitychange", status);
    return () => {
      clearInterval(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", status);
    };
  }, [session, forget]);

  // New messages every 2.5 s while the panel is open and visible.
  useEffect(() => {
    if (!session) return;
    let pending: AbortController | null = null;
    async function poll() {
      if (pending || document.hidden || !session) return;
      const controller = new AbortController();
      pending = controller;
      try {
        const response = await fetch("/api/chat/messages?sessionId=" + encodeURIComponent(session.sessionId) + "&afterId=" + cursor.current, {
          headers: { "X-Chat-Token": session.token }, cache: "no-store", credentials: "same-origin", signal: controller.signal,
        });
        const data = await readReply(response);
        if (controller.signal.aborted) return;
        if (response.status === 403) return forget("对话凭证已失效，可以重新留言。");
        if (!response.ok || !data.ok) throw new Error(data.error || "messages " + response.status);
        if (data.exists === false) return forget("上次对话已结束，可以重新留言。");
        setOffline(false);
        setPresence(presenceText(data));
        const batch = data.messages || [];
        if (batch.length) {
          cursor.current = Math.max(cursor.current, batch[batch.length - 1].id);
          merge(batch);
        }
      } catch (failure) {
        if (controller.signal.aborted) return;
        console.warn("[chat] messages failed", failure instanceof Error ? failure.message : failure);
        setOffline(true);
      } finally {
        pending = null;
      }
    }
    void poll();
    const timer = setInterval(poll, openPollMs);
    document.addEventListener("visibilitychange", poll);
    return () => {
      clearInterval(timer);
      pending?.abort();
      document.removeEventListener("visibilitychange", poll);
    };
  }, [session, tick, forget, merge]);

  // The site key is only fetched when this visitor actually has to verify.
  useEffect(() => {
    if (!needsHuman || siteKey) return;
    const controller = new AbortController();
    fetch("/api/turnstile-key", { cache: "no-store", signal: controller.signal })
      .then(readReply)
      .then((data) => {
        const keyValue = String((data as { siteKey?: string }).siteKey || "").trim();
        if (keyValue) setSiteKey(keyValue);
        else setError("人机验证暂未就绪，请稍后再试。");
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        console.warn("[chat] turnstile key failed", failure instanceof Error ? failure.message : failure);
        setError("人机验证暂未就绪，请稍后再试。");
      });
    return () => controller.abort();
  }, [needsHuman, siteKey]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);

  const onToken = useCallback((token: string) => setHuman(token), []);

  // Pasting a screenshot, choosing a file and dropping a file all use the same checks.
  // Only the send button or Enter submits an attachment.
  const { getRootProps, getInputProps, open: chooseFile, isDragActive } = useDropzone({
    noClick: true, noKeyboard: true, multiple: false, disabled: busy,
    accept: Object.fromEntries(fileTypes.map((type) => [type, []])),
    minSize: 1, maxSize: fileLimit,
    onDrop(files, rejected) {
      const candidate = files[0];
      if (!candidate || rejected.length || !fileTypes.includes(candidate.type.toLowerCase())) {
        setFile(null);
        setError(rejected.length > 1 ? "一次只能添加一个附件。" : "请选择 20 MB 以内的常见格式图片或视频。");
        return;
      }
      setError("");
      setFile(candidate);
    },
  });

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!body.trim() && !file)) return;
    if (needsHuman && !human) return setError(siteKey ? "请先完成人机验证。" : "人机验证暂未就绪，请稍后再试。");
    const form = new FormData();
    if (session) {
      form.set("sessionId", session.sessionId);
      form.set("token", session.token);
    }
    form.set("body", body.trim());
    form.set("page", location.origin + location.pathname);
    if (file) form.set("image", file);
    const headers: Record<string, string> = {};
    if (session) headers["X-Chat-Token"] = session.token;
    if (human) headers["X-Turnstile-Token"] = human;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/chat/send", { method: "POST", headers, body: form, credentials: "same-origin" });
      const data = await readReply(response);
      if (!response.ok || !data.ok || !data.sessionId) {
        if (data.code?.startsWith("HUMAN_")) {
          setNeedsHuman(true);
          setHuman("");
          setRound((n) => n + 1);
        }
        if (response.status === 403 && !data.code && session) forget("对话凭证已失效，请重新发送。");
        setError(data.error || "暂时无法发送，请重试。");
        return;
      }
      if (data.token) {
        const next = { sessionId: data.sessionId, token: data.token };
        saveSession(next);
        setSession(next);
      }
      if (data.message) merge([data.message]);
      setPresence(presenceText(data));
      setNeedsHuman(false);
      setHuman("");
      setBody("");
      setFile(null);
      setTick((n) => n + 1);
    } catch (failure) {
      console.warn("[chat] send failed", failure instanceof Error ? failure.message : failure);
      setError("发送失败，请检查网络后重试。");
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <dialog ref={dialog} className="chat-sheet" aria-label="在线反馈" onCancel={close}
      onClick={(event) => { if (event.target === dialog.current) close(); }}>
      <div className="chat-room" {...getRootProps()}>
        <header>
          <span className="chat-mark"><MessagesSquare size={21} /></span>
          <div>
            <h2>在线反馈</h2>
            <div className="chat-presence" data-offline={offline}>{offline ? "暂时无法连线" : presence}</div>
          </div>
          <button type="button" aria-label="关闭对话" onClick={close}><X size={19} /></button>
        </header>
        {isDragActive && <div className="chat-drop" role="status"><CloudUpload />松开添加图片或视频</div>}
        <div className="chat-log" role="log" aria-label="消息记录" ref={list}>
          <p className="chat-welcome si-scroll">
            <span className="si-ink" aria-hidden="true" />
            <strong>祀</strong>
            管理员好，我是祀。报价有误、链接失效，或想推荐新渠道？发文字或截图就好，站长不在时也会留言保存。
          </p>
          {messages.map((m) => (
            <div key={m.id} className="chat-row" data-mine={m.sender === "user"}>
              <small>{m.sender === "admin" ? "站长" : "管理员"} · {time(m.createdAt)}</small>
              <div className={m.sender === "admin" ? "si-scroll" : "chat-user"}>
                {m.sender === "admin" && <span className="si-ink" aria-hidden="true" />}
                {m.body}{m.attKey && session && <Attachment session={session} message={m} />}
              </div>
            </div>
          ))}
        </div>
        {offline && <p role="status">连接中断，正在重试…</p>}
        {error && <p role="alert">{error}</p>}
        <form onSubmit={send}>
          {needsHuman && siteKey && <Verification key={round} siteKey={siteKey} onToken={onToken} />}
          {file && <div className="chat-pick">{file.name}<button type="button" onClick={() => setFile(null)}>移除</button></div>}
          <div className="chat-compose">
            <input {...getInputProps()} hidden />
            <button type="button" aria-label="添加图片或视频" title="添加图片或视频，最大 20 MB" disabled={busy} onClick={chooseFile}>
              <ImagePlus size={21} />
            </button>
            <textarea rows={1} aria-label="输入消息" placeholder="输入反馈或粘贴截图…"
              value={body} disabled={busy} maxLength={2000} onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
                }
              }} />
            <button type="submit" disabled={busy || (!body.trim() && !file)}>发送<SendHorizontal size={16} /></button>
          </div>
          <small className="chat-tip">支持拖入或粘贴附件，单个文件不超过 20 MB</small>
        </form>
      </div>
    </dialog>, document.body,
  );
}
