import { Check, Copy, Loader2, RefreshCcw, Store, TerminalSquare, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { Source } from "@/lib/types";
import { Panel, type Message } from "./controls";
import { request } from "./request";
import { SourceTable } from "./SourceTable";
import {
  buildBrowserCollectCommand, buildSourceCollectCommand, buildSourceCollectorContext,
  groupSources, resolvedCollectionMethod, sourceNeedsCollector,
} from "./sources";
import { useRowFeedback, toggleId } from "./selection";

type Props = {
  sources: Source[];
  selectedSourceIds: Set<string>;
  setSelectedSourceIds: Dispatch<SetStateAction<Set<string>>>;
  offerCountBySource: Map<string, number>;
  setGlobalMessage: (message: Message) => void;
  onUpdated: (updates: Record<string, Source>) => void;
  onDeleted: (ids: Set<string>) => void;
};

export function SourcesPanel({
  sources, selectedSourceIds, setSelectedSourceIds, offerCountBySource, setGlobalMessage, onUpdated, onDeleted,
}: Props) {
  const router = useRouter();
  const [rowFeedback, showRowFeedback] = useRowFeedback();
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const sourceGroups = useMemo(() => groupSources(sources), [sources]);
  const selectedSources = useMemo(
    () => sources.filter((source) => selectedSourceIds.has(source.id)),
    [selectedSourceIds, sources],
  );

  async function runSourceCollection(source: Source): Promise<{ ok: boolean; offers?: number; message?: string }> {
    const json = await request(`/api/cron/collect-prices?source=${encodeURIComponent(source.id)}`);
    const summary = Array.isArray(json.summary) ? json.summary[0] : null;

    if (json.ok && summary?.status === "success") {
      return { ok: true, offers: summary.offers || 0 };
    }

    return {
      ok: false,
      message: summary?.message || json.message || "重采失败。",
    };
  }

  async function collectSource(source: Source) {
    setLoadingAction(`collect-source-${source.id}`);
    showRowFeedback(source.id, "info", `正在重采「${source.name}」...`);

    try {
      const result = await runSourceCollection(source);
      if (result.ok) {
        showRowFeedback(source.id, "success", `重采成功：采集到 ${result.offers || 0} 条报价。`);
      } else {
        showRowFeedback(source.id, "error", result.message || "重采失败。");
      }
      router.refresh();
    } catch (error) {
      showRowFeedback(source.id, "error", error instanceof Error ? error.message : "网络错误。");
    } finally {
      setLoadingAction(null);
    }
  }

  async function batchCollectSelectedSources() {
    const targets = selectedSources.filter(
      (source) =>
        source.enabled &&
        resolvedCollectionMethod(source) === "http" &&
        !sourceNeedsCollector(source),
    );
    if (!targets.length) {
      setGlobalMessage({ type: "error", text: "没有可自动重采的已选渠道。" });
      return;
    }

    setLoadingAction("batch-collect-sources");
    setGlobalMessage({ type: "info", text: `正在重采 ${targets.length} 个渠道...` });

    let success = 0;
    let totalOffers = 0;

    for (const source of targets) {
      const result = await runSourceCollection(source);
      if (result.ok) {
        success++;
        totalOffers += result.offers || 0;
      }
    }

    const failed = targets.length - success;
    setLoadingAction(null);
    setGlobalMessage({
      type: failed ? "info" : "success",
      text: `批量重采完成：${success}/${targets.length} 个成功，共 ${totalOffers} 条报价。${failed ? `失败 ${failed} 个。` : ""}`,
    });
    router.refresh();
  }

  async function copySourceText(source: Source, text: string, success: string) {
    try {
      await navigator.clipboard.writeText(text);
      showRowFeedback(source.id, "success", success);
    } catch {
      showRowFeedback(source.id, "error", text);
    }
  }

  async function copySelectedSources(context: boolean) {
    if (!selectedSources.length) return;
    const text = context
      ? selectedSources.map(buildSourceCollectorContext).join("\n\n---\n\n")
      : selectedSources.map((source) => `# ${source.name}\n${buildSourceCollectCommand(source)}`).join("\n\n");
    const label = context ? "采集器上下文" : "采集命令";
    try {
      await navigator.clipboard.writeText(text);
      setGlobalMessage({ type: "success", text: `已复制 ${selectedSources.length} 个渠道的${label}。` });
    } catch {
      setGlobalMessage({ type: "error", text });
    }
  }

  async function changeEnabled(targets: Source[], enabled: boolean, batch: boolean) {
    if (!targets.length) return;
    const verb = enabled ? "启用" : "停用";
    setLoadingAction(batch ? (enabled ? "batch-enable-sources" : "batch-disable-sources") : `toggle-source-${targets[0].id}`);
    const updates: Record<string, Source> = {};
    for (const { id } of targets) {
      const result = await request("/api/admin/sources", { id, enabled }, "PATCH");
      const ok = result.ok && result.source;
      if (ok) updates[id] = result.source;
      if (!batch) showRowFeedback(id, ok ? "success" : "error", ok ? `渠道已${verb}。` : result.message || "更新渠道失败。");
    }
    onUpdated(updates);
    setLoadingAction(null);
    if (batch) {
      const success = Object.keys(updates).length;
      setGlobalMessage({
        type: success === targets.length ? "success" : "info",
        text: `${verb}完成：${success}/${targets.length} 个渠道成功。`,
      });
      router.refresh();
    }
  }

  async function deleteSources(targets: Source[], batch: boolean) {
    if (!targets.length) return;
    const label = batch ? `${targets.length} 个渠道源` : `「${targets[0].name}」这个渠道源`;
    if (!window.confirm(`确定删除${label}吗？历史报价会保留。`)) return;

    setLoadingAction(batch ? "batch-delete-sources" : `delete-source-${targets[0].id}`);
    const deleted = new Set<string>();
    for (const { id } of targets) {
      const result = await request("/api/admin/sources", { id, deleteOffers: false }, "DELETE");
      if (result.ok) deleted.add(id);
      else if (!batch) showRowFeedback(id, "error", result.message || "删除渠道失败。");
    }
    setLoadingAction(null);
    if (batch || deleted.size) {
      setGlobalMessage({
        type: deleted.size === targets.length ? "success" : "info",
        text: batch ? `批量删除完成：${deleted.size}/${targets.length} 个渠道成功。` : `已删除渠道源「${targets[0].name}」。`,
      });
    }
    if (deleted.size) {
      onDeleted(deleted);
      setSelectedSourceIds((prev) => new Set([...prev].filter((id) => !deleted.has(id))));
      router.refresh();
    }
  }

  const allSelected = sources.length > 0 && sources.every((source) => selectedSourceIds.has(source.id));
  const toggleAllSources = () => {
    if (allSelected) {
      setSelectedSourceIds(new Set());
    } else {
      setSelectedSourceIds(new Set(sources.map((source) => source.id)));
    }
  };

  return (
    <div role="tabpanel" id="tabpanel-sources" aria-labelledby="admin-tab-sources">
      <Panel title="总渠道源" icon={<Store size={17} />}>
        <div className="admin-toolbar mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleAllSources}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4]"
          >
            <Check size={14} />
            {allSelected ? "取消全选" : "全选渠道"}
          </button>
          <button
            type="button"
            onClick={batchCollectSelectedSources}
            disabled={!selectedSourceIds.size || loadingAction === "batch-collect-sources"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg admin-primary px-3 text-xs font-medium text-white transition-colors disabled:opacity-50"
          >
            {loadingAction === "batch-collect-sources" ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
            批量重采
          </button>
          <button
            type="button"
            onClick={() => copySelectedSources(false)}
            disabled={!selectedSourceIds.size}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4] disabled:opacity-50"
          >
            <TerminalSquare size={14} />
            复制采集命令
          </button>
          <button
            type="button"
            onClick={() => copySelectedSources(true)}
            disabled={!selectedSourceIds.size}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4] disabled:opacity-50"
          >
            <Copy size={14} />
            复制上下文
          </button>
          <button
            type="button"
            onClick={() => changeEnabled(selectedSources, false, true)}
            disabled={!selectedSourceIds.size || loadingAction === "batch-disable-sources"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4] disabled:opacity-50"
          >
            停用
          </button>
          <button
            type="button"
            onClick={() => changeEnabled(selectedSources, true, true)}
            disabled={!selectedSourceIds.size || loadingAction === "batch-enable-sources"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4] disabled:opacity-50"
          >
            启用
          </button>
          <button
            type="button"
            onClick={() => deleteSources(selectedSources, true)}
            disabled={!selectedSourceIds.size || loadingAction === "batch-delete-sources"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#9b3328]/20 bg-white px-3 text-xs font-medium text-[#9b3328] transition-colors hover:bg-[#fbe9e7] disabled:opacity-50"
          >
            <Trash2 size={14} />
            删除
          </button>
          {selectedSourceIds.size > 0 && (
            <span className="text-xs text-[#60737f]">已选 {selectedSourceIds.size} 个</span>
          )}
        </div>
        <SourceTable
          groups={sourceGroups}
          offerCountBySource={offerCountBySource}
          loadingAction={loadingAction}
          feedback={rowFeedback}
          selectedIds={selectedSourceIds}
          onToggleSelect={(id) => setSelectedSourceIds((prev) => toggleId(prev, id))}
          onRetry={collectSource}
          onCopyBrowserCommand={(source) => copySourceText(source, buildBrowserCollectCommand(source), "已复制本机浏览器采集命令。")}
          onCopyCollectorContext={(source) => copySourceText(source, buildSourceCollectorContext(source), "已复制采集器开发上下文。")}
          onToggleEnabled={(source) => changeEnabled([source], !source.enabled, false)}
          onDeleteSource={(source) => deleteSources([source], false)}
        />
      </Panel>
    </div>
  );
}
