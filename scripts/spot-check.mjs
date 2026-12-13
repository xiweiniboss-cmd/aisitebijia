#!/usr/bin/env node
// Daily spot check (read-only). Picks random IN-STOCK offers that are currently SHOWN on the site (visible rows of
// PriceAI and AI价网, all families), opens each buy_url politely (sequential, timeout, descriptive UA, no logins,
// no captcha/WAF/challenge solving) and compares:
//   * price: price shown on the shop page vs our listed price  -> price_match / price_mismatch / unreadable
//   * title: product name on the shop page vs our source_title -> title_match / title_mismatch / unreadable
// It NEVER modifies the database: mismatches are reported for a human to review.
//   node scripts/spot-check.mjs [--count 40] [--out-dir /workspace/aisitebijia-sync/spot-checks] [--env-file f] [--date YYYY-MM-DD]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => a.startsWith("--")
  ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true] : null).filter(Boolean));
if (args["env-file"]) {
  if (!existsSync(args["env-file"])) throw new Error("env file not found");
  for (const line of readFileSync(args["env-file"], "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !KEY) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");

const COUNT = Number(args.count) || 40;
const OUT_DIR = typeof args["out-dir"] === "string" ? args["out-dir"] : "/workspace/aisitebijia-sync/spot-checks";
const TIMEOUT_MS = 15000;
const DELAY_MS = 2000;
const MAX_BYTES = 1_500_000;
const UA = "Mozilla/5.0 (compatible; aisitebijia-spot-check/1.0; +https://aisitebijia.xiweiniboss.workers.dev)";
const bjDate = typeof args.date === "string" ? args.date : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
const SOURCES = ["aiprice-club-snapshot", "priceai-cc-snapshot"];

async function rest(path) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, { headers: { apikey: KEY, Authorization: "Bearer " + KEY } });
  if (!res.ok) throw new Error("GET " + path.split("?")[0] + " -> " + res.status);
  return res.json();
}

const familyOf = (p) => !p ? "其他" : p.startsWith("chatgpt") ? "GPT" : p.startsWith("claude") ? "Claude" : p.startsWith("gemini") ? "Gemini" : (p.startsWith("grok") || p === "super-grok") ? "Grok" : p === "phone-verification" ? "接码" : p === "email-account" ? "邮箱" : "其他";

