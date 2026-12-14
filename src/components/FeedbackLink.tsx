import { MessageCircle } from "lucide-react";
import { Component, lazy, Suspense } from "react";

// The panel and its Turnstile loader are fetched on the first click only.
const Chat = lazy(() => import("./Chat").catch(() => ({ default: () => null })));
const key = "si-chat:v2";
const pollMs = 25000;
export type Session = { sessionId: string; token: string };
export type ChatStatus = { presence: string; unread: number };
type StatusBody = { ok?: boolean; adminOnline?: boolean; adminLastSeenMinutesAgo?: number | null; unreadUser?: number; exists?: boolean };
let memory: Session | null = null;

export function readSession(): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (typeof value?.sessionId === "string" && typeof value.token === "string") return value;
  } catch { /* Private browsing may disable storage. */ }
  return memory;
}

export function saveSession(value: Session | null) {
  memory = value;
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch { /* Keep the session in memory. */ }
}

// Same wording as the parse sites' pet (allfeedback pet-chat.js).
export function presenceText(data: StatusBody) {
  if (data.adminOnline) return "站长在线";
  const minutes = data.adminLastSeenMinutesAgo;
  if (typeof minutes !== "number" || !Number.isFinite(minutes)) return "站长暂离";
  if (minutes < 1) return "站长刚刚在线";
  if (minutes < 60) return "站长 " + minutes + " 分钟前在线";
  if (minutes < 1440) return "站长 " + Math.floor(minutes / 60) + " 小时前在线";
  return "站长 " + Math.floor(minutes / 1440) + " 天前在线";
}

type State = { open: boolean; failed: boolean; unread: number };

// Only the header owns the drawer and the closed-state status poll. The pet
// listens for "feedback-status" and asks for a refresh with "feedback-status-refresh".
export class FeedbackLink extends Component<object, State> {
  state: State = { open: false, failed: false, unread: 0 };
  timer: ReturnType<typeof setInterval> | undefined;
  pending: AbortController | null = null;

  open = () => this.setState({ open: true, unread: 0 });

  close = () => {
    this.setState({ open: false });
    // The panel marked replies read; let the pet and badge catch up.
    setTimeout(() => void this.refresh(true), 300);
  };

  refresh = async (force = false) => {
    if (document.hidden || this.state.open) return;
    const session = readSession();
    // Visitors who never wrote don't poll; the pet bubble asks once for presence.
    if (!session && force !== true) return;
    this.pending?.abort();
    const controller = new AbortController();
    this.pending = controller;
    let status: ChatStatus;
    try {
      const response = await fetch("/api/chat/status" + (session ? "?sessionId=" + encodeURIComponent(session.sessionId) : ""), {
        headers: session ? { "X-Chat-Token": session.token } : {},
        cache: "no-store", credentials: "same-origin", signal: controller.signal,
      });
      const data: StatusBody = await response.json();
      if (!response.ok || !data.ok) throw new Error("status " + response.status);
      if (session && data.exists === false) saveSession(null);
      status = { presence: presenceText(data), unread: Number(data.unreadUser) || 0 };
    } catch (error) {
      if (controller.signal.aborted) return;
      console.warn("[feedback] status unavailable", error instanceof Error ? error.message : error);
      status = { presence: "暂时无法连线", unread: this.state.unread };
    } finally {
      if (this.pending === controller) this.pending = null;
    }
    if (this.state.open) return;
    this.setState({ unread: status.unread });
    window.dispatchEvent(new CustomEvent<ChatStatus>("feedback-status", { detail: status }));
  };

  onVisible = () => { if (!document.hidden) void this.refresh(); };
  onAsk = () => void this.refresh(true);

  componentDidMount() {
    window.addEventListener("open-feedback-chat", this.open);
    window.addEventListener("feedback-status-refresh", this.onAsk);
    document.addEventListener("visibilitychange", this.onVisible);
    try { localStorage.removeItem("si-chat:v1"); } catch { /* storage unavailable */ }
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), pollMs);
  }

  componentWillUnmount() {
    window.removeEventListener("open-feedback-chat", this.open);
    window.removeEventListener("feedback-status-refresh", this.onAsk);
    document.removeEventListener("visibilitychange", this.onVisible);
    clearInterval(this.timer);
    this.pending?.abort();
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { open, failed, unread } = this.state;
    return (
      <>
        <button type="button" className="feedback-link" aria-haspopup="dialog" onClick={this.open}
          aria-label={unread ? "反馈，" + unread + " 条新回复" : undefined}>
          <MessageCircle size={16} />反馈
          {unread > 0 && <b className="feedback-badge" aria-hidden="true">{Math.min(99, unread)}</b>}
        </button>
        {open && !failed && (
          <Suspense fallback={null}>
            <Chat session={readSession()} saveSession={saveSession} close={this.close} />
          </Suspense>
        )}
      </>
    );
  }
}
