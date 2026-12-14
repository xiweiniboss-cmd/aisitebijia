"use client";

import { MessageCircle, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const Conversation = lazy(() => import("./Conversation").catch(() => ({
  default: () => <p className="p-6">加载对话失败，请刷新后重试。</p>,
})));

export function openFeedback() {
  window.dispatchEvent(new Event("open-feedback"));
}

// The header and the independently loaded pet share one status request.
let unread = 0;
function subscribe(notify: () => void) {
  window.addEventListener("feedback-unread", notify);
  return () => window.removeEventListener("feedback-unread", notify);
}

export function UnreadBadge() {
  const count = useSyncExternalStore(subscribe, () => unread, () => 0);
  if (!count) return null;
  return (
    <span className="absolute right-0 top-0 grid h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-xs font-bold text-white"
      aria-label={count + " 条未读回复"}>{count > 99 ? "99+" : count}</span>
  );
}

export function FeedbackLink() {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("open-feedback", show);
    return () => window.removeEventListener("open-feedback", show);
  }, []);

  useEffect(() => {
    const panel = dialog.current;
    if (open && panel) {
      panel.showModal();
      return () => panel.close();
    }

    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function status() {
      clearTimeout(timer);
      if (document.hidden || stopped) return;
      try {
        const response = await fetch("/api/chat?status=1", { cache: "no-store" });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (stopped) return;
        unread = data.unread;
        window.dispatchEvent(new Event("feedback-unread"));
        if (!data.active) return;
      } catch {
        // A temporarily unavailable inbox must never block browsing.
      }
      if (!stopped) timer = setTimeout(status, 15000);
    }
    void status();
    document.addEventListener("visibilitychange", status);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", status);
    };
  }, [open]);

  return (
    <>
      <button type="button" aria-label="在线反馈" aria-haspopup="dialog" onClick={openFeedback}
        className="relative inline-flex shrink-0 items-center gap-2 rounded-lg !bg-transparent !px-2 !text-[#c7d2df] hover:!text-[#54f2ce]">
        <MessageCircle size={18} />
        <span className="hidden sm:inline">反馈</span>
        <UnreadBadge />
      </button>
      {open && createPortal(
        <dialog ref={dialog} aria-label="在线反馈" onCancel={() => setOpen(false)}
          onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}
          className="m-auto w-[calc(100%-24px)] max-w-md rounded-2xl bg-[#101c2a] text-[#f3f8ff] shadow-2xl backdrop:bg-[#020812]/65">
          <div className="flex h-[min(620px,86dvh)] flex-col">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
              <div>
                <h2 className="font-bold">在线反馈</h2>
                <p className="mt-1 text-xs text-slate-300">站长回复后，可用此浏览器回来查看。</p>
              </div>
              <button type="button" aria-label="关闭对话" className="cursor-pointer rounded-lg p-2 hover:bg-white/10"
                onClick={() => setOpen(false)}><X size={20} /></button>
            </div>
            <Suspense fallback={<p className="p-6">正在加载对话…</p>}><Conversation /></Suspense>
          </div>
        </dialog>, document.body)}
    </>
  );
}