// Random sample of shown in-stock offers, spread over families and sources; one shop host may contribute at most ~30%.
// Also always includes the cheapest shown offer of the main products (what the product page shows as 有货最低价).
async function pickOffers(n) {
  const picked = new Map();
  const cheapest = [];
  for (const pid of ["chatgpt-plus", "chatgpt-pro-5x", "chatgpt-pro-20x", "chatgpt-go", "claude-pro-month", "gemini-pro-year", "super-grok", "email-account", "phone-verification"]) {
    const [row] = await rest("raw_offers?canonical_product_id=eq." + pid + "&hidden=eq.false&status=neq.out_of_stock&url=not.is.null&price=not.is.null&source_id=in.(" + SOURCES.join(",") + ")" +
      "&or=(expires_at.is.null,expires_at.gt." + new Date().toISOString() + ")&select=id,price,source_title,source_store_name,url,canonical_product_id,source_id,source_updated_at&order=price.asc&limit=1");
    if (row) { row.sample = "lowest"; picked.set(row.id, row); cheapest.push(row.id); }
  }
  const perHost = new Map();
  const perFamily = new Map();
  const MAX_PER_HOST = Math.max(3, Math.ceil(n * 0.3));
  const MAX_PER_FAMILY = Math.max(3, Math.ceil(n * 0.3));
  const base = "raw_offers?hidden=eq.false&status=neq.out_of_stock&url=not.is.null&source_id=in.(" + SOURCES.join(",") + ")" +
    "&or=(expires_at.is.null,expires_at.gt." + new Date().toISOString() + ")" +
    "&select=id,price,source_title,source_store_name,url,canonical_product_id,source_id,source_updated_at&order=id&limit=1";
  for (let tries = 0; picked.size < n && tries < n * 15; tries++) {
    const prefix = Array.from({ length: 6 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
    // alternate sources: PriceAI rows have ids import-priceai-..., AI价网 import-aiprice-...
    const src = tries % 4 === 3 ? "import-priceai-" : "import-aiprice-";
    let [row] = await rest(base + "&id=gte." + src + prefix);
    if (!row) [row] = await rest(base);
    if (!row || picked.has(row.id)) continue;
    let host = ""; try { host = new URL(row.url).host; } catch {}
    const fam = familyOf(row.canonical_product_id);
    if ((perHost.get(host) || 0) >= MAX_PER_HOST) continue;
    if ((perFamily.get(fam) || 0) >= MAX_PER_FAMILY) continue;
    perHost.set(host, (perHost.get(host) || 0) + 1);
    perFamily.set(fam, (perFamily.get(fam) || 0) + 1);
    row.sample = "random";
    picked.set(row.id, row);
  }
  return [...picked.values()];
}

const decode = (s) => s.replace(/&yen;|&#165;|&#xa5;/gi, "¥").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
const num = (s) => { const v = Number(String(s).replace(/,/g, "")); return Number.isFinite(v) && v > 0 && v < 1_000_000 ? v : null; };

function extractPrices(html) {
  const structured = new Set();
  const text = new Set();
  let m;
  for (const re of [
    /<meta[^>]+(?:property|name|itemprop)=["'](?:og:price:amount|product:price:amount|twitter:data1|price)["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:og:price:amount|product:price:amount|price)["']/gi,
    /itemprop=["']price["'][^>]*(?:content=["']([\d.,]+)["']|>\s*[¥￥]?\s*([\d.,]+))/gi,
    /"(?:lowPrice|highPrice)"\s*:\s*"?([\d.]+)"?/g,
    /"@type"\s*:\s*"Offer"[^}]*?"price"\s*:\s*"?([\d.]+)"?/g,
    /"price"\s*:\s*"?([\d]+(?:\.\d{1,2})?)"?\s*[,}]/g,
  ]) {
    while ((m = re.exec(html))) { const v = num(m[1] ?? m[2]); if (v) structured.add(v); }
  }
  const body = decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
  const re = /(?:[¥￥]\s*|RMB\s*|CNY\s*)(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)|(\d{1,6}(?:\.\d{1,2})?)\s*元/g;
  while ((m = re.exec(body))) { const v = num(m[1] ?? m[2]); if (v) text.add(v); }
  return { structured: [...structured].slice(0, 30), text: [...text].slice(0, 60), textLength: body.replace(/\s+/g, " ").trim().length };
}

function extractNames(html) {
  const out = [];
  let m;
  for (const re of [
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
    /<title[^>]*>([\s\S]*?)<\/title>/i,
    /<h1[^>]*>([\s\S]*?)<\/h1>/i,
    /"@type"\s*:\s*"Product"[^}]*?"name"\s*:\s*"([^"]{3,300})"/i,
  ]) {
    m = re.exec(html);
    if (m) { const t = decode(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim(); if (t && !out.includes(t)) out.push(t); }
  }
  return out;
}

// ---- title comparison -------------------------------------------------------------------------------------------
const PLATFORM_PATTERNS = {
  gpt: /chatgpt|gpt|openai|codex|\bg\s?pt/i,
  claude: /claude|克劳德|cluade|anthropic/i,
  gemini: /gemini|google|谷歌|antigravity|反重力/i,
  grok: /grok|gr[o0-9._ ]{0,2}k|g[o0]rk|\bgro\b|xai|马斯克/i,
};
const TIER_PATTERNS = {
  plus: /plus|puls/i,
  pro: /\bpro\b|pro(?![a-z])/i,
  go: /\bgo\b/i,
  team: /team|business|团队|车位/i,
  "5x": /5\s?x|x\s?5|pro\s?100|100\s?刀|5倍/i,
  "20x": /20\s?x|x\s?20|pro\s?200|200\s?刀|20倍/i,
  ultra: /ultra/i,
  max: /\bmax\b/i,
  super: /super/i,
  heavy: /heavy/i,
  free: /普号|free|白号/i,
};
const features = (s) => {
  const t = String(s || "");
  const platforms = Object.entries(PLATFORM_PATTERNS).filter(([, re]) => re.test(t)).map(([k]) => k);
  const tiers = Object.entries(TIER_PATTERNS).filter(([, re]) => re.test(t)).map(([k]) => k);
  return { platforms, tiers };
};
const tokens = (s) => new Set((String(s).toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]/g) || []));
function overlap(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let i = 0; for (const x of A) if (B.has(x)) i++;
  return i / Math.min(A.size, B.size);
}

