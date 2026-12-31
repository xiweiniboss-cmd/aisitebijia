import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  RefreshCcw,
  TerminalSquare,
  X,
} from "lucide-react";
import { useState } from "react";
import { type ChannelSubmission, type CollectionMethod, type CollectorKind, type Source } from "@/lib/types";
import { formatCurrency, formatRelativeTime, stringMeta } from "@/lib/utils";
import { type RowFeedback, Badge, UrlLine, rowFeedbackClass } from "./controls";
import { collectorKindOptions, safeDomain, isRunnableCollector, collectionMethodLabel, collectorKindLabel } from "./sources";
import { type ProbeResult, collectionMethodMeta, collectorKindMeta, probeResultFromMeta } from "./submissions";

export function SubmissionCard({
  submission,
  existingSource,
  loadingAction,
  probeResult,
  expanded,
  focused,
  selected,
  canApprove,
  feedback,
  onToggleExpand,
  onToggleSelect,
  onApprove,
  onProbe,
  onTodo,
  onReject,
}: {
  submission: ChannelSubmission;
  existingSource?: Source | null;
  loadingAction: string | null;
  probeResult?: ProbeResult;
  expanded: boolean;
  focused: boolean;
  selected: boolean;
  canApprove: boolean;
  feedback: RowFeedback | null;
  onToggleExpand: () => void;
  onToggleSelect: () => void;
  onApprove: (submission: ChannelSubmission, overrides: { name?: string; collectionMethod?: CollectionMethod; collectorKind?: CollectorKind }) => void;
  onProbe: (submission: ChannelSubmission) => void;
  onTodo: (submission: ChannelSubmission, note: string) => void;
  onReject: (submission: ChannelSubmission, note: string) => void;
}) {
  const meta = submission.parsedMeta || {};
  const domain = typeof meta.domain === "string" ? meta.domain : safeDomain(submission.url);
  const platform = typeof meta.platform === "string" ? meta.platform : null;
  const productType = typeof meta.product_type === "string" ? meta.product_type : null;
  const suggestedName = stringMeta(meta, "suggested_source_name");
  const suggestedSourceId = stringMeta(meta, "suggested_source_id");
  const suggestedMethod = collectionMethodMeta(meta, "suggested_collection_method");
  const suggestedCollector = collectorKindMeta(meta, "suggested_collector_kind");
  const supportReason = stringMeta(meta, "support_reason");
  const canonicalSourceUrl = stringMeta(meta, "canonical_source_url");
  const canonicalSourceStatus = stringMeta(meta, "canonical_source_status");
  const canonicalSourceReason = stringMeta(meta, "canonical_source_reason");
  const submittedUrlType = stringMeta(meta, "submitted_url_type");
  const parseError = typeof meta.parse_error === "string" ? meta.parse_error : null;
  const currentProbe = probeResult || probeResultFromMeta(meta);
  const hasSuccessfulProbe = currentProbe?.status === "success" && currentProbe.offerCount > 0;
  const hasKnownCollector = isRunnableCollector(suggestedCollector);

  const [mode, setMode] = useState<"idle" | "approve" | "todo" | "reject">("idle");
  const [name, setName] = useState(submission.name || suggestedName || submission.parsedTitle || "");
  const [collectionMethod, setCollectionMethod] = useState<CollectionMethod>(suggestedMethod || "http");
  const [collectorKind, setCollectorKind] = useState<CollectorKind>(suggestedCollector || "auto");
  const [collectorNote, setCollectorNote] = useState(
    stringMeta(meta, "collector_todo_reason") || stringMeta(meta, "support_reason") || "",
  );
  const [reviewerNote, setReviewerNote] = useState("");

  const recommendedMethod: CollectionMethod = hasSuccessfulProbe || isRunnableCollector(collectorKind) ? "http" : suggestedMethod || collectionMethod || "http";
  const recommendedCollector: CollectorKind = hasSuccessfulProbe
    ? collectorKindMeta({ value: currentProbe?.kind || "" }, "value") || collectorKind || "auto"
    : collectorKind || "auto";
  const approveLoading = loadingAction === `approve-${submission.id}`;
  const probeLoading = loadingAction === `probe-${submission.id}`;
  const todoLoading = loadingAction === `todo-${submission.id}`;
  const rejectLoading = loadingAction === `reject-${submission.id}`;

  const probeStatusBadge = currentProbe ? (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
      currentProbe.status === "success"
        ? "bg-[#e8f3ec] text-[#2f7a4b]"
        : currentProbe.status === "failed"
          ? "bg-[#fbe9e7] text-[#9b3328]"
          : "bg-[#fff7e8] text-[#7a541b]"
    }`}>
      {currentProbe.status === "success"
        ? `可采集 ${currentProbe.offerCount} 条`
        : currentProbe.status === "empty"
          ? "未采到报价"
          : currentProbe.status === "unsupported"
            ? "暂不支持"
            : "采集失败"}
    </span>
  ) : null;

  return (
    <div
      className={`admin-submission rounded-lg border bg-white transition-all ${
        feedback?.type === "success"
          ? "border-[#2f7a4b]/30 bg-[#e8f3ec]/30"
          : feedback?.type === "error"
            ? "border-[#9b3328]/30 bg-[#fbe9e7]/30"
            : focused
              ? "border-[#2d3435]/40 ring-1 ring-[#2d3435]/10"
              : selected
                ? "border-[#2f7a4b]/30"
                : "border-[#adb3b4]/20 hover:border-[#adb3b4]/40"
      }`}
    >
      {/* Collapsed header */}
      <div className="flex items-center gap-3 px-4 py-3">
        {canApprove && (
          <button
            type="button"
            role="checkbox"
            aria-checked={selected}
            aria-label={`选择 ${submission.parsedTitle || submission.name || submission.url}`}
            onClick={(e) => { e.stopPropagation(); onToggleSelect(); }}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
              selected
                ? "border-[#2f7a4b] bg-[#2f7a4b] text-white"
                : "border-[#adb3b4]/40 hover:border-[#2d3435]"
            }`}
          >
            {selected && <Check size={12} strokeWidth={3} />}
          </button>
        )}
        {!canApprove && <div className="w-5 shrink-0" />}

        <button
          type="button"
          onClick={onToggleExpand} aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-[#2d3435]">
                {submission.parsedTitle || submission.name || suggestedName || domain || submission.url}
              </span>
              {domain && <span className="text-xs text-[#60737f]">{domain}</span>}
              <span className="text-xs text-[#60737f]">{formatRelativeTime(submission.createdAt)}</span>
            </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {probeStatusBadge}
              {submittedUrlType === "product" && <Badge tone="info">商品链接</Badge>}
              {canonicalSourceStatus === "resolved" && <Badge tone="info">已反查渠道</Badge>}
              {canonicalSourceStatus === "unresolved" && <Badge tone="warn">未反查渠道</Badge>}
              {platform && <Badge>{platform}</Badge>}
              {productType && <Badge>{productType}</Badge>}
              {existingSource && <Badge tone="info">已有源: {existingSource.name}</Badge>}
              {parseError && <Badge tone="warn">解析失败</Badge>}
            </div>
          </div>
          <ChevronDown size={16} className={`shrink-0 text-[#60737f] transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>

        {/* Quick action in collapsed state */}
        {!expanded && (
          <div className="flex shrink-0 gap-1.5">
            {canApprove ? (
              <button
                type="button"
                disabled={approveLoading}
                onClick={(e) => { e.stopPropagation(); onApprove(submission, { name, collectionMethod: recommendedMethod, collectorKind: recommendedCollector }); }}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#2f7a4b] px-3 text-xs font-medium text-white transition-colors hover:bg-[#256a3d] disabled:opacity-60"
              >
                {approveLoading ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                通过
              </button>
            ) : !currentProbe ? (
              <button
                type="button"
                disabled={probeLoading}
                onClick={(e) => { e.stopPropagation(); onProbe(submission); }}
                className="inline-flex h-8 items-center gap-1 rounded-lg admin-primary px-3 text-xs font-medium text-white transition-colors disabled:opacity-60"
              >
                {probeLoading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCcw size={13} />}
                试采集
              </button>
            ) : (
              <span className="inline-flex h-8 items-center rounded-lg bg-[#fff7e8] px-3 text-xs font-medium text-[#7a541b]">
                建议转待办
              </span>
            )}
          </div>
        )}
      </div>

      {/* Row feedback */}
      {feedback && (
        <div className={`mx-4 mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${rowFeedbackClass(feedback.type)}`}>
          {feedback.type === "success" ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
          {feedback.text}
        </div>
      )}

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-[#adb3b4]/15 px-4 py-4">
          <div className="space-y-1.5 text-xs">
            <UrlLine label="提交链接" href={submission.url} />
            {canonicalSourceUrl && canonicalSourceUrl !== submission.url && (
              <UrlLine label="建议渠道入口" href={canonicalSourceUrl} tone="strong" />
            )}
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {suggestedMethod && <Badge tone="info">建议: {collectionMethodLabel(suggestedMethod)}</Badge>}
            {suggestedCollector && <Badge tone="info">采集器: {collectorKindLabel(suggestedCollector)}</Badge>}
            {submission.contact && <Badge tone="info">联系: {submission.contact}</Badge>}
          </div>

          <div className="mt-3 grid gap-2 rounded-lg bg-[#f2f4f4] p-3 text-xs text-[#5a6061] sm:grid-cols-2">
            <p><span className="font-medium text-[#2d3435]">建议渠道名：</span>{suggestedName || submission.name || domain || "未识别"}</p>
            <p><span className="font-medium text-[#2d3435]">建议来源 ID：</span>{suggestedSourceId || "自动生成"}</p>
            <p><span className="font-medium text-[#2d3435]">建议采集方式：</span>{collectionMethodLabel(suggestedMethod || "browser")}</p>
            <p><span className="font-medium text-[#2d3435]">建议解析器：</span>{collectorKindLabel(suggestedCollector || "auto")}</p>
            <p><span className="font-medium text-[#2d3435]">初步判断：</span>{supportReason || "已完成基础链接解析。"}</p>
            {canonicalSourceReason && <p><span className="font-medium text-[#2d3435]">渠道解析：</span>{canonicalSourceReason}</p>}
            {existingSource && <p><span className="font-medium text-[#2d3435]">合并目标：</span>{existingSource.name}</p>}
          </div>

          {submission.notes && <p className="mt-2 text-xs text-[#5a6061]">备注：{submission.notes}</p>}

          {currentProbe && <ProbePreview result={currentProbe} />}

          {/* Next-step recommendation for probe failures */}
          {currentProbe && currentProbe.status !== "success" && mode === "idle" && (
            <div className="mt-3 flex items-start gap-2 rounded-lg bg-[#fff7e8] px-3 py-2.5 text-xs text-[#7a541b]">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>
                {hasKnownCollector
                  ? "已识别可用解析器，但本次试采集失败；可以先确认解析器入库，后续云端和本地采集脚本都会继续尝试。"
                  : "该渠道暂不支持自动采集，建议转入采集器待办或拒绝。"}
              </span>
            </div>
          )}

          {/* Action buttons */}
          {mode === "idle" && (
            <div className="mt-4 flex flex-wrap gap-2">
              {canApprove && (
                <button
                  type="button"
                  disabled={approveLoading}
                  onClick={() => onApprove(submission, { name, collectionMethod: recommendedMethod, collectorKind: recommendedCollector })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2f7a4b] px-4 text-xs font-medium text-white transition-colors hover:bg-[#256a3d] disabled:opacity-60"
                >
                  {approveLoading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  {existingSource
                    ? `合并到 ${existingSource.name}`
                    : hasSuccessfulProbe
                      ? `通过并入库 ${currentProbe?.offerCount || 0} 条`
                      : "通过并加入渠道"}
                </button>
              )}
              {canApprove && (
                <button
                  type="button"
                  onClick={() => setMode("approve")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#2d3435] transition-colors hover:bg-[#f2f4f4]"
                >
                  编辑后通过
                </button>
              )}
              {!currentProbe && (
                <button
                  type="button"
                  disabled={probeLoading}
                  onClick={() => onProbe(submission)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg admin-primary px-4 text-xs font-medium text-white transition-colors disabled:opacity-60"
                >
                  {probeLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                  试采集
                </button>
              )}
              {currentProbe && !canApprove && (
                <button
                  type="button"
                  disabled={probeLoading}
                  onClick={() => onProbe(submission)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4] disabled:opacity-60"
                >
                  {probeLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
                  重新试采集
                </button>
              )}
              {currentProbe && !canApprove && (
                <button
                  type="button"
                  onClick={() => setMode("todo")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#7a541b] px-4 text-xs font-medium text-white transition-colors hover:bg-[#5a3d10] disabled:opacity-60"
                >
                  <TerminalSquare size={14} />
                  转入待办
                </button>
              )}
              <button
                type="button"
                onClick={() => setMode("reject")}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#9b3328] transition-colors hover:bg-[#fbe9e7]"
              >
                <X size={14} />
                拒绝
              </button>
            </div>
          )}

          {/* Approve form */}
          {mode === "approve" && (
            <div className="mt-4 space-y-3 rounded-lg border border-[#2f7a4b]/20 bg-[#e8f3ec]/20 p-4">
              <p className="text-xs leading-5 text-[#2f7a4b]">
                {existingSource
                  ? `合并到已有源「${existingSource.name}」。`
                  : hasSuccessfulProbe
                    ? "该提交会创建渠道，并把试采集结果入库。"
                    : "该提交会创建渠道，后续由已支持解析器自动采集。"}
              </p>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-[#5a6061]">渠道名称</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#adb3b4]/40 bg-white px-3 text-sm outline-none transition-colors focus:border-[#2d3435]"
                  placeholder={domain || "渠道名称"}
                />
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-[#5a6061]">采集方式</span>
                <select
                  value={collectionMethod}
                  onChange={(e) => setCollectionMethod(e.target.value as CollectionMethod)}
                  className="h-9 w-full rounded-lg border border-[#adb3b4]/40 bg-white px-3 text-sm outline-none transition-colors focus:border-[#2d3435]"
                >
                  <option value="http">自动接口采集</option>
                  <option value="browser">浏览器采集</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-[#5a6061]">解析器</span>
                <select
                  value={collectorKind}
                  onChange={(e) => setCollectorKind(e.target.value as CollectorKind)}
                  className="h-9 w-full rounded-lg border border-[#adb3b4]/40 bg-white px-3 text-sm outline-none transition-colors focus:border-[#2d3435]"
                >
                  {collectorKindOptions.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={approveLoading}
                  onClick={() => onApprove(submission, { name, collectionMethod, collectorKind })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#2f7a4b] px-4 text-xs font-medium text-white transition-colors hover:bg-[#256a3d] disabled:opacity-60"
                >
                  {approveLoading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  确认通过并入库
                </button>
                <button
                  type="button"
                  onClick={() => setMode("idle")}
                  className="inline-flex h-9 items-center rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4]"
                >
                  取消
                </button>
              </div>
            </div>
          )}

          {/* Todo form */}
          {mode === "todo" && (
            <div className="mt-4 space-y-3 rounded-lg border border-amber-200/40 bg-[#fff7e8]/50 p-4">
              <p className="text-xs leading-5 text-[#7a541b]">
                这个渠道暂时不进入比价库，保留为采集器待办。补解析脚本后可以重新试采集。
              </p>
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-[#7a541b]">待办说明</span>
                <input
                  value={collectorNote}
                  onChange={(e) => setCollectorNote(e.target.value)}
                  className="h-9 w-full rounded-lg border border-amber-200 bg-white px-3 text-sm outline-none transition-colors focus:border-[#7a541b]"
                  placeholder="如：需要新增该域名解析脚本"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={todoLoading}
                  onClick={() => onTodo(submission, collectorNote)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#7a541b] px-4 text-xs font-medium text-white transition-colors hover:bg-[#5a3d10] disabled:opacity-60"
                >
                  {todoLoading ? <Loader2 size={14} className="animate-spin" /> : <TerminalSquare size={14} />}
                  加入采集器待办
                </button>
                <button
                  type="button"
                  onClick={() => setMode("idle")}
                  className="inline-flex h-9 items-center rounded-lg border border-amber-200 bg-white px-3 text-xs font-medium text-[#7a541b] transition-colors hover:bg-[#fff7e8]"
                >
                  取消
                </button>
              </div>
            </div>
          )}

          {/* Reject form */}
          {mode === "reject" && (
            <div className="mt-4 space-y-3 rounded-lg border border-[#9b3328]/15 bg-[#fbe9e7]/20 p-4">
              <label className="block text-xs">
                <span className="mb-1 block font-medium text-[#9b3328]">拒绝备注（可选）</span>
                <input
                  value={reviewerNote}
                  onChange={(e) => setReviewerNote(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#9b3328]/20 bg-white px-3 text-sm outline-none transition-colors focus:border-[#9b3328]"
                  placeholder="如：重复 / 不相关 / 失效"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={rejectLoading}
                  onClick={() => onReject(submission, reviewerNote)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#9b3328] px-4 text-xs font-medium text-white transition-colors hover:bg-[#7d2820] disabled:opacity-60"
                >
                  {rejectLoading ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}
                  确认拒绝
                </button>
                <button
                  type="button"
                  onClick={() => setMode("idle")}
                  className="inline-flex h-9 items-center rounded-lg border border-[#adb3b4]/30 bg-white px-3 text-xs font-medium text-[#5a6061] transition-colors hover:bg-[#f2f4f4]"
                >
                  取消
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ProbePreview({ result }: { result: ProbeResult }) {
  return (
    <div className="mt-3 rounded-lg border border-[#adb3b4]/20 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
          result.status === "success"
            ? "bg-[#e8f3ec] text-[#2f7a4b]"
            : result.status === "failed"
              ? "bg-[#fbe9e7] text-[#9b3328]"
              : "bg-[#fff7e8] text-[#7a541b]"
        }`}>
          {result.status === "success" ? "可自动采集" : result.status === "empty" ? "未采到报价" : result.status === "unsupported" ? "暂不支持" : "采集失败"}
        </span>
        <span className="text-xs text-[#60737f]">采集器：{collectorKindLabel(result.kind || "auto")}</span>
        <span className="text-xs text-[#60737f]">报价：{result.offerCount} 条</span>
        {typeof result.ms === "number" && <span className="text-xs text-[#60737f]">耗时：{result.ms}ms</span>}
      </div>
      {result.message && <p className="mt-2 text-xs leading-5 text-[#5a6061]">{result.message}</p>}

      {result.offers.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-lg border border-[#adb3b4]/20">
          <div className="grid grid-cols-[1fr_86px_64px] gap-2 border-b border-[#adb3b4]/20 bg-[#f2f4f4] px-3 py-2 text-xs font-medium text-[#5a6061]">
            <span>商品预览</span>
            <span>价格</span>
            <span>状态</span>
          </div>
          <div className="divide-y divide-[#adb3b4]/15">
            {result.offers.slice(0, 8).map((offer, index) => (
              <a
                key={`${offer.url}-${offer.sourceTitle}-${index}`}
                href={offer.url}
                target="_blank"
                rel="noopener noreferrer"
                className="grid grid-cols-[1fr_86px_64px] gap-2 px-3 py-2 text-xs transition-colors hover:bg-[#f2f4f4]"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-[#2d3435]">{offer.sourceTitle}</span>
                  <span className="mt-0.5 flex flex-wrap gap-1 text-[#60737f]">
                    {offer.sourceStoreName && <span>{offer.sourceStoreName}</span>}
                    {typeof offer.stockCount === "number" && <span>库存 {offer.stockCount}</span>}
                    {(offer.tags || []).slice(0, 2).map((tag) => <span key={tag}>{tag}</span>)}
                  </span>
                </span>
                <span className="font-medium text-[#2d3435]">{formatCurrency(offer.price, offer.currency)}</span>
                <span className={`h-fit w-fit rounded-full px-2 py-0.5 font-medium ${
                  offer.status === "out_of_stock"
                    ? "bg-[#fbe9e7] text-[#9b3328]"
                    : "bg-[#e8f3ec] text-[#2f7a4b]"
                }`}>
                  {offer.status === "out_of_stock" ? "缺货" : "有货"}
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
