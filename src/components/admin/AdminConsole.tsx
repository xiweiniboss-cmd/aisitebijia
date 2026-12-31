"use client";

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Database,
  FileInput,
  History,
  Inbox,
  Loader2,
  Plus,
  RefreshCcw,
  Search,
  Store,
  TerminalSquare,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  type AdminSummary,
  type ChannelSubmission,
  type CollectionMethod,
  type CollectorKind,
  type Source,
} from "@/lib/types";
import { formatRelativeTime, stringMeta } from "@/lib/utils";
import { request } from "./request";
import { SubmissionCard } from "./SubmissionCard";
import { SourcesPanel } from "./SourcesPanel";
import { ManualPanel } from "./ManualPanel";
import { useRowFeedback, toggleId } from "./selection";
import { RecentRunsPanel } from "./RecentRunsPanel";
import {
  type Message,
  Panel,
  MessageBox,
  EmptyState,
  ActionRow,
  Divider,
} from "./controls";
import {
  safeDomain,
  isRunnableCollector,
} from "./sources";
import {
  type ProbeResult,
  filterSubmissions,
  collectionMethodMeta,
  collectorKindMeta,
  omitKey,
  isAlreadyHandled,
  replaceSubmission,
  isCollectorTodo,
  buildCollectorContext,
  suggestedSourceIdForSubmission,
  probeResultFromMeta,
} from "./submissions";

type AdminTab = "review" | "todo" | "history" | "collect" | "sources" | "manual" | "logs";

