// Run with the project's Node 24: node_modules/node/bin/node scripts/test-public-reads.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mock } from "node:test";

// Exercise the real Supabase client without network access or a database.
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fixture.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
globalThis.background = [];
registerHooks({
  resolve(name, context, next) {
    if (name === "server-only") return { shortCircuit: true, url: "data:text/javascript," };
    if (name === "next/server") return {
      shortCircuit: true, url: "data:text/javascript,export const after = p => globalThis.background.push(p)",
    };
    if (name.startsWith("./") && !name.endsWith(".ts") && context.parentURL?.includes("/src/lib/")) {
      return next(name + ".ts", context);
    }
    return next(name, context);
  },
});

mock.timers.enable({ apis: ["Date"], now: Date.now() });
const rows = Array.from({ length: 2001 }, (_, i) => ({
  id: String(i).padStart(4, "0"), source_title: "ChatGPT Plus", url: "https://example.org/",
  price: i === 2000 ? 5 : i === 999 ? 1 : 30, status: i === 999 ? "out_of_stock" : "in_stock",
  canonical_product_id: "chatgpt-plus",
}));
// A new imported price replaces an earlier direct offer. A newer direct stock-out
// must also suppress an older imported price. Both raw records remain available to admin.
const later = "2026-12-15T13:00:00Z";
const earlier = "2026-12-15T01:00:00Z";
Object.assign(rows[0], { source_id: "priceai-cc-snapshot", url: "https://aisou.pro/item/86", captured_at: later, verified_at: later });
Object.assign(rows[999], { source_id: "aisou-pro", url: "https://aisou.pro/?commodity=45", verified_at: later });
rows.push(
  { ...rows[0], id: "2001", source_id: "aisou-pro", price: 2, url: "https://aisou.pro/?commodity=86", verified_at: earlier },
  { ...rows[0], id: "2002", price: 3, url: "https://aisou.pro/item/45", verified_at: earlier },
  { ...rows[0], id: "2003", price: 2, url: "https://example.org/withdrawn", captured_at: earlier },
);
Object.assign(rows[2000], {
  id: "import-priceai-abc", source_id: "priceai-cc-snapshot", captured_at: later,
  source_name: "PriceAI priceai.cc（汇总快照）", source_store_name: "测试商家", tags: ["PriceAI 分档", "Plus"],
});
rows.sort((a, b) => a.id.localeCompare(b.id));
const cursors = [];
const requests = [];
globalThis.fetch = async (url) => {
  const { pathname, searchParams: params } = new URL(url);
  requests.push(pathname);
  if (pathname.endsWith("/raw_offers") && params.get("order") === "id.asc") {
    assert.equal(params.get("offset"), null);
    const filters = params.getAll("or");
    assert.ok(filters.some(f => f.startsWith("(expires_at.is.null,expires_at.gt.")));
    assert.ok(filters.some(f => f.includes("source_title.imatch.")));
    assert.ok(filters.some(f => f.includes("url.ilike.*aisou.pro/*")));
    assert.ok(filters.some(f => f.includes("source_id.eq.priceai-cc-snapshot")));
    const cursor = params.get("id");
    cursors.push(cursor);
    assert.ok(cursors.length <= 9, "unexpected repeat scan");
    return Response.json(rows.filter(row => !cursor || row.id > cursor.slice(3)).slice(0, Number(params.get("limit"))));
  }
  if (pathname.endsWith("/raw_offers")) assert.equal(params.get("source_id"), "in.(aiprice-club-snapshot)");
  return Response.json([]);
};

