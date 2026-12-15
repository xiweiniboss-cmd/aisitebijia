import type { Metadata } from "next";
import { GoogleAnalytics } from "@/components/GoogleAnalytics";
import "./globals.css";
import "./appearance.css";

export const metadata: Metadata = {
  title: { default: "可乐AI比价", template: "%s | 可乐AI比价" },
  description: "可乐AI比价聚合多渠道 AI 订阅报价，比较有货最低价、库存和更新时间，直达原始渠道。",
  applicationName: "可乐AI比价",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    shortcut: ["/icon.svg"],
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
        <script dangerouslySetInnerHTML={{ __html:
          'try{if(localStorage.getItem("kele-skin")==="dark")document.documentElement.dataset.skin="dark"}catch{}'
        }} />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <GoogleAnalytics />
      </body>
    </html>
  );
}
