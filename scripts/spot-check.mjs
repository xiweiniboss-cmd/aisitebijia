#!/usr/bin/env node
// Daily spot check: pick N random in-stock AI价网 offers, open each buy_url politely (sequential, timeout,
// descriptive UA, no logins, no challenge solving) and compare the price shown on the shop page with the listed price.
// Classification: match / mismatch / unreadable (captcha, JS-only page, HTTP error, timeout). It NEVER modifies the database.
//   node scripts/spot-check.mjs [--count 20] [--out-dir /workspace/aisitebijia-sync/spot-checks] [--env-file f] [--date YYYY-MM-DD]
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

const COUNT = Number(args.count) || 20;
const OUT_DIR = typeof args["out-dir"] === "string" ? args["out-dir"] : "/workspace/aisitebijia-sync/spot-checks";
const TIMEOUT_MS = 15000;
const DELAY_MS = 2000;
const MAX_BYTES = 1_500_000;
const UA = "Mozilla/5.0 (compatible; aisitebijia-spot-check/1.0; +https://aisitebijia.xiweiniboss.workers.dev)";
const bjDate = typeof args.date === "string" ? args.date : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());

async function rest(path) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, { headers: { apikey: KEY, Authorization: "Bearer " + KEY } });
  if (!res.ok) throw new Error("GET " + path.split("?")[0] + " -> " + res.status);
  return res.json();
}

