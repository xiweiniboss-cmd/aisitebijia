"use client";

import { useEffect, useMemo, useState } from "react";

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

// Probe every script the page references, right after the error, so a screenshot
// shows which module URL fails on this device and why (network vs. module map).
async function probeModules(): Promise<string[]> {
  const urls = new Set<string>();
  document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]').forEach(l => l.href && urls.add(l.href));
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach(sc => sc.src && urls.add(sc.src));
  performance.getEntriesByType("resource").forEach(e => { if (e.name.includes("/_next/static/") && e.name.endsWith(".js")) urls.add(e.name); });
  const list = Array.from(urls).filter(u => u.includes("/_next/static/"));
  const bad: string[] = [];
  let ok = 0;
  const short = (u: string) => u.replace(location.origin + "/_next/static/", "");
  for (const u of list) {
    const parts: string[] = [];
    try {
      const res = await fetch(u, { credentials: "same-origin" });
      const type = res.headers.get("content-type") || "";
      const text = await res.text();
      if (!res.ok || !/javascript/i.test(type) || text.length < 20) parts.push("fetch " + res.status + " " + type.slice(0, 24) + " len=" + text.length + " " + JSON.stringify(text.slice(0, 40)));
    } catch (e) { parts.push("fetch threw " + (e as Error).name + ": " + (e as Error).message); }
    try { await import(/* webpackIgnore: true */ /* @vite-ignore */ u); } catch (e) { parts.push("import threw " + (e as Error).name + ": " + (e as Error).message); }
    if (parts.length) bad.push(short(u) + " -> " + parts.join(" | ")); else ok++;
  }
  const entries = performance.getEntriesByType("resource").filter(e => e.name.includes("/_next/static/")) as PerformanceResourceTiming[];
  const odd = entries.filter(e => (e.responseStatus && e.responseStatus >= 400) || (e.duration > 4000)).map(e => short(e.name) + " status=" + (e.responseStatus ?? "?") + " dur=" + Math.round(e.duration));
  return ["probe: " + ok + "/" + list.length + " chunks ok", ...bad.map(b => "BAD " + b), ...odd.map(o => "ODD " + o)];
}

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [probe, setProbe] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    probeModules().then(lines => { if (live) setProbe(lines); }, e => { if (live) setProbe(["probe failed: " + String(e)]); });
    return () => { live = false; };
  }, []);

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
  ...(probe ? probe : ["probe: running…"]),
].join("\n")}
          </pre>
        )}
      </body>
    </html>
  );
}