/** Compare our title with the names found on the page. */
export function compareTitles(ours, names) {
  if (!names.length) return { result: "unreadable", reason: "no product name found on page" };
  const mine = features(ours);
  let best = null;
  for (const name of names) {
    const theirs = features(name);
    const sim = overlap(ours, name);
    const sharedPlatform = mine.platforms.filter((p) => theirs.platforms.includes(p));
    const platformConflict = mine.platforms.length > 0 && theirs.platforms.length > 0 && sharedPlatform.length === 0;
    const sharedTier = mine.tiers.filter((t) => theirs.tiers.includes(t));
    // tier conflict only when both sides name tiers and none is shared (e.g. Plus vs Pro 20x)
    const tierConflict = mine.tiers.length > 0 && theirs.tiers.length > 0 && sharedTier.length === 0 && sim < 0.6;
    let verdict;
    if (platformConflict && sim < 0.5) verdict = "title_mismatch";
    else if (tierConflict) verdict = "title_mismatch";
    else if (sim >= 0.5 || sharedPlatform.length || sharedTier.length) verdict = "title_match";
    else verdict = "title_mismatch";
    const score = (verdict === "title_match" ? 1 : 0) + sim;
    if (!best || score > best.score) best = { score, verdict, name, sim: Number(sim.toFixed(2)), platformConflict, tierConflict };
  }
  return { result: best.verdict, pageName: best.name.slice(0, 100), similarity: best.sim };
}

const CHALLENGE = /_waf_|acw_sc__v2|cf-chl|challenge-platform|just a moment|attention required|cf-browser-verification|captcha|geetest|hcaptcha|recaptcha|verify you are human|人机验证|安全验证|滑动验证|访问验证|请完成验证/i;
const priceClose = (a, b) => Math.abs(a - b) <= Math.max(0.05, b * 0.01); // tolerance: 1% or ¥0.05

async function checkOne(offer) {
  const out = {
    id: offer.id, source: offer.source_id === "priceai-cc-snapshot" ? "PriceAI" : "AI价网", sample: offer.sample,
    product: offer.canonical_product_id, family: familyOf(offer.canonical_product_id), store: offer.source_store_name,
    title: String(offer.source_title || "").slice(0, 80), url: offer.url, listedPrice: Number(offer.price), sourceUpdatedAt: offer.source_updated_at,
  };
  const t0 = Date.now();
  const unreadable = (reason) => { out.priceResult = "unreadable"; out.titleResult = "unreadable"; out.reason = reason; };
  try {
    const res = await fetch(offer.url, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "zh-CN,zh;q=0.9" } });
    out.httpStatus = res.status;
    out.finalUrl = res.url !== offer.url ? res.url : undefined;
    const buf = new Uint8Array(await res.arrayBuffer());
    const html = new TextDecoder("utf-8").decode(buf.subarray(0, MAX_BYTES));
    out.bytes = buf.length;
    if (res.status >= 400) {
      unreadable(CHALLENGE.test(html) || res.status === 403 || res.status === 429 || res.status === 503 ? "blocked/anti-bot (HTTP " + res.status + ")" : "HTTP " + res.status);
    } else if (CHALLENGE.test(html.slice(0, 200000)) && html.length < 60000) {
      unreadable("captcha/WAF/anti-bot page");
    } else {
      const p = extractPrices(html);
      const listed = out.listedPrice;
      if (p.structured.some((v) => priceClose(v, listed))) { out.priceResult = "price_match"; out.priceEvidence = "structured"; }
      else if (p.text.some((v) => priceClose(v, listed))) { out.priceResult = "price_match"; out.priceEvidence = "page text"; }
      else if (p.structured.length || p.text.length) {
        out.priceResult = "price_mismatch";
        out.priceEvidence = p.structured.length ? "structured" : "page text";
        out.pagePrices = (p.structured.length ? p.structured : p.text).slice(0, 8);
      } else {
        out.priceResult = "unreadable";
        out.priceReason = p.textLength < 300 ? "JS-rendered page (no readable content)" : "no price found in page";
      }
      const names = extractNames(html);
      out.pageNames = names.map((n) => n.slice(0, 100));
      const t = compareTitles(offer.source_title, names);
      out.titleResult = t.result;
      out.pageName = t.pageName; out.titleSimilarity = t.similarity;
      if (t.reason) out.titleReason = t.reason;
      if (p.textLength < 300 && !names.length) out.reason = "JS-rendered page (no readable content)";
    }
  } catch (error) {
    unreadable(error && error.name === "TimeoutError" ? "timeout" : "fetch error: " + String(error && error.cause && error.cause.code || error && error.message || error).slice(0, 80));
  }
  out.ms = Date.now() - t0;
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const offers = await pickOffers(COUNT);
const results = [];
let lastHost = "";
for (const offer of offers) {
  let host = ""; try { host = new URL(offer.url).host; } catch {}
  if (host && host === lastHost) await sleep(DELAY_MS * 2);
  results.push(await checkOne(offer));
  lastHost = host;
  await sleep(DELAY_MS);
}
const tally = (key, values) => Object.fromEntries(values.map((v) => [v, results.filter((r) => r[key] === v).length]));
const priceCounts = tally("priceResult", ["price_match", "price_mismatch", "unreadable"]);
const titleCounts = tally("titleResult", ["title_match", "title_mismatch", "unreadable"]);
const reasons = {};
for (const r of results.filter((x) => x.priceResult === "unreadable")) { const k = r.reason || r.priceReason || "unknown"; reasons[k] = (reasons[k] || 0) + 1; }
const bySource = {};
for (const r of results) { const b = (bySource[r.source] ||= { n: 0, price_match: 0, price_mismatch: 0, title_match: 0, title_mismatch: 0 }); b.n++; if (b[r.priceResult] !== undefined) b[r.priceResult]++; if (b[r.titleResult] !== undefined) b[r.titleResult]++; }

