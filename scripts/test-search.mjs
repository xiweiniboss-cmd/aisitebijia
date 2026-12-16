// Run against a local production build with demo data: node scripts/test-search.mjs http://localhost:4173 /path/to/chromium
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = process.argv[2] || "http://localhost:4173";
const browser = await chromium.launch({ executablePath: process.argv[3] });
const errors = [];

async function checkSearch(mobile) {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || /hydrat/i.test(message.text())) errors.push(message.text());
  });
  await page.goto(origin + "/?q=Chat");
  const input = page.getByRole("combobox", { name: "搜索商品、平台或渠道" });
  const list = page.getByRole("listbox");
  const options = list.getByRole("option");
  await page.waitForFunction(() => document.querySelector('[role="combobox"]')?.value === "Chat");
  assert.ok(await list.isHidden());
  await input.click();
  await list.locator("mark").first().waitFor();
  const names = await options.locator("strong").allTextContents();
  assert.ok(names.length <= 8 && names.every((name) => name.startsWith("ChatGPT")));
  assert.deepEqual(names, (await page.locator(".listing h2").allTextContents()).slice(0, names.length));
  const box = await list.boundingBox();
  const field = await page.locator(".explorer-search").boundingBox();
  assert.equal(box.width, field.width);
  assert.ok(box.height <= viewport.height / 2);
  assert.ok(await options.evaluateAll((items) => items.every((item) => item.offsetHeight >= 44)));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await input.press("ArrowUp");
  assert.equal(await input.getAttribute("aria-activedescendant"), await options.last().getAttribute("id"));
  await input.press("Escape");
  assert.ok(await list.isHidden());
  assert.equal(await input.inputValue(), "Chat");
  await input.fill("xyz123");
  await list.getByText("没找到“xyz123”相关商品").waitFor();
  await page.locator("h1").click();
  assert.ok(await list.isHidden());

  await input.fill("ＧＰＴ  plus");
  await list.getByText("ChatGPT Plus 正价代充", { exact: true }).waitFor();
  assert.equal(await options.count(), 1);
  assert.equal(new URL(page.url()).searchParams.get("q"), "ＧＰＴ  plus");
  if (mobile) {
    await options.first().tap();
  } else {
    await input.press("ArrowDown");
    await input.press("Enter");
  }
  await page.waitForURL("**/products/chatgpt-plus?**");
  const back = new URL(page.url()).searchParams.get("back");
  assert.equal(new URLSearchParams(back).get("q"), "ＧＰＴ  plus");
  await page.close();
}

try {
  await checkSearch(false);
  await checkSearch(true);
  assert.deepEqual(errors, []);
  console.log("Search checks passed");
} finally {
  await browser.close();
}
