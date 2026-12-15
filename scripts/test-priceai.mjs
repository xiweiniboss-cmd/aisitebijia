// node scripts/test-priceai.mjs [path/to/priceai_raw.json]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { invalidReason } from "./lib/offer-rules.mjs";
import { buildPriceAiRows, hash24, syncPriceAi, PRICEAI_SLUG_MAP } from "./lib/price-sync.mjs";

const now = "2026-12-15T15:00:00.000Z";
const offer = { id: "1", url: "https://shop.example/p/1", source_id: "shop", price: 90, status: "in_stock", title: "Plus 月卡" };
const feed = (offers, slug = "chatgpt-plus-recharge", generated_at = now) =>
  ({ generated_at, products: [{ slug, name: slug, top_offers: offers }] });
const clean = (...snapshots) => buildPriceAiRows(snapshots, now).rows;
for (const title of ["仅供下单", "【下单链接】", "下单专用", "暂停下单", "补差价专用", "暂无货"]) {
  assert.ok(invalidReason({ ...offer, title }), title);
}
for (const title of ["Plus 官方充值 下单前看说明", "Claude Pro 下单后联系客服", "验证卡 下单必看介绍"]) {
  assert.equal(invalidReason({ ...offer, title }), null, title);
}
assert.equal(clean(feed([{ ...offer, price: 0.01 }], "chatgpt-free-account")).length, 0);
const copy = { ...offer, id: "2", url: "https://shop.example/p/2", price: 85 };
const independent = { ...copy, id: "3", url: "https://shop.example/p/3", source_id: "other" };
assert.deepEqual(clean(feed([offer, copy, independent])).map(r => r.url), [copy.url, independent.url]);
assert.equal(clean(feed([offer, { ...copy, url: offer.url, title: "另一种规格" }])).length, 0);
assert.equal(clean(feed([{ ...offer, status: "out_of_stock" }]), feed([copy]))[0].status, "out_of_stock");
assert.equal(clean(feed([{ ...offer, title: "暂停下单" }]), feed([offer])).length, 0);
assert.equal(clean(feed([offer]), feed([independent], "chatgpt-plus", "2026-12-15T08:30:00Z")).length, 1);
assert.equal(clean(feed([{ ...offer, title: "Claude Max premium team 额度6.25" }], "x-twitter-premium"))[0].canonical_product_id, "claude-team-premium");
assert.equal(clean(feed([{ ...offer, title: "pro 10x 智利区 CDK" }], "chatgpt-pro-20x-account"))[0].canonical_product_id, "chatgpt-pro-10x");
// Never pool a pre-made account with a recharge or a temporary promotional price.
for (const base of ["chatgpt-pro-5x", "chatgpt-pro-20x", "chatgpt-pro-500", "claude-pro-month", "claude-max-5x", "claude-max-20x"]) {
  assert.notEqual(PRICEAI_SLUG_MAP[base], PRICEAI_SLUG_MAP[base + "-account"]);
}
assert.equal(clean(feed([{ ...offer, title: "GPT Plus 半价优惠代充" }]))[0].canonical_product_id, "chatgpt-plus-discount");
assert.equal(clean(feed([{ ...offer, title: "GPT Plus 充值12个月" }]))[0].canonical_product_id, "chatgpt-plus-year");
assert.notEqual(PRICEAI_SLUG_MAP["gemini-pro-year"], PRICEAI_SLUG_MAP["gemini-pro-recharge"]);
// Different links can disagree when the minimum updates before the ranking.
const outdated = feed([offer, independent]);
Object.assign(outdated.products[0], {
  in_stock_count: 5, lowest_price: 90, lowest_offer: { ...offer, currency: "CNY" },
  snapshot_generated_at: "2026-12-15T14:50:00Z", latest_seen_at: "2026-12-15T14:59:00Z",
});
assert.deepEqual(clean(outdated).map(r => r.price), [90]);
outdated.products[0].top_offers[1] = { ...independent, status: "out_of_stock" };
assert.equal(clean(outdated).at(-1).status, "out_of_stock");
outdated.products[0].top_offers[1] = { ...independent, title: "GPT Plus 半价代充" };
assert.equal(clean(outdated)[0].canonical_product_id, "chatgpt-plus-discount");
outdated.products[0].top_offers[1] = { ...independent, verified_at: now };
assert.deepEqual(clean(outdated).map(r => r.price), [85, 90]);
outdated.products[0].top_offers[1] = independent;
outdated.products[0].latest_seen_at = "2026-12-15T14:40:00Z";
assert.deepEqual(clean(outdated).map(r => r.price), [85, 90]);
const corrected = feed([{ ...offer, url: "https://www.16688.com.cn/goods/G123" }]);
corrected.products[0].lowest_offer = { ...offer, url: "https://www.16688.store/goods/G123", price: 95 };
assert.deepEqual(clean(corrected).map(r => r.price), [95]);
corrected.products[0].in_stock_count = 0;
assert.equal(clean(corrected)[0].status, "out_of_stock");
assert.equal(clean(feed([{ ...offer, price: 0.01 }], "cursor-account")).length, 0);
assert.equal(clean(feed([{ ...offer, price: 0.85 }], "chatgpt-plus-recharge")).length, 0);
// Reconciliation must not hide a fresh listing because of an expired mirror.
const writes = [];
const latest = { snapshot_id: "20261215144127-64521a254a4e", snapshot_url: "https://fixture.invalid/latest" };
await syncPriceAi({
  supabaseUrl: "https://db.invalid", serviceKey: "fixture",
  fetchImpl: async (url, options) => {
    if (url.endsWith("latest.json")) return Response.json(latest);
    if (url === latest.snapshot_url) return Response.json({ ...latest, ...feed([offer]) });
    if (options.method === "GET" && url.includes("raw_offers?")) {
      assert.match(url, /hidden_reason/);
      return Response.json([
        { id: "removed", hidden: true, hidden_reason: "duplicate:aiprice" },
        { id: "manual", hidden: true, hidden_reason: "manual" },
        { id: "import-priceai-" + hash24(offer.url), hidden: true, hidden_reason: "duplicate:aiprice" },
      ]);
    }
    if (options.method === "GET") return Response.json([]);
    writes.push({ url: new URL(url), body: JSON.parse(options.body) });
    return Response.json({});
  },
});
const gone = writes.findIndex(w => w.body.hidden_reason === "gone");
assert.ok(gone >= 0 && gone < writes.findIndex(w => w.url.pathname.endsWith("/reconcile_priceai_primary")));
assert.equal(writes[gone].url.searchParams.get("id"), 'in.("removed")');
const retired = writes.findIndex(w => w.body.hidden_reason === "expired");
assert.ok(retired >= 0 && retired < writes.findIndex(w => w.url.pathname.endsWith("/reconcile_priceai_primary")));
const filters = writes[retired].url.searchParams;
assert.equal(filters.get("source_id"), "eq.aiprice-club-snapshot");
assert.equal(filters.get("hidden"), "eq.false");
assert.match(filters.get("expires_at"), /^lte\./);
assert.equal(filters.get("id"), 'in.("import-aiprice-' + hash24(offer.url) + '")');

if (process.argv[2]) {
  const archive = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const { rows, skippedInvalid } = buildPriceAiRows([archive], (archive.meta || archive).generated_at);
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  assert.ok(rows.every(row => row.price > 0.01));
  console.log({ unique: rows.length, outOfStock: rows.filter(r => r.status === "out_of_stock").length, skippedInvalid });
}
console.log("PriceAI checks passed");
