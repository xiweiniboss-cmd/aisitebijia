import "server-only";
import { classifyOffer } from "./catalog";
import { promises as dns } from "node:dns";
import net from "node:net";
import { inferCollectorKind } from "../../scripts/lib/collectors.mjs";
import type { CollectionMethod } from "./types";
import { slugify, stableId } from "./utils";

function isPrivateAddress(address: string): boolean {
  if (!address) return true;
  const lower = address.toLowerCase();
  if (lower === "localhost") return true;

  const v4 = net.isIPv4(address);
  const v6 = net.isIPv6(address);
  if (!v4 && !v6) return false;

  if (v4) {
    const [a, b] = address.split(".").map(Number);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  // IPv6: block loopback, link-local, ULA, mapped private v4
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("::ffff:")) return isPrivateAddress(address.split(":").pop() || "");
  return false;
}

async function ensurePublicHost(hostname: string): Promise<void> {
  if (!hostname) throw new Error("URL 缺少主机名。");
  if (isPrivateAddress(hostname)) throw new Error("不允许的内部 IP。");

  let records: Array<{ address: string }> = [];
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error("无法解析该主机名。");
  }
  if (!records.length) throw new Error("无法解析该主机名。");
  for (const record of records) {
    if (isPrivateAddress(record.address)) throw new Error("不允许的内部 IP。");
  }
}

const MAX_FETCH_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 5000;
const SHOP_API_TIMEOUT_MS = 8000;

