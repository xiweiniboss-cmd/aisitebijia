// Run against a local production build with demo data. All writes are mocked.
// node scripts/test-market.mjs http://localhost:4173 /path/to/chromium
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = new URL(process.argv[2] || "http://localhost:4173").origin;
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname));
const browser = await chromium.launch({ executablePath: process.argv[3] });
const errors = [];

async function openPage(width, path = "/") {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    hasTouch: width < 740,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration|did not match/i.test(message.text())) errors.push(message.text());
  });
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/admin/") || url.pathname === "/api/submissions") {
      return route.fulfill({ json: { ok: true, submissions: [] } });
    }
    if (route.request().method() !== "GET") {
      errors.push("Unexpected write to " + url.pathname);
      return route.abort();
    }
    if (url.pathname.startsWith("/api/chat/")) return route.fulfill({ json: { ok: true } });
    return route.continue();
  });
  await page.goto(origin + path);
  if (path !== "/admin") await page.waitForSelector('[data-home-ready="true"]');
  return page;
}

async function checkMarket(width) {
  const page = await openPage(width);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const cards = page.locator(".listing");
  const total = await cards.count();
  assert.ok(total > 1);
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "搜索商品、平台或渠道" });
  assert.ok(await search.evaluate((node) => document.activeElement === node));
  await search.fill("ChatGPT");
  await search.press("Enter");
  await page.locator(".catalog-active").waitFor();
  // The filter chip updates before the deferred search results.
  await page.waitForFunction((count) => {
    const results = document.querySelectorAll(".listing").length;
    return results > 0 && results < count;
  }, total);
  await page.locator(".active-filter").first().click();
  await page.waitForFunction((count) => document.querySelectorAll(".listing").length === count, total);

  await button("收起展台").click();
  assert.ok(await page.locator(".exhibit").isHidden());
  await button("展开展台").click();
  await page.locator(".exhibit .pass-grip").waitFor();
  await button("收起展台").click();
  await page.reload();
  await button("展开展台").waitFor();
  assert.ok(await page.locator(".exhibit").isHidden());
  await button("ChatGPT").click();
  await page.locator(".catalog-controls > button").click();
  await page.locator("#catalog-filters select").last().selectOption("available");
  await page.locator("#catalog-filters input").last().fill("200");
  await page.getByLabel("排序方式").selectOption("price");
  assert.equal(await page.locator(".active-filter").count(), 3);
  await button("移除筛选 有货").click();
  assert.equal(await page.locator(".active-filter").count(), 2);
  await button("表格").click();
  const title = page.locator(".catalog-table tbody td:first-child a").first();
  await title.waitFor();
  assert.ok((await title.boundingBox()).width > 100, "product names need room to wrap");
  let releaseQuotes;
  const pending = new Promise((resolve) => { releaseQuotes = resolve; });
  if (width > 740) {
    await page.route("**/api/products/*/offers?stock=available", (route) => route.fulfill({ status: 503 }), { times: 1 });
  } else {
    await page.route("**/api/products/*/offers?stock=available", async (route) => {
      await pending;
      await route.continue();
    }, { times: 1 });
    await page.locator("#catalog").evaluate((node) => node.scrollIntoView());
  }
  await title.click();
  if (width > 740) {
    await page.locator(".quotes [role=alert]").waitFor();
    assert.ok(await page.locator("#product-name").isVisible());
    await button("重新加载").click();
  } else {
    try {
      await page.locator(".quote-loading > span").waitFor();
      assert.ok(await page.locator(".quote-placeholder").count() > 0);
    } finally {
      releaseQuotes();
    }
  }
  await page.locator(".offer-table .available").first().waitFor();
  assert.ok(await page.evaluate(() =>
    document.querySelector("#product-name").getBoundingClientRect().top >=
    document.querySelector(".detail-nav").getBoundingClientRect().bottom
  ), "navigation should reveal the product title below the sticky header");
  await page.getByLabel("报价排序").selectOption("desc");
  const prices = await page.locator(".available .offer-price").allTextContents();
  assert.ok(prices.length > 1);
  assert.ok(parseFloat(prices[0].slice(1)) >= parseFloat(prices[1].slice(1)));
  // The demo API exposes the summary count, but omits sold-out rows.
  // Exercise the real empty response on desktop and a populated response on mobile.
  if (width < 740) {
    await page.route("**/api/products/*/offers?stock=out_of_stock", (route) => route.fulfill({
      json: { total: 1, offers: [{
        id: "sold", sourceName: "测试渠道", sourceTitle: "测试报价", status: "out_of_stock",
        price: 7, currency: "CNY", url: "https://example.invalid/offer",
      }] },
    }));
  }
  await page.locator(".oos-section summary").click();
  if (width < 740) {
    const sold = page.locator(".oos-section .unavailable");
    await sold.waitFor();
    assert.equal(await sold.locator(".offer-status").innerText(), "缺货");
    assert.ok(!(await sold.locator(".offer-action").innerText()).includes("前往购买"));
  } else {
    await page.locator(".oos-section .quote-message").filter({ hasText: "暂无缺货报价" }).waitFor();
  }
  await page.getByText("返回首页", { exact: true }).click();
  await page.waitForSelector(".catalog-table");
  await button("展开展台").waitFor();
  assert.ok(await page.locator(".exhibit").isHidden());
  await button("展开展台").click();
  await page.locator(".exhibit .pass-grip").waitFor();
  const params = new URL(page.url()).searchParams;
  assert.equal(params.get("platform"), "ChatGPT");
  assert.equal(params.get("max"), "200");
  assert.equal(params.get("view"), "table");
  await button("清空筛选").click();
  if (width > 740) {
    await page.route("**/api/offers?*", (route) => route.fulfill({ status: 503 }), { times: 1 });
  }
  await button("全部报价").click();
  if (width > 740) await button("重新加载").click();
  await page.waitForSelector(".catalog-offers tbody tr");
  assert.equal(await page.locator(".scope-line").count(), 1);
  await button("标准商品").click();
  await button("卡片").click();
  assert.equal(await cards.count(), total);
  for (const skin of ["dark", "si", "light"]) {
    await button("设置").click();
    await page.locator(`input[name=skin][value=${skin}]`).check();
    assert.equal(await page.locator("html").getAttribute("data-skin"), skin);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.keyboard.press("Escape");
  }

  await button("在线反馈").click();
  const sheet = page.getByRole("dialog", { name: "在线反馈" });
  await sheet.waitFor();
  const files = sheet.locator("input[type=file]");
  await files.setInputFiles({ name: "invalid.txt", mimeType: "text/plain", buffer: Buffer.from("text") });
  await sheet.getByRole("alert").waitFor();
  await files.setInputFiles("public/kele-32.png");
  await sheet.getByText("移除").click();
  for (const action of ["drop", "paste"]) {
    await sheet.locator("textarea").evaluate((target, action) => {
      const data = new DataTransfer();
      data.items.add(new File(["fixture"], action + ".png", { type: "image/png" }));
      target.dispatchEvent(action === "paste"
        ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
        : new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    }, action);
    await sheet.locator(".chat-pick").filter({ hasText: action + ".png" }).waitFor();
    await button("移除").click();
  }
  assert.ok(await button("发送").isDisabled());
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await page.close();
}

async function checkAdmin() {
  const page = await openPage(390, "/admin");
  await page.locator("#admin-password").fill("local-fixture");
  await page.getByRole("button", { name: "解锁后台" }).click();
  await page.getByRole("tablist").waitFor();
  const tabs = page.getByRole("tab");
  assert.equal(await tabs.count(), 7);
  for (const tab of await tabs.all()) {
    await tab.click();
    await page.locator("#" + await tab.getAttribute("aria-controls")).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await tabs.last().press("Home");
  assert.equal(await tabs.first().getAttribute("aria-selected"), "true");
  await page.close();
}

try {
  await checkMarket(1440);
  await checkMarket(390);
  await checkAdmin();
  assert.deepEqual(errors, []);
  console.log("Market, detail, feedback and admin checks passed");
} finally {
  await browser.close();
}
