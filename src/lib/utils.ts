import type { OfferStatus } from "./types";

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function stableId(...parts: Array<string | number | null | undefined>): string {
  const input = parts.filter((part) => part !== null && part !== undefined).join("|");
  let hash = 5381;

  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 33) ^ input.charCodeAt(index);
  }

  return `id-${(hash >>> 0).toString(36)}`;
}

export function parseTags(value: string | string[] | null | undefined): string[] {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (!value) return [];

  return value
    .split(/[,，\n|｜]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeStatus(value: string | null | undefined): OfferStatus {
  const text = (value || "").toLowerCase();

  if (["in_stock", "有货", "现货", "库存", "available"].some((item) => text.includes(item))) {
    return "in_stock";
  }

  if (["low_stock", "少量", "低库存", "紧张"].some((item) => text.includes(item))) {
    return "low_stock";
  }

  if (["out_of_stock", "缺货", "售罄", "无货", "库存：0", "stock:0"].some((item) => text.includes(item))) {
    return "out_of_stock";
  }

  return "unknown";
}

export function formatCurrency(value: number | null, currency = "CNY"): string {
  if (value === null || Number.isNaN(value)) return "暂无价格";

  const symbol = currency === "CNY" ? "¥" : `${currency} `;
  return `${symbol}${value.toLocaleString("zh-CN", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return "未记录";

  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return "未记录";

  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return "刚刚";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}分钟前`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}小时前`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}天前`;

  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function stringMeta(meta: Record<string, unknown>, key: string): string | null {
  return stringValue(meta[key]);
}