async function readHtml(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let remaining = MAX_FETCH_BYTES;
  let html = "";
  try {
    while (remaining > 0) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, remaining);
      html += decoder.decode(chunk, { stream: true });
      remaining -= chunk.byteLength;
    }
    return html + decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function fetchPage(url: URL) {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let current = url;
  for (let redirects = 0; redirects <= 5; redirects++) {
    const response = await fetch(current.href, {
      redirect: "manual",
      signal,
      headers: {
        "user-agent": "AIPriceHubBot/1.0 (+https://priceai.cc)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    const location = response.headers.get("location");
    if (!location || ![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    current = new URL(location, current);
    if (!["http:", "https:"].includes(current.protocol)) throw new Error("仅支持 http/https。");
    await ensurePublicHost(current.hostname);
  }
  throw new Error("跳转次数过多。");
}

export async function parseSubmissionMetadata(url: URL) {
  const parsedMeta: Record<string, unknown> = { domain: url.host };
  let parsedTitle: string | null = null;
  let html = "";
  try {
    await ensurePublicHost(url.hostname);
  } catch (error) {
    parsedMeta.parse_error = error instanceof Error ? error.message : String(error);
    return { parsedTitle, parsedMeta: { ...parsedMeta, ...analyzeSubmissionUrl(url, null) } };
  }

  try {
    const response = await fetchPage(url);
    parsedMeta.http_status = response.status;
    if (response.ok) {
      html = await readHtml(response);
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
      parsedTitle = title?.replace(/\s+/g, " ").trim().slice(0, 200) || null;
      if (parsedTitle) {
        const canonical = classifyOffer(parsedTitle);
        parsedMeta.canonical_product_id = canonical.id;
        parsedMeta.platform = canonical.platform;
        parsedMeta.product_type = canonical.productType;
      }
    } else {
      parsedMeta.parse_error = `HTTP ${response.status}`;
      await response.body?.cancel();
    }
  } catch (error) {
    parsedMeta.parse_error = error instanceof Error ? error.message : String(error);
  }

  // Prefer the link embedded in the page. Only query the shop API if needed.
  const source = await resolveSubmittedSource(url, parsedTitle, html);
  return { parsedTitle, parsedMeta: { ...parsedMeta, ...source } };
}

function analyzeSubmissionUrl(parsed: URL, parsedTitle: string | null): Record<string, unknown> {
  const host = normalizeHostname(parsed.hostname);
  const baseUrl = `${parsed.protocol}//${parsed.host}`;
  const shopToken = getShopToken(parsed.pathname);
  const submittedUrlType = getSubmittedUrlType(parsed);
  const collectorKind = inferCollectorKind(host, host) || "browser";
  const collectionMethod: CollectionMethod = collectorKind === "browser" ? "browser" : "http";
  const suggestedName = inferSubmittedSourceName(host, parsedTitle, shopToken);

  return {
    normalized_url: parsed.toString(),
    submitted_url_type: submittedUrlType,
    base_url: baseUrl,
    canonical_source_url: shopToken ? `${baseUrl}/shop/${encodeURIComponent(shopToken)}` : baseUrl,
    shop_token: shopToken,
    suggested_source_name: suggestedName,
    suggested_source_id: inferSubmittedSourceId(host, suggestedName, shopToken),
    suggested_collection_method: collectionMethod,
    suggested_collector_kind: collectorKind,
    support_status:
      collectorKind === "browser"
        ? "needs_browser_probe"
        : "supported",
    support_reason:
      collectorKind === "browser"
        ? "暂未识别到公开接口，建议先试采集；失败后加入采集器待办。"
        : `已识别 ${collectorKind} 采集器，可通过自动采集拉取商品。`,
  };
}

async function resolveSubmittedSource(
  parsed: URL,
  parsedTitle: string | null,
  html: string | null = null,
): Promise<Record<string, unknown>> {
  const host = normalizeHostname(parsed.hostname);
  const goodsKey = getGoodsKey(parsed.pathname);
  if ((host !== "pay.ldxp.cn" && host !== "pay.qxvx.cn") || !goodsKey || getShopToken(parsed.pathname)) {
    return analyzeSubmissionUrl(parsed, parsedTitle);
  }

  const baseUrl = `${parsed.protocol}//${parsed.host}`;
  const baseMeta = analyzeSubmissionUrl(parsed, parsedTitle);
  const tokenFromHtml = getShopTokenFromHtml(html);
  const shopToken = tokenFromHtml || await fetchShopTokenFromGoods(baseUrl, parsed.toString(), goodsKey);
  if (!shopToken) {
    return {
      ...baseMeta,
      submitted_url_type: "product",
      canonical_source_status: "unresolved",
      canonical_source_reason: "商品链接暂未反查到店铺入口，审核时会按域名兜底。",
    };
  }

  const shopUrl = `${baseUrl}/shop/${encodeURIComponent(shopToken)}`;
  const suggestedName = inferSubmittedSourceName(host, parsedTitle, shopToken);
  return {
    ...baseMeta,
    submitted_url_type: "product",
    canonical_source_status: "resolved",
    canonical_source_reason: "已从商品链接反查到店铺入口，审核通过时会按渠道入口入库。",
    canonical_source_url: shopUrl,
    shop_token: shopToken,
    suggested_source_name: suggestedName,
    suggested_source_id: inferSubmittedSourceId(host, suggestedName, shopToken),
  };
}

function inferSubmittedSourceName(host: string, parsedTitle: string | null, shopToken: string | null): string {
  if (host === "ai666.dnxb.cc") return "T佬的gmail批发渠道";
  if (host === "pay.ldxp.cn" && shopToken) return `LDXP / ${shopToken}`;
  if (host === "pay.qxvx.cn" && shopToken) return `QXVX / ${shopToken}`;
  if (host === "kapay.shop") return "Auto Subscribe / kapay.shop";
  if (host === "shop.auto-subscribe.com") return "Auto Subscribe";
  if (host === "aifk.opensora.de") return "AUTO FK";
  if (host === "aisou.pro") return "Aisou智充";
  if (host === "caowo.store") return "GPT专卖-cw";
  if (host === "makerich.club") return "AI创富俱乐部";
  if (parsedTitle) return parsedTitle;
  return host;
}

function getSubmittedUrlType(parsed: URL): "source" | "product" | "unknown" {
  if (getShopToken(parsed.pathname)) return "source";
  if (getGoodsKey(parsed.pathname)) return "product";
  if (parsed.searchParams.has("commodity") || parsed.searchParams.has("id")) return "product";
  if (parsed.pathname.match(/\/products\/[^/?#]+/i)) return "product";
  return parsed.pathname === "/" || parsed.pathname === "" ? "source" : "unknown";
}

function inferSubmittedSourceId(host: string, sourceName: string, shopToken: string | null): string {
  if (host === "ai666.dnxb.cc") return "ai666-gmail-wholesale";
  if (host === "pay.ldxp.cn") return `ldxp-${slugify(shopToken || sourceName) || stableId(host, sourceName)}`;
  if (host === "pay.qxvx.cn") return `qxvx-${slugify(shopToken || sourceName) || stableId(host, sourceName)}`;
  if (host === "shop.auto-subscribe.com") return "auto-subscribe";
  if (host === "aifk.opensora.de") return "opensora-aifk";
  if (host === "aisou.pro") return "aisou-pro";
  if (host === "caowo.store") return "caowo-store";
  if (host === "makerich.club") return "makerich-club";
  return slugify(sourceName) || slugify(host) || stableId(host, sourceName);
}

function decodeToken(value: string) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function getShopToken(pathname: string): string | null {
  const match = pathname.match(/\/shop\/([^/?#]+)/i);
  return match?.[1] ? decodeToken(match[1]) : null;
}

function getGoodsKey(pathname: string): string | null {
  const match = pathname.match(/\/item\/([^/?#]+)/i);
  return match?.[1] ? decodeToken(match[1]) : null;
}

function getShopTokenFromHtml(html: string | null): string | null {
  if (!html) return null;
  const hrefMatch = html.match(/href=["'][^"']*\/shop\/([^"'/?#]+)[^"']*["']/i);
  if (hrefMatch?.[1]) return decodeToken(hrefMatch[1]);
  const tokenMatch = html.match(/["']token["']\s*:\s*["']([^"']+)["']/i);
  if (tokenMatch?.[1]) return tokenMatch[1];
  return null;
}

async function fetchShopTokenFromGoods(baseUrl: string, itemUrl: string, goodsKey: string): Promise<string | null> {
  if (!goodsKey) return null;

  try {
    const response = await fetch(`${baseUrl}/shopApi/Shop/goodsInfo`, {
      method: "POST",
      redirect: "error",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/plain, */*",
        "user-agent": "AIPriceHubBot/1.0 (+https://priceai.cc)",
        referer: itemUrl,
        visitorid: `review${Math.random().toString(36).slice(2, 10)}`,
      },
      body: JSON.stringify({ goods_key: goodsKey, trade_no: "" }),
      signal: AbortSignal.timeout(SHOP_API_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null) as { data?: { user?: { token?: unknown } } } | null;
    const token = payload?.data?.user?.token;
    return typeof token === "string" && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

function normalizeHostname(value: string): string {
  return value.toLowerCase().replace(/^www\./, "");
}