export function AdminConsole({ data }: { data: AdminSummary }) {
  const [globalMessage, setGlobalMessage] = useState<Message | null>(null);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState(data.pendingSubmissions);
  const [probeResults, setProbeResults] = useState<Record<string, ProbeResult>>({});
  const [activeTab, setActiveTab] = useState<AdminTab>("review");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [rowFeedback, showRowFeedback] = useRowFeedback();
  const [historySubmissions, setHistorySubmissions] = useState<ChannelSubmission[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedSourceIds, setSelectedSourceIds] = useState<Set<string>>(new Set());
  const [sourcePatches, setSourcePatches] = useState<Record<string, Partial<Source>>>({});
  const [deletedSourceIds, setDeletedSourceIds] = useState<Set<string>>(new Set());
  const reviewSubmissions = useMemo(
    () => submissions.filter((s) => !isCollectorTodo(s)),
    [submissions],
  );
  const collectorTodoSubmissions = useMemo(
    () => submissions.filter(isCollectorTodo),
    [submissions],
  );
  const sources = useMemo(
    () =>
      data.sources
        .filter((source) => !deletedSourceIds.has(source.id))
        .map((source) => ({ ...source, ...(sourcePatches[source.id] || {}) })),
    [data.sources, deletedSourceIds, sourcePatches],
  );
  const sourceById = useMemo(
    () => new Map(sources.map((s) => [s.id, s])),
    [sources],
  );

  const filteredReview = useMemo(() => filterSubmissions(reviewSubmissions, searchQuery), [reviewSubmissions, searchQuery]);
  const filteredTodo = useMemo(() => filterSubmissions(collectorTodoSubmissions, searchQuery), [collectorTodoSubmissions, searchQuery]);

  const approvableSubmissionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of filteredReview) {
      const meta = s.parsedMeta || {};
      const probe = probeResults[s.id] || probeResultFromMeta(s.parsedMeta || {});
      const existing = sourceById.get(suggestedSourceIdForSubmission(s) || "");
      const suggestedCollector = collectorKindMeta(meta, "suggested_collector_kind");
      if (existing || (probe?.status === "success" && probe.offerCount > 0) || isRunnableCollector(suggestedCollector)) {
        ids.add(s.id);
      }
    }
    return ids;
  }, [filteredReview, probeResults, sourceById]);

  const summary = useMemo(
    () => [
      { label: "渠道源", value: sources.length, icon: <Store key="s" size={15} /> },
      { label: "标准商品", value: data.productCount, icon: <Database key="d" size={15} /> },
      { label: "报价", value: data.offerCount, icon: <FileInput key="f" size={15} /> },
      { label: "待审核", value: reviewSubmissions.length, icon: <Inbox key="i" size={15} /> },
      { label: "采集待办", value: collectorTodoSubmissions.length, icon: <TerminalSquare key="t" size={15} /> },
    ],
    [collectorTodoSubmissions.length, data.productCount, data.offerCount, reviewSubmissions.length, sources.length],
  );
  const failedRunCount = useMemo(
    () => data.crawlRuns.filter((r) => r.status === "failed").length,
    [data.crawlRuns],
  );
  const adminTabs: Array<{ id: AdminTab; label: string; count: number | null; icon: ReactNode }> = useMemo(
    () => [
      { id: "review", label: "审核", count: reviewSubmissions.length, icon: <Inbox size={15} /> },
      { id: "todo", label: "待办", count: collectorTodoSubmissions.length, icon: <ClipboardList size={15} /> },
      { id: "history", label: "历史", count: null, icon: <History size={15} /> },
      { id: "collect", label: "采集", count: failedRunCount || null, icon: <RefreshCcw size={15} /> },
      { id: "sources", label: "渠道", count: sources.length, icon: <Store size={15} /> },
      { id: "manual", label: "维护", count: null, icon: <Plus size={15} /> },
      { id: "logs", label: "日志", count: data.crawlRuns.length, icon: <Clock size={15} /> },
    ],
    [collectorTodoSubmissions.length, data.crawlRuns.length, failedRunCount, reviewSubmissions.length, sources.length],
  );

  /* ─── Keyboard shortcuts ─── */
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || target.closest("input, textarea, select, button, a, [contenteditable]")) return;

      if (activeTab !== "review" && activeTab !== "todo") return;
      const items = activeTab === "review" ? filteredReview : filteredTodo;
      if (!items.length) return;

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedIndex((i) => Math.min(i + 1, items.length - 1));
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter" && focusedIndex >= 0) {
        e.preventDefault();
        const item = items[focusedIndex];
        if (item) setExpandedId((prev) => (prev === item.id ? null : item.id));
      } else if (e.key === "Escape") {
        setExpandedId(null);
        setSelectedIds(new Set());
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTab, filteredReview, filteredTodo, focusedIndex]);

  /* ─── API actions ─── */
  async function reclassifyOffers() {
    setLoadingAction("reclassify-offers");
    setGlobalMessage({ type: "info", text: "正在按最新标准商品规则重建分类..." });
    const result = await request("/api/admin/reclassify", {});
    setLoadingAction(null);
    if (result.ok) {
      setGlobalMessage({
        type: "success",
        text: `重分类完成：同步 ${result.productCount || 0} 个标准商品，更新 ${result.updatedCount || 0} 条报价。刷新页面后可查看结果。`,
      });
    } else {
      setGlobalMessage({ type: "error", text: result.message || "重分类失败。" });
    }
  }

  async function collectPrices() {
    setLoadingAction("collect-prices");
    setGlobalMessage({ type: "info", text: "正在采集所有卡网最新价格，请稍候..." });
    try {
      const json = await request("/api/cron/collect-prices");
      if (json.ok) {
        const summaries: Array<{ source?: string; status?: string; offers?: number }> =
          Array.isArray(json.summary) ? json.summary : [];
        const success = summaries.filter((item) => item.status === "success").length;
        const failed = summaries.length - success;
        const totalOffers = summaries.reduce((sum, item) => sum + (item.offers || 0), 0);
        setGlobalMessage({
          type: failed ? "info" : "success",
          text: `采集完成：${success}/${summaries.length} 个来源成功，共 ${totalOffers} 条报价。${failed ? `失败 ${failed} 个，可在日志查看原因。` : ""}`,
        });
      } else {
        setGlobalMessage({ type: "error", text: json.message || "采集失败。" });
      }
    } catch (error) {
      setGlobalMessage({ type: "error", text: error instanceof Error ? error.message : "网络错误。" });
    } finally {
      setLoadingAction(null);
    }
  }

  async function refreshSubmissions() {
    const result = await request("/api/admin/submissions", undefined, "GET");
    if (!result.ok) {
      setGlobalMessage({ type: "error", text: result.message || "刷新失败。" });
      return;
    }
    setSubmissions(result.submissions);
    setSelectedIds(new Set());
    setProbeResults({});
  }

  async function loadHistory() {
    if (historyLoading) return;
    setHistoryLoading(true);
    try {
      const history = await Promise.all(["approved", "rejected"].map((status) =>
        request(`/api/admin/submissions?status=${status}`, undefined, "GET"),
      ));
      if (history.some((result) => !result.ok)) throw new Error();
      const all: ChannelSubmission[] = history.flatMap((result) => result.submissions);
      all.sort((a, b) => new Date(b.reviewedAt || b.createdAt).getTime() - new Date(a.reviewedAt || a.createdAt).getTime());
      setHistorySubmissions(all);
    } catch {
      setGlobalMessage({ type: "error", text: "加载历史记录失败。" });
    } finally {
      setHistoryLoading(false);
    }
  }

  function removeSubmission(id: string) {
    setSubmissions((prev) => prev.filter((item) => item.id !== id));
    setProbeResults((prev) => omitKey(prev, id));
    setSelectedIds((prev) => new Set([...prev].filter((value) => value !== id)));
  }

  function dismissReviewed(id: string) {
    setTimeout(() => removeSubmission(id), 1500);
  }

  async function approveSubmission(
    submission: ChannelSubmission,
    overrides: { name?: string; collectionMethod?: CollectionMethod; collectorKind?: CollectorKind },
  ) {
    setLoadingAction(`approve-${submission.id}`);
    const result = await request("/api/admin/submissions/approve", {
      id: submission.id,
      name: overrides.name?.trim() || null,
      collectionMethod: overrides.collectionMethod || "manual",
      collectorKind: overrides.collectorKind || "auto",
    });
    setLoadingAction(null);
    if (result.ok) {
      const imported = Number(result.importedOfferCount || 0);
      const merged = Boolean(result.matchedExistingSource);
      showRowFeedback(
        submission.id,
        "success",
        merged
          ? `已合并到已有源：${result.source?.name || submission.url}${imported ? `，入库 ${imported} 条报价` : ""}`
          : imported
            ? `已通过并入库：${result.source?.name || submission.url}，入库 ${imported} 条报价`
            : `已通过并加入渠道：${result.source?.name || submission.url}，等待下次采集`,
      );
      dismissReviewed(submission.id);
    } else {
      if (isAlreadyHandled(result.message)) {
        removeSubmission(submission.id);
      }
      showRowFeedback(submission.id, "error", result.message || "通过失败。");
    }
  }

  async function probeSubmission(submission: ChannelSubmission) {
    setLoadingAction(`probe-${submission.id}`);
    showRowFeedback(submission.id, "info", "正在试采集，通常需要 10-30 秒...");
    const result = await request("/api/admin/submissions/probe", {
      id: submission.id,
    });
    setLoadingAction(null);
    if (result.ok && result.result) {
      const probeResult = result.result as ProbeResult;
      setProbeResults((prev) => ({ ...prev, [submission.id]: probeResult }));
      if (result.submission) {
        setSubmissions((prev) => replaceSubmission(prev, result.submission as ChannelSubmission));
      }
      showRowFeedback(
        submission.id,
        probeResult.status === "success" ? "success" : "error",
        probeResult.message || "试采集完成。",
      );
    } else {
      showRowFeedback(submission.id, "error", result.message || "试采集失败。");
    }
  }

  async function todoSubmission(submission: ChannelSubmission, note: string) {
    setLoadingAction(`todo-${submission.id}`);
    const result = await request("/api/admin/submissions/todo", {
      id: submission.id,
      note: note || null,
    });
    setLoadingAction(null);
    if (result.ok && result.submission) {
      setSubmissions((prev) => replaceSubmission(prev, result.submission as ChannelSubmission));
      showRowFeedback(submission.id, "success", "已加入采集器待办。");
    } else {
      showRowFeedback(submission.id, "error", result.message || "加入待办失败。");
    }
  }

  async function rejectSubmission(submission: ChannelSubmission, note: string) {
    setLoadingAction(`reject-${submission.id}`);
    const result = await request("/api/admin/submissions/reject", {
      id: submission.id,
      reviewerNote: note || null,
    });
    setLoadingAction(null);
    if (result.ok) {
      showRowFeedback(submission.id, "success", "已拒绝该提交。");
      dismissReviewed(submission.id);
    } else {
      if (isAlreadyHandled(result.message)) {
        removeSubmission(submission.id);
      }
      showRowFeedback(submission.id, "error", result.message || "拒绝失败。");
    }
  }

  async function batchApprove() {
    const items = filteredReview.filter((s) => selectedIds.has(s.id) && approvableSubmissionIds.has(s.id));
    if (!items.length) return;
    setLoadingAction("batch-approve");
    let successCount = 0;
    for (const item of items) {
      const meta = item.parsedMeta || {};
      const suggestedMethod = collectionMethodMeta(meta, "suggested_collection_method");
      const suggestedCollector = collectorKindMeta(meta, "suggested_collector_kind") || "auto";
      const probe = probeResults[item.id] || probeResultFromMeta(meta);
      const method: CollectionMethod = (probe?.status === "success" ? "http" : suggestedMethod) || "http";
      const result = await request("/api/admin/submissions/approve", {
        id: item.id,
        name: item.name || stringMeta(meta, "suggested_source_name") || item.parsedTitle || null,
        collectionMethod: method,
        collectorKind: suggestedCollector,
      });
      if (result.ok) {
        successCount++;
        removeSubmission(item.id);
      }
    }
    setLoadingAction(null);
    setGlobalMessage({
      type: successCount === items.length ? "success" : "info",
      text: `批量通过完成：${successCount}/${items.length} 条成功。`,
    });
  }

  function updateSearch(query: string) {
    setSearchQuery(query);
    setSelectedIds(new Set());
    setFocusedIndex(-1);
    setExpandedId(null);
  }

  const allApprovableSelected = approvableSubmissionIds.size > 0 && [...approvableSubmissionIds].every((id) => selectedIds.has(id));
  const selectAllApprovable = () => {
    if (allApprovableSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(approvableSubmissionIds));
    }
  };

  return (
    <>
      {/* Global message */}
      {globalMessage && (
        <div className="mb-4">
          <MessageBox message={globalMessage} onDismiss={() => setGlobalMessage(null)} />
        </div>
      )}

      {!data.configured && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-[#fff7e8] px-4 py-3 text-sm text-[#7a541b]">
          <AlertTriangle size={17} className="mt-0.5 shrink-0" />
          <span>还没有配置 Supabase。前台会使用演示数据，后台保存、导入和采集入库会返回配置提示。</span>
        </div>
      )}

      <dl className="admin-metrics" aria-label="后台概览">
        {summary.map((item) => (
          <div key={item.label}><dt>{item.icon}{item.label}</dt><dd>{item.value.toLocaleString("zh-CN")}</dd></div>
        ))}
      </dl>
      <div className="admin-workspace">
        <nav role="tablist" aria-label="管理后台导航" className="admin-tabs"
          onKeyDown={(event) => {
            const step = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1
              : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
            if (!step && !["Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            const selected = adminTabs.findIndex((tab) => tab.id === activeTab);
            const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
              : (selected + step + tabs.length) % tabs.length;
            tabs[next]?.focus();
            tabs[next]?.click();
          }}>
          {adminTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`admin-tab-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              aria-selected={activeTab === tab.id}
              aria-controls={`tabpanel-${tab.id}`}
              onClick={(event) => {
                event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                setActiveTab(tab.id);
                updateSearch("");
                if (tab.id === "history" && !historySubmissions.length) void loadHistory();
              }}
            >
              {tab.icon}
              {tab.label}
              {typeof tab.count === "number" && tab.count > 0 && (
                <span>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* Review tab */}
        {activeTab === "review" && (
          <div role="tabpanel" id="tabpanel-review" aria-labelledby="admin-tab-review">
            {/* Toolbar */}
            <div className="admin-toolbar mb-4 flex flex-wrap items-center gap-3">
              <div className="relative flex-1">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#60737f]" />
                <input
                  value={searchQuery}
                  onChange={(e) => updateSearch(e.target.value)}
                  placeholder="搜索渠道名或 URL..."
                  aria-label="搜索渠道名或 URL"
                  className="h-9 w-full rounded-lg border border-[#adb3b4]/30 bg-white pl-9 pr-3 text-sm outline-none transition-colors focus:border-[#2d3435]"
                />
              </div>
              {approvableSubmissionIds.size > 0 && (
                <button
                  type="button"
                  onClick={selectAllApprovable}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#2d3435] transition-colors hover:bg-[#f2f4f4]"
                >
                  <Check size={14} />
                  {allApprovableSelected ? "取消全选" : `全选可通过 (${approvableSubmissionIds.size})`}
                </button>
              )}
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={batchApprove}
                  disabled={loadingAction === "batch-approve"}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2f7a4b] px-4 text-xs font-medium text-white transition-colors hover:bg-[#256a3d] disabled:opacity-60"
                >
                  {loadingAction === "batch-approve" ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  批量通过 ({selectedIds.size})
                </button>
              )}
              <button
                type="button"
                onClick={refreshSubmissions}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4]"
              >
                <RefreshCcw size={14} />
                刷新
              </button>
            </div>

            {/* Submission list */}
            <div className="space-y-2">
              {filteredReview.length ? (
                filteredReview.map((submission, index) => (
                  <SubmissionCard
                    key={submission.id}
                    submission={submission}
                    existingSource={sourceById.get(suggestedSourceIdForSubmission(submission) || "") || null}
                    loadingAction={loadingAction}
                    probeResult={probeResults[submission.id]}
                    expanded={expandedId === submission.id}
                    focused={focusedIndex === index}
                    selected={selectedIds.has(submission.id)}
                    canApprove={approvableSubmissionIds.has(submission.id)}
                    feedback={rowFeedback?.id === submission.id ? rowFeedback : null}
                    onToggleExpand={() => setExpandedId((prev) => (prev === submission.id ? null : submission.id))}
                    onToggleSelect={() => setSelectedIds((prev) => toggleId(prev, submission.id))}
                    onApprove={approveSubmission}
                    onProbe={probeSubmission}
                    onTodo={todoSubmission}
                    onReject={rejectSubmission}
                  />
                ))
              ) : (
                <EmptyState
                  icon={<Inbox size={32} className="text-[#60737f]" />}
                  title="所有提交已处理完毕"
                  description="用户提交的新渠道会出现在这里。"
                />
              )}
            </div>

            {/* Keyboard hint */}
            {filteredReview.length > 0 && (
              <p className="mt-4 text-center text-xs text-[#60737f]">
                <kbd className="rounded border border-[#adb3b4]/30 px-1">j</kbd>/<kbd className="rounded border border-[#adb3b4]/30 px-1">k</kbd> 导航
                {" "}<kbd className="rounded border border-[#adb3b4]/30 px-1">Enter</kbd> 展开
                {" "}<kbd className="rounded border border-[#adb3b4]/30 px-1">Esc</kbd> 收起
              </p>
            )}
          </div>
        )}

        {/* Todo tab */}
        {activeTab === "todo" && (
          <div role="tabpanel" id="tabpanel-todo" aria-labelledby="admin-tab-todo">
            <div className="mb-4">
              <div className="relative max-w-md">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#60737f]" />
                <input
                  value={searchQuery}
                  onChange={(e) => updateSearch(e.target.value)}
                  placeholder="搜索待办..."
                  aria-label="搜索待办"
                  className="h-9 w-full rounded-lg border border-[#adb3b4]/30 bg-white pl-9 pr-3 text-sm outline-none transition-colors focus:border-[#2d3435]"
                />
              </div>
            </div>
            <div className="space-y-2">
              {filteredTodo.length ? (
                filteredTodo.map((submission) => {
                  const meta = submission.parsedMeta || {};
                  const reason = stringMeta(meta, "collector_todo_reason") || stringMeta(meta, "support_reason");
                  const domain = stringMeta(meta, "domain") || safeDomain(submission.url);
                  const probeLoading = loadingAction === `probe-${submission.id}`;

                  return (
                    <div key={submission.id} className="rounded-lg border border-amber-200/60 bg-white p-4 transition-colors hover:border-amber-300">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <a
                              href={submission.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm font-medium text-[#2d3435] hover:text-[#7a541b]"
                            >
                              {submission.name || submission.parsedTitle || domain || submission.url}
                            </a>
                            {domain && <span className="text-xs text-[#5a6061]">{domain}</span>}
                          </div>
                          <p className="mt-1 break-all text-xs text-[#60737f]">{submission.url}</p>
                          <p className="mt-2 text-xs leading-5 text-[#7a541b]">
                            {reason || "需要新增解析脚本后重新试采集。"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={probeLoading}
                          onClick={() => probeSubmission(submission)}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3 text-xs font-medium text-[#7a541b] transition-colors hover:bg-[#fff7e8] disabled:opacity-60"
                        >
                          {probeLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                          重新试采集
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(buildCollectorContext(submission));
                            setGlobalMessage({ type: "success", text: "已复制采集器开发上下文。" });
                          }}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4]"
                        >
                          <TerminalSquare size={14} />
                          复制上下文
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <EmptyState
                  icon={<ClipboardList size={32} className="text-[#60737f]" />}
                  title="暂无采集器待办"
                  description="试采集失败的渠道会放到这里，后续新增解析脚本后再验证。"
                />
              )}
            </div>
          </div>
        )}

        {/* History tab */}
        {activeTab === "history" && (
          <div role="tabpanel" id="tabpanel-history" aria-labelledby="admin-tab-history">
            <div className="mb-4 flex items-center gap-3">
              <button
                type="button"
                onClick={loadHistory}
                disabled={historyLoading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4] disabled:opacity-60"
              >
                {historyLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                刷新
              </button>
              <span className="text-xs text-[#60737f]">{historySubmissions.length} 条记录</span>
            </div>
            {historyLoading && !historySubmissions.length ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 size={24} className="animate-spin text-[#60737f]" />
              </div>
            ) : historySubmissions.length ? (
              <div className="overflow-hidden rounded-lg border border-[#adb3b4]/20">
                <div className="hidden grid-cols-[1fr_100px_120px_180px] gap-3 border-b border-[#adb3b4]/20 bg-[#f2f4f4] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#5a6061] md:grid">
                  <span>渠道</span>
                  <span>状态</span>
                  <span>审核人备注</span>
                  <span>处理时间</span>
                </div>
                <div className="divide-y divide-[#adb3b4]/15">
                  {historySubmissions.map((s) => (
                    <div key={s.id} className="grid gap-2 bg-white px-4 py-3 md:grid-cols-[1fr_100px_120px_180px] md:items-center">
                      <div className="min-w-0">
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-medium text-[#2d3435] hover:text-[#47657a]"
                        >
                          {s.name || s.parsedTitle || s.url}
                        </a>
                        <p className="mt-0.5 truncate text-xs text-[#60737f]">{s.url}</p>
                      </div>
                      <span className={`w-fit rounded-full px-2 py-0.5 text-xs font-medium ${
                        s.status === "approved"
                          ? "bg-[#e8f3ec] text-[#2f7a4b]"
                          : "bg-[#fbe9e7] text-[#9b3328]"
                      }`}>
                        {s.status === "approved" ? "已通过" : "已拒绝"}
                      </span>
                      <span className="truncate text-xs text-[#5a6061]">{s.reviewerNote || "-"}</span>
                      <span className="text-xs text-[#60737f]">{s.reviewedAt ? formatRelativeTime(s.reviewedAt) : "-"}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState
                icon={<History size={32} className="text-[#60737f]" />}
                title="暂无历史记录"
                description="审核通过或拒绝的提交会出现在这里。"
              />
            )}
          </div>
        )}

        {/* Collect tab */}
        {activeTab === "collect" && (
          <div role="tabpanel" id="tabpanel-collect" aria-labelledby="admin-tab-collect" className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
            <section className="space-y-4">
              <Panel title="数据同步" icon={<RefreshCcw size={17} />}>
                <ActionRow
                  title="重建标准商品分类"
                  description="按最新粗粒度规则重新归类已有报价。"
                  buttonLabel="重建分类"
                  buttonIcon={<Database size={15} />}
                  loading={loadingAction === "reclassify-offers"}
                  onClick={reclassifyOffers}
                />
                <Divider />
                <ActionRow
                  title="立即采集所有卡网"
                  description="手动触发跟 Vercel Cron 相同的采集流程。"
                  buttonLabel="立即采集"
                  buttonIcon={<RefreshCcw size={15} />}
                  loading={loadingAction === "collect-prices"}
                  onClick={collectPrices}
                  primary
                />
              </Panel>

              <Panel title="自动采集与浏览器兜底" icon={<TerminalSquare size={17} />}>
                <p className="text-sm leading-6 text-[#5a6061]">
                  部署后由 `/api/cron/collect-prices` 定时采集真实价格和库存；接口失败、WAF 或登录页才切换到本机浏览器半自动采集。
                </p>
                <div className="mt-3 space-y-2">
                  <code className="block overflow-x-auto rounded-lg bg-[#202829] px-3 py-2.5 font-mono text-xs leading-6 text-[#f2f4f4]">
                    GET /api/cron/collect-prices
                  </code>
                  <code className="block overflow-x-auto rounded-lg bg-[#202829] px-3 py-2.5 font-mono text-xs leading-6 text-[#f2f4f4]">
                    {"npm run collect:browser -- --url https://aisou.pro/ --password <后台密码> --post"}
                  </code>
                </div>
                <p className="mt-3 text-xs leading-5 text-[#60737f]">
                  本页不会显示真实后台密码。生产环境请配置 `CRON_SECRET`。
                </p>
              </Panel>
            </section>

            <RecentRunsPanel runs={data.crawlRuns.slice(0, 8)} />
          </div>
        )}

        {activeTab === "sources" && (
          <SourcesPanel
            sources={sources}
            selectedSourceIds={selectedSourceIds}
            setSelectedSourceIds={setSelectedSourceIds}
            offerCountBySource={data.offerCountBySource}
            setGlobalMessage={setGlobalMessage}
            onUpdated={(updates) => setSourcePatches((prev) => ({ ...prev, ...updates }))}
            onDeleted={(ids) => setDeletedSourceIds((prev) => new Set([...prev, ...ids]))}
          />
        )}

        {activeTab === "manual" && <ManualPanel setGlobalMessage={setGlobalMessage} />}
        {activeTab === "logs" && <div role="tabpanel" id="tabpanel-logs" aria-labelledby="admin-tab-logs"><RecentRunsPanel runs={data.crawlRuns} /></div>}
      </div>
    </>
  );
}
