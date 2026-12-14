"use client";

import { useEffect } from "react";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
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
      </body>
    </html>
  );
}