mkdirSync(OUT_DIR, { recursive: true });
const report = { date: bjDate, generatedAt: new Date().toISOString(), sampleSize: results.length, priceCounts, titleCounts, bySource, unreadableReasons: reasons, note: "Read-only spot check; no rows were hidden or deleted based on it.", results };
writeFileSync(OUT_DIR + "/" + bjDate + ".json", JSON.stringify(report, null, 2));
const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const md = [
  "# 报价抽查报告 " + bjDate,
  "",
  "生成时间：" + new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) + "（Asia/Shanghai）  ·  样本 " + results.length + " 条当前展示的有货报价（PriceAI + AI价网，含各主要商品的最低价）",
  "",
  "**价格：price_match " + priceCounts.price_match + " · price_mismatch " + priceCounts.price_mismatch + " · unreadable " + priceCounts.unreadable + "**  ",
  "**标题：title_match " + titleCounts.title_match + " · title_mismatch " + titleCounts.title_mismatch + " · unreadable " + titleCounts.unreadable + "**",
  "",
  "按来源：" + Object.entries(bySource).map(([k, v]) => k + " " + JSON.stringify(v)).join("；"),
  "",
  Object.keys(reasons).length ? "unreadable 原因：" + Object.entries(reasons).map(([k, v]) => k + " ×" + v).join("；") : "",
  "",
  "说明：只读抽查，不会据此隐藏或删除任何报价；不登录、不过验证码。价格容差 1% 或 ¥0.05。price_mismatch = 页面能读到价格但都和标价不同（页面常含多个规格/优惠价，需人工复核）。标题按平台词（GPT/Claude/Gemini/Grok）和档位词（Plus/Pro/5x/20x/Ultra/Max…）加字符重合度模糊比对；页面是店铺首页或列表页时会判为 title_mismatch。",
  "",
  "| # | 来源 | 价格 | 标题 | 标价 | 页面价格 | 商品 | 我们的标题 | 页面名称 | 备注 |",
  "|---|---|---|---|---|---|---|---|---|---|",
  ...results.map((r, i) => "| " + (i + 1) + (r.sample === "lowest" ? " (最低价)" : "") + " | " + r.source + " | " + r.priceResult + " | " + r.titleResult + " | ¥" + r.listedPrice + " | " + esc((r.pagePrices || (r.priceResult === "price_match" ? [r.listedPrice] : [])).join(", ")) + " | " + esc(r.product) + " | " + esc(r.title) + " | " + esc(r.pageName || "") + " | " + esc(r.reason || r.priceReason || "") + " [链接](" + r.url + ") |"),
  "",
].join("\n");
writeFileSync(OUT_DIR + "/" + bjDate + ".md", md);
console.log("spot-check " + bjDate + " price=" + JSON.stringify(priceCounts) + " title=" + JSON.stringify(titleCounts) + " reasons=" + JSON.stringify(reasons));
