import type { Metadata } from "next";
import { GoogleAnalytics } from "@/components/GoogleAnalytics";
import "./globals.css";
import "./appearance.css";

export const metadata: Metadata = {
  title: { default: "可乐AI比价", template: "%s | 可乐AI比价" },
  description: "可乐AI比价聚合多渠道 AI 订阅报价，比较有货最低价、库存和更新时间，直达原始渠道。",
  applicationName: "可乐AI比价",
  icons: {
    shortcut: ["/favicon.ico?v=2"],
    icon: [
      { url: "/kele-32.png", type: "image/png", sizes: "32x32" },
      { url: "/kele-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon.svg?v=2", type: "image/svg+xml", sizes: "any" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=2", type: "image/png", sizes: "180x180" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full antialiased" suppressHydrationWarning>
      <head>
        {/* Browsers ignore manifests streamed into the body on dynamic product pages. */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="apple-mobile-web-app-title" content="可乐AI比价" />
        {/* Gate the SSR intro before first paint, including history restores and anchor links. */}
        <script dangerouslySetInnerHTML={{ __html:
          'if(location.pathname==="/"&&!location.hash&&performance.getEntriesByType("navigation")[0]?.type!=="back_forward")document.documentElement.dataset.homeIntro="pending";' +
          'try{if(sessionStorage.getItem("kele-deck-folded")==="1"){document.documentElement.dataset.deckFolded="";delete document.documentElement.dataset.homeIntro}}catch{}' +
          'try{const skin=localStorage.getItem("kele-skin");if(skin==="dark"||skin==="si")document.documentElement.dataset.skin=skin}catch{}'
        }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <GoogleAnalytics />
      </body>
    </html>
  );
}
