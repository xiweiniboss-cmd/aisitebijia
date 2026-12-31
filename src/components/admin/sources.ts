import { type CollectionMethod, type CollectorKind, type Source } from "@/lib/types";
import { inferCollectorKind } from "../../../scripts/lib/collectors.mjs";

export const collectorKindOptions: Array<[CollectorKind, string]> = [
  ["auto", "自动识别"],
  ["kami", "Kami"],
  ["dujiao", "独角数卡"],
  ["shopApi", "ShopApi"],
  ["xiaoheiwan", "小黑万"],
  ["opensoraHtml", "OpenSora HTML"],
  ["makerichHtml", "Makerich HTML"],
  ["beibeiHtml", "贝贝 HTML"],
  ["browser", "本机浏览器"],
  ["unsupported", "暂不支持"],
];

export function safeDomain(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export function isRunnableCollector(value: CollectorKind | null): boolean {
  return Boolean(value && value !== "auto" && value !== "browser" && value !== "unsupported");
}

export function collectionMethodLabel(value: string): string {
  const labels: Record<string, string> = {
    public_json: "公开 JSON",
    browser: "浏览器",
    http: "自动",
    manual: "待开发",
    public_json_import: "公开 JSON",
  };
  return labels[value] || value;
}

export function collectorKindLabel(value: string): string {
  return collectorKindOptions.find(([kind]) => kind === value)?.[1] || value;
}

export function sourceHealthLabel(source: Source): string {
  if (!source.enabled) return "停用";
  if (source.healthStatus === "healthy") return "正常";
  if (source.healthStatus === "partial") return "部分成功";
  if (source.healthStatus === "retrying") return `重试 ${source.consecutiveFailures || 1}`;
  if (source.healthStatus === "failing") return `异常 ${source.consecutiveFailures || 0}`;
  return "启用";
}

export function sourceHealthClass(source: Source): string {
  const base = "w-fit rounded-full px-2 py-0.5 text-xs font-medium";
  if (!source.enabled) return `${base} bg-[#f2f4f4] text-[#5a6061]`;
  if (source.healthStatus === "partial" || source.healthStatus === "retrying") return `${base} bg-[#fff7e8] text-[#7a541b]`;
  if (source.healthStatus === "failing") return `${base} bg-[#fbe9e7] text-[#9b3328]`;
  return `${base} bg-[#e8f3ec] text-[#2f7a4b]`;
}

function sourceHost(source: Source): string {
  const host = safeDomain(source.entryUrl || source.baseUrl || "") || "";
  return host.replace(/^www\./, "").toLowerCase();
}

function inferCollectorKindFromSource(source: Source): CollectorKind | null {
  const host = sourceHost(source);
  const text = `${source.id} ${source.name} ${source.entryUrl} ${source.baseUrl || ""}`.toLowerCase();
  return inferCollectorKind(host, text);
}

export function resolvedCollectorKind(source: Source): CollectorKind | null {
  if (source.collectorKind && source.collectorKind !== "auto") return source.collectorKind;
  return inferCollectorKindFromSource(source);
}

function sourceHasKnownAutoCollector(source: Source): boolean {
  return isRunnableCollector(resolvedCollectorKind(source));
}

export function resolvedCollectionMethod(source: Source): CollectionMethod {
  const collector = resolvedCollectorKind(source);
  if (isRunnableCollector(collector)) return "http";
  if (collector === "browser") return "browser";
  return source.collectionMethod;
}

export function sourceNeedsBrowser(source: Source): boolean {
  const text = `${source.collectionMethod} ${source.lastError || ""} ${source.notes || ""}`.toLowerCase();
  return (
    text.includes("浏览器") ||
    text.includes("captcha") ||
    text.includes("waf") ||
    text.includes("验证") ||
    text.includes("风控") ||
    (!sourceHasKnownAutoCollector(source) && source.collectionMethod === "browser")
  );
}

export function sourceNeedsCollector(source: Source): boolean {
  if (sourceHasKnownAutoCollector(source)) return false;
  if (resolvedCollectorKind(source) === "browser") return false;
  const text = `${source.collectionMethod} ${source.lastError || ""} ${source.notes || ""}`.toLowerCase();
  return (
    source.collectorKind === "unsupported" ||
    source.collectionMethod === "manual" ||
    text.includes("unsupported collector") ||
    text.includes("暂未识别") ||
    text.includes("补解析") ||
    text.includes("补采集")
  );
}

export function sourceHasIssue(source: Source): boolean {
  return Boolean(
    source.lastError ||
      source.healthStatus === "retrying" ||
      source.healthStatus === "failing" ||
      source.healthStatus === "partial" ||
      (!source.lastSuccessAt && source.lastCheckedAt),
  );
}

export function buildBrowserCollectCommand(source: Source): string {
  const url = source.entryUrl || source.baseUrl || "";
  const name = source.name.replaceAll("\"", "\\\"");
  return `npm run collect:browser -- --url \"${url}\" --name \"${name}\" --password <后台密码> --post`;
}

export function buildSourceCollectCommand(source: Source): string {
  if (sourceNeedsBrowser(source)) return buildBrowserCollectCommand(source);
  return `npm run collect:prices -- --source ${source.id} --post`;
}

export function buildSourceCollectorContext(source: Source): string {
  return [
    "请为 可乐AI比价 新增或修复来源采集器：",
    `- 来源 ID：${source.id}`,
    `- 来源名称：${source.name}`,
    `- 入口链接：${source.entryUrl}`,
    `- 主域名：${source.baseUrl || "未记录"}`,
    `- 当前采集方式：${collectionMethodLabel(resolvedCollectionMethod(source))}`,
    `- 当前解析器：${collectorKindLabel(resolvedCollectorKind(source) || "auto")}`,
    `- 最近错误：${source.lastError || "未记录"}`,
    `- 现有报价数需要在后台渠道页确认`,
    "- 期望输出字段：sourceTitle, price, status, url, stockCount",
    `- 验证方式：${buildSourceCollectCommand(source)}`,
  ].join("\n");
}

function classifySourceGroup(source: Source): string {
  const text = `${source.id} ${source.name} ${source.baseUrl || ""} ${source.entryUrl} ${source.notes || ""}`.toLowerCase();
  if (source.collectionMethod === "public_json") return "数据入口";
  if (text.includes("ai666.dnxb.cc") || text.includes("gmail批发")) return "自有配置";
  if (text.includes("ldxp") || text.includes("pay.ldxp.cn")) return "LDXP 系";
  if (
    text.includes("auto-subscribe") ||
    text.includes("burstpro") ||
    text.includes("aitonse") ||
    text.includes("makelove") ||
    text.includes("kxandyou")
  ) return "Auto Subscribe 系";
  if (source.collectionMethod === "http") return "HTTP 优先";
  return "自有配置";
}

export function groupSources(sources: Source[]) {
  const order = ["数据入口", "LDXP 系", "Auto Subscribe 系", "HTTP 优先", "自有配置"];
  const groups = new Map<string, Source[]>();
  for (const source of sources) {
    const label = classifySourceGroup(source);
    const items = groups.get(label) || [];
    items.push(source);
    groups.set(label, items);
  }
  return order
    .map((label) => ({
      label,
      sources: (groups.get(label) || []).sort((a, b) => a.name.localeCompare(b.name, "zh-CN")),
    }))
    .filter((group) => group.sources.length);
}
