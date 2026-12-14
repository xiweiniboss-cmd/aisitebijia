import { useEffect, useState } from "react";

export function useOffers<T>(url: string, enabled: boolean, scope: "product" | "catalog") {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(scope === "product" && enabled);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();

    async function loadOffers() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(url, {
          signal: controller.signal,
        });

        if (!response.ok) throw new Error("报价数据暂时无法加载，请稍后刷新");

        setData((await response.json()) as T);
      } catch (currentError) {
        if (controller.signal.aborted) return;
        if (scope === "catalog") setData(null);
        setError(currentError instanceof Error ? currentError.message : "报价加载失败");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadOffers();

    return () => controller.abort();
  }, [url, enabled, retry, scope]);

  return { data, loading, error, reload: () => setRetry((value) => value + 1) };
}
