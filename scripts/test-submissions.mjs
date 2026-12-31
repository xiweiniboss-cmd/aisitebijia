// Use the real route and Supabase client, with local fixtures for DNS, shops and storage.
import assert from "node:assert/strict";
import { promises as dns } from "node:dns";
import { registerHooks } from "node:module";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fixture.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture";
registerHooks({
  resolve(name, context, next) {
    if (name === "server-only") return { shortCircuit: true, url: "data:text/javascript," };
    if (name.startsWith("@/lib/")) return next(new URL("../src/" + name.slice(2) + ".ts", import.meta.url).href, context);
    if (name.startsWith("./") && context.parentURL?.includes("/src/lib/")) return next(name + ".ts", context);
    return next(name, context);
  },
});

dns.lookup = async () => [{ address: "192.0.2.12", family: 4 }];
const inserted = [];
const pages = [];
let shopCalls = 0;
let count = 0;
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  if (url.host === "fixture.invalid") {
    assert.equal(url.pathname, "/rest/v1/channel_submissions");
    if (options.method === "POST") {
      inserted.push(JSON.parse(options.body));
      return new Response(null, { status: 201 });
    }
    if (options.method === "HEAD") return new Response(null, { headers: { "content-range": "*/" + count } });
    const duplicate = url.searchParams.get("url")?.includes("duplicate");
    return Response.json(duplicate ? [{ id: "existing" }] : []);
  }
  assert.equal(url.host, "pay.ldxp.cn");
  if (options.method === "POST") {
    assert.equal(url.pathname, "/shopApi/Shop/goodsInfo");
    shopCalls++;
    return Response.json({ data: { user: { token: "api-shop" } } });
  }
  pages.push(url.pathname);
  if (url.pathname === "/item/page") return new Response('<title> ChatGPT  Plus </title><a href="/shop/embedded">shop</a>');
  if (url.pathname === "/item/api") return new Response("<title>Another product</title>");
  if (url.pathname === "/large") return new Response(" ".repeat(256 * 1024) + "<title>outside limit</title>");
  if (url.pathname === "/moved") return new Response(null, { status: 302, headers: { location: "/shop/new" } });
  return new Response("<title>Store</title>");
};

const { POST } = await import("../src/app/api/submissions/route.ts");
const submit = (data) => POST(new Request("http://localhost/api/submissions", {
  method: "POST",
  headers: { "content-type": "application/json", "x-real-ip": "192.0.2.10" },
  body: typeof data === "string" ? data : JSON.stringify(data),
}));
const base = "https://pay.ldxp.cn";
const url = base + "/item/page";
assert.equal((await submit("{")).status, 400);
assert.equal((await submit({})).status, 400);
assert.equal((await submit({ url, website: "bot" })).status, 200);
assert.equal((await submit({ url: "ftp://example.org" })).status, 400);
assert.equal((await submit({ url: base + "/duplicate" })).status, 409);
count = 5;
assert.equal((await submit({ url })).status, 429);
assert.equal(inserted.length, 0);
assert.deepEqual(pages, []);

const batch = await submit({ urls: [url, url, base + "/duplicate"] });
assert.equal(batch.status, 200);
assert.deepEqual((await batch.json()).summary, { accepted: 1, failed: 1, total: 2 });
assert.equal(inserted[0].parsed_title, "ChatGPT Plus");
assert.equal(inserted[0].parsed_meta.canonical_source_url, base + "/shop/embedded");
assert.equal(shopCalls, 0);
count = 0;
assert.equal((await submit({ url: base + "/item/api" })).status, 200);
assert.equal(inserted[1].parsed_meta.canonical_source_url, base + "/shop/api-shop");
assert.equal(shopCalls, 1);
await submit({ url: base + "/large" });
assert.equal(inserted[2].parsed_title, null);
await submit({ url: base + "/moved" });
assert.equal(inserted[3].parsed_title, "Store");
assert.deepEqual(pages, ["/item/page", "/item/api", "/large", "/moved", "/shop/new"]);
console.log("Submission checks passed");
