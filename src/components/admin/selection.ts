import { useCallback, useEffect, useState } from "react";
import type { RowFeedback } from "./controls";

export function useRowFeedback() {
  const [rowFeedback, setRowFeedback] = useState<RowFeedback | null>(null);
  useEffect(() => {
    if (rowFeedback) {
      const timer = window.setTimeout(() => setRowFeedback(null), 4000);
      return () => window.clearTimeout(timer);
    }
  }, [rowFeedback]);

  const showRowFeedback = useCallback((id: string, type: RowFeedback["type"], text: string) => {
    setRowFeedback({ id, type, text });
  }, []);

  return [rowFeedback, showRowFeedback] as const;
}

export function toggleId(previous: Set<string>, id: string) {
  const next = new Set(previous);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
