"use client";

import { useEffect, useMemo } from "react";

type Diag = { name?: string; message?: string; digest?: string; stack?: string[]; ua?: string; url?: string; at?: string; recent?: string[] };

// Diagnostic build: show the error that reached global-error so a screenshot
// from the user's Safari tells us the real cause. Recent client errors are
// collected from the moment this chunk loads.
declare global {
  interface Window { __bijiaDiag?: string[] }
}

function record(line: string) {
  try {
    const list = (window.__bijiaDiag ||= []);
    list.push(new Date().toISOString().slice(11, 23) + " " + line.slice(0, 300));
    if (list.length > 8) list.shift();
  } catch { /* ignore */ }
}

if (typeof window !== "undefined" && !(window as Window & { __bijiaDiagHooked?: boolean }).__bijiaDiagHooked) {
  (window as Window & { __bijiaDiagHooked?: boolean }).__bijiaDiagHooked = true;
  window.addEventListener("error", event => {
    const target = event.target as (HTMLElement & { src?: string; href?: string }) | null;
    if (target && target !== (window as unknown) && (target.src || target.href)) record("resource " + target.tagName + " " + (target.src || target.href));
    else record("error " + (event.message || "") + " @" + (event.filename || "") + ":" + (event.lineno || ""));
  }, true);
  window.addEventListener("unhandledrejection", event => {
    const reason = event.reason as { name?: string; message?: string } | undefined;
    record("rejection " + (reason && reason.name ? reason.name + ": " + reason.message : String(reason)));
  });
}

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const diag = useMemo<Diag>(() => {
    let stack: string[] = [];
    try { stack = String(error?.stack || "").split("\n").map(s => s.trim()).filter(Boolean).slice(0, 6); } catch { /* ignore */ }
    if (typeof window === "undefined") return { name: error?.name, message: error?.message, digest: error?.digest, stack };
    record("global-error " + (error?.name ?? "") + ": " + (error?.message ?? ""));
    return {
      name: error?.name,
      message: error?.message,
      digest: error?.digest,
      stack,
      ua: navigator.userAgent,
      url: location.pathname + location.search,
      at: new Date().toISOString(),
      recent: (window.__bijiaDiag || []).slice(),
    };
  }, [error]);

  useEffect(() => {
    // Dynamic imports reject promises rather than raising a script element error.
    if (!error.digest && (error.name === "ChunkLoadError" ||
      /Importing a module script failed|Failed to fetch dynamically imported module|Loading chunk .* failed/i.test(error.message))) {
      window.dispatchEvent(new Event("bijia:module-error"));
    }
  }, [error]);

  return (
    <html lang="zh-CN">
      <body style={{ margin: "15vh auto", maxWidth: 360, padding: 20, fontFamily: "system-ui" }}>
        <h1>页面暂时无法加载</h1>
        <p>请检查网络连接后重试。</p>
        <button onClick={() => location.reload()}>重新加载</button>
        {error.digest && <p>错误编号 {error.digest}</p>}
        {diag && (
          <pre data-diag="global-error" style={{ marginTop: 16, color: "#8a8a8a", fontSize: 11, lineHeight: 1.45, whiteSpace: "pre-wrap", wordBreak: "break-all", textAlign: "left", fontFamily: "ui-monospace, Menlo, monospace" }}>
{[
  "name: " + (diag.name ?? "-"),
  "message: " + (diag.message ?? "-"),
  "digest: " + (diag.digest ?? "-"),
  ...(diag.stack && diag.stack.length ? ["stack:", ...diag.stack.map(s => "  " + s)] : []),
  "url: " + diag.url,
  "at: " + diag.at,
  "ua: " + diag.ua,
  ...(diag.recent && diag.recent.length ? ["recent:", ...diag.recent.map(s => "  " + s)] : []),
].join("\n")}
          </pre>
        )}
      </body>
    </html>
  );
}