const { explorerKV, EXPLORER_KEY } = await import("../src/lib/explorer-kv.ts");
const { publishExplorerSnapshot, getExplorerData, getPublicProductSummary, listPublicProductOffers, listPublicOffers } = await import("../src/lib/data.ts");
const { readPublicData } = await import("../src/lib/last-good.ts");
const { resolveOfferProduct } = await import("../src/lib/catalog.ts");
const tierOf = (canonicalProductId, sourceTitle) => resolveOfferProduct({
  sourceId: "priceai-cc-snapshot", canonicalProductId, sourceTitle,
}).id;
assert.equal(tierOf("chatgpt-team-business", "GPT Team 5X母号代充(1个高级+1个标准席位)"), "chatgpt-team-owner");
assert.equal(tierOf("gemini-plus", "Gemini Plus 12个月激活链接 需要绑卡"), "gemini-plus");
assert.equal(tierOf("gemini-pro-year", "Gemini Pro 3个月 自动订阅卡密包绑卡"), "gemini-pro-year");
assert.equal(tierOf("gemini-plus", "Gemini Plus 绑卡服务"), "other-product");
assert.equal(tierOf("gemini-ultra-5x", "Gemini Ultra 5x 月卡"), "gemini-ultra-5x");
assert.equal(tierOf("chatgpt-misc", "codex pro500独享 7天"), "chatgpt-misc");
assert.equal(tierOf("phone-verification", "Claude KYC认证"), "claude-kyc-verification");
assert.equal(tierOf("chatgpt-plus", "ChatGPT Plus 菲区半价优惠代充卡密"), "chatgpt-plus-discount");
assert.equal(tierOf("gemini-pro-year", "Gemini Pro 充值卡密"), "gemini-pro-recharge");
assert.equal(tierOf("other-tool-account", "Grok·X·Cursor 三合一订阅 Premium 月卡"), "grok-premium");
for (const [canonicalProductId, sourceTitle] of [
  ["notion-business", "Notion 商业版"], ["chatgpt-pro-500-account", "Pro 500刀成品号"],
  ["gemini-pro-recharge", "Gemini Pro 充值卡密"],
]) {
  assert.equal(resolveOfferProduct({ sourceId: "priceai-cc-snapshot", canonicalProductId, sourceTitle,
    tags: ["PriceAI 分档"] }).id, canonicalProductId);
}
const home = await getExplorerData();
assert.equal(home.offerTotal, 2000);
assert.deepEqual(cursors, [null, "gt.0999", "gt.1999"]);
assert.ok(!requests.includes("/rest/v1/sources"));
const count = requests.length;
const { product } = await getPublicProductSummary("chatgpt-plus");
assert.equal(product.lowestPrice, 5);
assert.equal(product.outOfStockCount, 1);
assert.equal(requests.length, count, "summary should reuse home");
mock.timers.tick(1_000);
const stock = await listPublicProductOffers(product.id);
assert.equal(stock.generatedAt, home.generatedAt);
assert.equal(stock.total, 2000);
assert.equal(stock.offers[0].id, "quote-abc");
assert.equal(stock.offers[0].sourceName, "测试商家");
assert.deepEqual(stock.offers[0].tags, ["Plus"]);
assert.equal(product.lowestOffer.id, stock.offers[0].id);
assert.doesNotMatch(JSON.stringify([home, stock]), /priceai|外部报价快照/i);
const oos = await listPublicProductOffers(product.id, "out_of_stock");
assert.deepEqual(oos.offers.map(row => row.id), ["0999"]);
assert.equal(cursors.length, 3, "detail should reuse the reviewed rows");
const hits = requests.length;
assert.deepEqual(await listPublicProductOffers(product.id), stock);
assert.equal(requests.length, hits);

mock.timers.tick(61_000);
rows.at(-1).price = 4;
const [a, b] = await Promise.all([getExplorerData(), getExplorerData()]);
assert.equal(a.generatedAt, home.generatedAt);
assert.equal(b.generatedAt, home.generatedAt);
assert.equal(globalThis.background.length, 1);
await Promise.all(globalThis.background);
assert.equal(cursors.length, 6);
assert.equal((await getPublicProductSummary(product.id)).product.lowestPrice, 4);

const results = await listPublicOffers({ query: "测试商家" });
assert.equal(results.total, 1);
assert.equal(results.rows[0].offer.id, "quote-abc");
assert.doesNotMatch(JSON.stringify(results), /priceai|外部报价快照/i);

mock.timers.tick(301_000);
const fail = async () => { throw new Error("simulated outage"); };
const before = globalThis.background.length;
assert.equal((await readPublicData("explorer", fail)).stale, true);
assert.equal(globalThis.background.length, before + 1, "a five-minute-old summary refreshes in the background");
await Promise.all(globalThis.background);
mock.timers.tick(6 * 3600_000);
assert.equal(await readPublicData("explorer", fail), null);
let stored;
const kv = {
  async put(key, json, options) {
    assert.equal(key, EXPLORER_KEY);
    assert.equal(options.expirationTtl, 900);
    stored = json;
  },
  async get(key) {
    assert.equal(key, EXPLORER_KEY);
    return stored;
  },
};
await explorerKV.run(kv, async () => {
  cursors.length = 0;
  await publishExplorerSnapshot();
  assert.doesNotMatch(stored, /priceai|外部报价快照|rawOffers/i);
  const afterPublish = requests.length;
  const snapshot = await getExplorerData();
  assert.deepEqual(snapshot, JSON.parse(stored));
  assert.equal(requests.length, afterPublish, "new region should not scan the database");
  mock.timers.tick(900_000);
  const fresh = await getExplorerData();
  assert.ok(fresh.generatedAt > snapshot.generatedAt, "expired KV must not extend the snapshot");
  assert.ok(requests.length > afterPublish);
});
mock.timers.tick(6 * 3600_000);
await explorerKV.run({ get: fail }, async () => {
  const value = await readPublicData("explorer", async () => ({ generatedAt: new Date().toISOString() }));
  assert.ok(value && !value.stale, "KV failure should fall back to live reads");
});
let attempts = 0;
const cold = await readPublicData("product:cold", async () => {
  if (++attempts === 1) throw { code: "57014" };
  return { generatedAt: new Date().toISOString() };
});
assert.ok(cold && !cold.stale);
assert.equal(attempts, 2);
attempts = 0;
assert.equal(await readPublicData("product:offline", async () => {
  attempts++;
  throw new Error("fetch failed");
}), null);
assert.equal(attempts, 2);
mock.timers.reset();
console.log("Public read checks passed");
