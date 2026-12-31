import { Clock, RefreshCcw } from "lucide-react";
import { type CrawlRun } from "@/lib/types";
import { formatRelativeTime } from "@/lib/utils";
import { Panel, EmptyState, Badge } from "./controls";
import { collectionMethodLabel } from "./sources";

export function RecentRunsPanel({ runs }: { runs: CrawlRun[] }) {
  return (
    <Panel title="最近采集记录" icon={<RefreshCcw size={17} />}>
      {runs.length ? (
        <div className="divide-y divide-[#adb3b4]/15 rounded-lg border border-[#adb3b4]/20">
          {runs.map((run) => (
            <div key={run.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[#2d3435]">{run.sourceName || run.sourceId || "未知来源"}</span>
                <Badge>{collectionMethodLabel(run.mode)}</Badge>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${crawlStatusClass(run.status)}`}>
                  {crawlStatusLabel(run.status)}
                </span>
              </div>
              <p className="mt-2 text-sm text-[#5a6061]">
                成功 {run.successCount} 条，失败 {run.failureCount} 条 · {formatRelativeTime(run.finishedAt || run.startedAt)}
              </p>
              {run.message && <p className="mt-1 break-words text-xs leading-5 text-[#60737f]">{run.message}</p>}
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Clock size={32} className="text-[#60737f]" />}
          title="暂无采集记录"
          description="采集完成后记录会出现在这里。"
        />
      )}
    </Panel>
  );
}


function crawlStatusLabel(value: CrawlRun["status"]): string {
  return value === "success" ? "成功" : value === "partial" ? "部分成功" : "失败";
}

function crawlStatusClass(value: CrawlRun["status"]): string {
  if (value === "success") return "bg-[#e8f3ec] text-[#2f7a4b]";
  if (value === "partial") return "bg-[#fff7e8] text-[#7a541b]";
  return "bg-[#fbe9e7] text-[#9b3328]";
}
