import type { Metadata } from "next";
import { GoogleAnalytics } from "@/components/GoogleAnalytics";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "可乐AI比价", template: "%s | 可乐AI比价" },
  description: "可乐AI比价聚合多渠道 AI 订阅报价，比较有货最低价、库存和更新时间，直达原始渠道。",
  applicationName: "可乐AI比价",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: ["/icon.svg"],
  },
};

// Run before hydration. A restored tab can still reference a removed build's
// entry script. A new document also resets the browser's failed module map.
const recoverAssets = `(() => {
  if (location.pathname !== "/" && !location.pathname.startsWith("/products/")) return;
  const url = new URL(location.href);
  if (url.searchParams.has("__asset_retry")) {
    url.searchParams.delete("__asset_retry");
    try { history.replaceState(history.state, "", url.href); } catch {}
    return;
  }
  let retrying = false;
  function retry() {
    if (retrying || !navigator.onLine) return;
    retrying = true;
    const current = new URL(location.href);
    current.searchParams.set("__asset_retry", "1");
    location.replace(current.href);
  }
  window.addEventListener("bijia:module-error", retry, { once: true });
  window.addEventListener("error", event => {
    const script = event.target;
    if (script instanceof HTMLScriptElement && script.src && script.src.indexOf(location.origin + "/_next/static/") === 0) retry();
  }, true);
  window.addEventListener("unhandledrejection", event => {
    const msg = String((event.reason && (event.reason.message || event.reason)) || "");
    if (/Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(msg)) retry();
  }, { once: true });
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full antialiased" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: recoverAssets }} /></head>
      <body className="min-h-full flex flex-col">
        {children}
        <GoogleAnalytics />
      </body>
    </html>
  );
}