// Random sample: ids are sha1 hashes, so jumping to a random hex prefix gives a uniform pick.
async function pickOffers(n) {
  const picked = new Map();
  const base = "raw_offers?source_id=eq.aiprice-club-snapshot&hidden=eq.false&status=eq.in_stock&url=not.is.null" +
    "&select=id,price,source_title,source_store_name,url,canonical_product_id,source_updated_at&order=id&limit=1";
  const perHost = new Map();
  const MAX_PER_HOST = Math.max(3, Math.ceil(n * 0.4)); // wzyp.cn alone is ~2/3 of all offers; keep other shops represented
  for (let tries = 0; picked.size < n && tries < n * 12; tries++) {
    const prefix = Array.from({ length: 6 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
    let [row] = await rest(base + "&id=gte.import-aiprice-" + prefix);
    if (!row) [row] = await rest(base);
    if (!row || picked.has(row.id)) continue;
    let host = ""; try { host = new URL(row.url).host; } catch {}
    if ((perHost.get(host) || 0) >= MAX_PER_HOST) continue;
    perHost.set(host, (perHost.get(host) || 0) + 1);
    picked.set(row.id, row);
  }
  return [...picked.values()];
}

const decode = (s) => s.replace(/&yen;|&#165;|&#xa5;/gi, "¥").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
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

const CHALLENGE = /_waf_|acw_sc__v2|cf-chl|challenge-platform|just a moment|attention required|cf-browser-verification|captcha|geetest|hcaptcha|recaptcha|verify you are human|人机验证|安全验证|滑动验证|访问验证|请完成验证/i;
const priceClose = (a, b) => Math.abs(a - b) <= Math.max(0.05, b * 0.01);

async function checkOne(offer) {
  const out = { id: offer.id, product: offer.canonical_product_id, store: offer.source_store_name, title: String(offer.source_title || "").slice(0, 80), url: offer.url, listedPrice: Number(offer.price) };
  const t0 = Date.now();
  try {
    const res = await fetch(offer.url, { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8", "Accept-Language": "zh-CN,zh;q=0.9" } });
    out.httpStatus = res.status;
    out.finalUrl = res.url !== offer.url ? res.url : undefined;
    const buf = new Uint8Array(await res.arrayBuffer());
    const html = new TextDecoder("utf-8").decode(buf.subarray(0, MAX_BYTES));
    out.bytes = buf.length;
    if (res.status >= 400) {
      out.result = "unreadable";
      out.reason = CHALLENGE.test(html) || res.status === 403 || res.status === 429 || res.status === 503 ? "blocked/anti-bot (HTTP " + res.status + ")" : "HTTP " + res.status;
    } else if (CHALLENGE.test(html.slice(0, 200000)) && html.length < 60000) {
      out.result = "unreadable"; out.reason = "captcha/WAF/anti-bot page";
    } else {
      const p = extractPrices(html);
      out.structuredPrices = p.structured; out.textPrices = p.text.slice(0, 12);
      const listed = out.listedPrice;
      if (p.structured.some((v) => priceClose(v, listed))) { out.result = "match"; out.evidence = "structured"; }
      else if (p.text.some((v) => priceClose(v, listed))) { out.result = "match"; out.evidence = "page text"; }
      else if (p.structured.length || p.text.length) {
        out.result = "mismatch";
        out.evidence = p.structured.length ? "structured" : "page text";
        out.pagePrices = (p.structured.length ? p.structured : p.text).slice(0, 8);
      } else {
        out.result = "unreadable";
        out.reason = p.textLength < 300 ? "JS-rendered page (no readable content)" : "no price found in page";
      }
    }
  } catch (error) {
    out.result = "unreadable";
    out.reason = error && error.name === "TimeoutError" ? "timeout" : "fetch error: " + String(error && error.cause && error.cause.code || error && error.message || error).slice(0, 80);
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
const counts = { match: 0, mismatch: 0, unreadable: 0 };
for (const r of results) counts[r.result]++;
const reasons = {};
for (const r of results.filter((x) => x.result === "unreadable")) reasons[r.reason] = (reasons[r.reason] || 0) + 1;

mkdirSync(OUT_DIR, { recursive: true });
const report = { date: bjDate, generatedAt: new Date().toISOString(), sampleSize: results.length, counts, unreadableReasons: reasons, note: "Read-only spot check; no rows were hidden or deleted based on it.", results };
writeFileSync(OUT_DIR + "/" + bjDate + ".json", JSON.stringify(report, null, 2));
const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const md = [
  "# AI价网 抽查报告 " + bjDate,
  "",
  "（同一店铺域名最多抽 " + Math.max(3, Math.ceil(COUNT * 0.4)) + " 条，避免单一站点占满样本。）  生成时间：" + new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) + "（Asia/Shanghai）  ·  样本 " + results.length + " 条随机有货报价（source = aiprice-club-snapshot）",
  "",
  "**结果：match " + counts.match + " · mismatch " + counts.mismatch + " · unreadable " + counts.unreadable + "**",
  "",
  Object.keys(reasons).length ? "unreadable 原因：" + Object.entries(reasons).map(([k, v]) => k + " ×" + v).join("；") : "",
  "",
  "说明：只读抽查，不会据此隐藏或删除任何报价；不登录、不过验证码。match = 页面里出现与标价一致的价格（容差 1% 或 ¥0.05）；mismatch = 页面能读到价格但都和标价不同（页面常含多个规格/优惠价，需人工复核）；unreadable = 验证码、纯 JS 页面、HTTP 错误或超时。",
  "",
  "| # | 结果 | 标价 | 页面价格 | 商品 | 店铺 | 标题 | 备注 |",
  "|---|---|---|---|---|---|---|---|",
  ...results.map((r, i) => "| " + (i + 1) + " | " + r.result + " | ¥" + r.listedPrice + " | " + esc((r.pagePrices || (r.result === "match" ? [r.listedPrice] : [])).join(", ")) + " | " + esc(r.product) + " | " + esc(r.store) + " | " + esc(r.title) + " | " + esc(r.reason || r.evidence || "") + " [链接](" + r.url + ") |"),
  "",
].join("\n");
writeFileSync(OUT_DIR + "/" + bjDate + ".md", md);
console.log("spot-check " + bjDate + " " + JSON.stringify(counts) + " reasons=" + JSON.stringify(reasons));
