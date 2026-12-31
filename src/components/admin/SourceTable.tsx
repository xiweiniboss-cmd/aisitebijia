import { Check, Trash2, Loader2, RefreshCcw, TerminalSquare } from "lucide-react";
import { type Source } from "@/lib/types";
import { formatRelativeTime } from "@/lib/utils";
import { type RowFeedback, rowFeedbackClass } from "./controls";
import {
  collectionMethodLabel,
  collectorKindLabel,
  sourceHealthLabel,
  sourceHealthClass,
  resolvedCollectorKind,
  resolvedCollectionMethod,
  sourceNeedsBrowser,
  sourceNeedsCollector,
  sourceHasIssue,
} from "./sources";

type SourceActions = {
  onToggleSelect: (id: string) => void;
  onRetry: (source: Source) => void;
  onCopyBrowserCommand: (source: Source) => void;
  onCopyCollectorContext: (source: Source) => void;
  onToggleEnabled: (source: Source) => void;
  onDeleteSource: (source: Source) => void;
};

export function SourceTable({
  groups,
  offerCountBySource,
  loadingAction,
  feedback,
  selectedIds,
  ...actions
}: {
  groups: Array<{ label: string; sources: Source[] }>;
  offerCountBySource: Map<string, number>;
  loadingAction: string | null;
  feedback: RowFeedback | null;
  selectedIds: Set<string>;
} & SourceActions) {
  return (
    <div className="admin-sources overflow-hidden rounded-lg border border-[#adb3b4]/20">
      <div className="admin-source-head hidden grid-cols-[28px_1fr_70px_110px_110px_150px_240px] gap-3 border-b border-[#adb3b4]/20 bg-[#f2f4f4] px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#5a6061] md:grid">
        <span />
        <span>来源</span>
        <span>报价</span>
        <span>采集方式</span>
        <span>健康</span>
        <span>最近采集</span>
        <span>操作</span>
      </div>
      <div className="divide-y divide-[#adb3b4]/15">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="bg-[#f2f4f4] px-3 py-2 text-xs font-semibold text-[#5a6061]">
              {group.label} · {group.sources.length} 个
            </div>
            {group.sources.map((source) => (
              <SourceTableRow
                key={source.id}
                source={source}
                offerCount={offerCountBySource.get(source.id) || 0}
                loading={loadingAction === `collect-source-${source.id}` || loadingAction === "batch-collect-sources"}
                toggleLoading={loadingAction === `toggle-source-${source.id}`}
                deleteLoading={loadingAction === `delete-source-${source.id}`}
                feedback={feedback?.id === source.id ? feedback : null}
                selected={selectedIds.has(source.id)}
                {...actions}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function SourceTableRow({
  source,
  offerCount,
  loading,
  toggleLoading,
  deleteLoading,
  feedback,
  selected,
  onToggleSelect,
  onRetry,
  onCopyBrowserCommand,
  onCopyCollectorContext,
  onToggleEnabled,
  onDeleteSource,
}: {
  source: Source;
  offerCount: number;
  loading: boolean;
  toggleLoading: boolean;
  deleteLoading: boolean;
  feedback: RowFeedback | null;
  selected: boolean;
} & SourceActions) {
  const displayMethod = resolvedCollectionMethod(source);
  const displayCollector = resolvedCollectorKind(source);
  const needsBrowser = sourceNeedsBrowser(source);
  const needsCollector = sourceNeedsCollector(source);
  const canHttpRetry = source.enabled && displayMethod === "http" && !needsCollector;
  const hasIssue = sourceHasIssue(source);

  return (
    <div className={`px-3 py-3 transition-colors ${selected ? "bg-[#e8f3ec]/30" : "bg-white"}`}>
      <div className="admin-source-row">
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`选择 ${source.name}`}
          onClick={() => onToggleSelect(source.id)}
          className={`flex h-5 w-5 items-center justify-center rounded border transition-colors ${
            selected
              ? "border-[#2f7a4b] bg-[#2f7a4b] text-white"
              : "border-[#adb3b4]/40 hover:border-[#2d3435]"
          }`}
        >
          {selected && <Check size={12} strokeWidth={3} />}
        </button>
        <div className="min-w-0">
          <p className="font-medium text-[#2d3435]">{source.name}</p>
          <a
            href={source.entryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 block truncate text-xs text-[#60737f] transition-colors hover:text-[#47657a]"
          >
            {source.entryUrl}
          </a>
          {source.lastError && <p className="mt-1 line-clamp-2 text-xs text-[#9b3328]">{source.lastError}</p>}
        </div>
        <span className="text-sm font-medium text-[#5a6061]">
          <span className="mr-1 text-xs text-[#60737f] md:hidden">报价</span>
          {offerCount}
        </span>
        <span className="text-xs leading-5 text-[#5a6061]">
          <span className="block text-sm">{collectionMethodLabel(displayMethod)}</span>
          <span className="block text-[#60737f]">{collectorKindLabel(displayCollector || "auto")}</span>
        </span>
        <span className={sourceHealthClass(source)}>{sourceHealthLabel(source)}</span>
        <span className="text-xs leading-5 text-[#60737f]">
          {source.lastSuccessAt ? `确认 ${formatRelativeTime(source.lastSuccessAt)}` : source.lastCheckedAt ? "未确认成功" : "未采集"}
          {source.lastCheckedAt && <span className="block">检查 {formatRelativeTime(source.lastCheckedAt)}</span>}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {canHttpRetry ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => onRetry(source)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors disabled:opacity-60 ${
                hasIssue
                  ? "admin-primary text-white"
                  : "border border-[#adb3b4]/30 bg-white text-[#5a6061] hover:bg-[#f2f4f4]"
              }`}
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
              {hasIssue ? "重试" : "重采"}
            </button>
          ) : null}
          {needsBrowser ? (
            <button
              type="button"
              onClick={() => onCopyBrowserCommand(source)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4]"
            >
              <TerminalSquare size={14} />
              本机采集
            </button>
          ) : null}
          {needsCollector ? (
            <>
              <span className="rounded-full bg-[#fff7e8] px-2.5 py-1 text-xs font-medium text-[#7a541b]">
                需补采集器
              </span>
              <button
                type="button"
                onClick={() => onCopyCollectorContext(source)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 text-xs font-medium text-[#7a541b] transition-colors hover:bg-[#fff7e8]"
              >
                <TerminalSquare size={14} />
                复制上下文
              </button>
            </>
          ) : null}
          <button
            type="button"
            disabled={toggleLoading}
            onClick={() => onToggleEnabled(source)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4] disabled:opacity-60"
          >
            {toggleLoading ? <Loader2 size={14} className="animate-spin" /> : null}
            {source.enabled ? "停用" : "启用"}
          </button>
          <button
            type="button"
            disabled={deleteLoading}
            onClick={() => onDeleteSource(source)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#9b3328]/20 bg-white px-3 text-xs font-medium text-[#9b3328] transition-colors hover:bg-[#fbe9e7] disabled:opacity-60"
          >
            {deleteLoading ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            删除
          </button>
        </div>
      </div>
      {feedback ? (
        <div className={`mt-2 rounded-lg px-3 py-2 text-xs ${rowFeedbackClass(feedback.type)}`}>
          {feedback.text}
        </div>
      ) : null}
    </div>
  );
}
