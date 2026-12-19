// Run against a local production build: node scripts/test-showcase.mjs http://localhost:3000 /path/to/chromium
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { lifecycle } from "./test-showcase-lifecycle.mjs";

const origin = process.argv[2] || "http://localhost:3000";
const browser = await chromium.launch({ executablePath: process.argv[3] });
const errors = [];
const transform = (page) => page.locator(".pass-solid .pass-front").evaluate((node) => getComputedStyle(node).transform);

async function waitForReset(page, expected) {
  await page.waitForFunction((pose) =>
    getComputedStyle(document.querySelector(".pass-solid .pass-front")).transform === pose,
    expected, { timeout: 3000 });
}

async function openHome(options) {
  const page = await browser.newPage(options);
  const requests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/offers") requests.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.addInitScript(() => {
    window.landings = 0;
    window.introStarts = [];
    window.introPrices = [];
    // Only sample the back when it actually faces the viewer.
    function sampleBack() {
      const card = document.querySelector(".intro-card");
      if (card && new DOMMatrix(getComputedStyle(card).transform).m33 < -.95) {
        window.introPrices.push(card.querySelector(".pass-back b")?.textContent);
      }
      if (!window.introStarts.length || card) requestAnimationFrame(sampleBack);
    }
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(sampleBack);
    document.addEventListener("animationstart", (event) => {
      if (event.animationName === "showcase-land") window.landings++;
      if (event.animationName === "showcase-turn") {
        window.introStarts.push(getComputedStyle(event.target.querySelector(".pass-back")).visibility);
      }
    });
  });
  await page.goto(origin, { waitUntil: "load" });
  await page.waitForSelector(".listing");
  await page.waitForSelector(".showcase-intro", { state: "detached", timeout: 6500 });
  assert.deepEqual(requests, [], "the streamed homepage should not fetch a second quote");
  assert.equal(await page.locator("html[data-home-intro]").count(), 0);
  assert.equal(await page.evaluate(() => window.landings), options.reducedMotion === "reduce" ? 0 : 1);
  assert.deepEqual(await page.evaluate(() => window.introStarts),
    options.reducedMotion === "reduce" ? [] : ["visible"]);
  if (options.reducedMotion !== "reduce") {
    const prices = await page.evaluate(() => window.introPrices);
    const expected = await page.locator(".exhibit .pass-back b").textContent();
    assert.ok(prices.length > 1 && prices.every(price => price && price === expected),
      "the entire visible back must show the same price as the interactive card");
  }
  return page;
}

async function fit(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.equal(overflow, 0);
}

async function center(page) {
  const box = await page.locator(".pass-grip").boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width };
}

// Keep a request pending beyond the original four-second timeout. A slow
// response must keep the card visible, then trigger exactly one landing.
async function slowHome(path, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const gate = Promise.withResolvers();
  let requests = 0;
  await page.route(path, async route => {
    requests++;
    await gate.promise;
    await route.continue();
  });
  await page.addInitScript(() => {
    window.landings = 0;
    document.addEventListener("animationstart", event => {
      if (event.animationName === "showcase-land") window.landings++;
    });
  });
  try {
    await page.goto(origin + url, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".intro-card");
    await page.waitForSelector(".showcase-intro[data-managed]");
    // A synthetic scroll models restoration without a user gesture.
    await page.evaluate(() => window.scrollTo(0, 1));
    await page.waitForTimeout(4400);
    assert.ok(await page.locator(".intro-wait").isVisible());
    assert.ok(await page.locator('.showcase-intro[data-phase="opening"]').isVisible());
    assert.equal(await page.evaluate(() => window.landings), 0);
  } finally {
    gate.resolve();
  }
  await page.waitForSelector(".showcase-intro", { state: "detached", timeout: 8000 });
  assert.equal(requests, 1);
  assert.equal(await page.evaluate(() => window.landings), 1);
  assert.ok(await page.locator('[data-home-ready="true"]').isVisible());
  await page.close();
}

async function failedOffers(offline) {
  const page = await browser.newPage();
  page.on("pageerror", error => errors.push(error.message));
  let requests = 0;
  await page.route("**/api/offers?*", route => {
    requests++;
    return offline ? route.abort("internetdisconnected") : route.fulfill({ status: 500 });
  });
  await page.goto(origin + "/?scope=offers");
  await page.waitForSelector('[data-home-ready="true"]', { timeout: 6000 });
  await page.waitForSelector(".showcase-intro", { state: "detached", timeout: 6500 });
  assert.equal(requests, 1);
  assert.equal(await page.locator("html[data-home-intro]").count(), 0);
  assert.ok(await page.locator(".exhibit .pass-grip").isVisible());
  await page.close();
}

async function noHydration() {
  const page = await browser.newPage();
  await page.route("**/*.js*", route => route.abort());
  await page.goto(origin);
  const intro = page.locator(".showcase-intro:not([data-managed])");
  await intro.waitFor({ state: "visible" });
  assert.equal(await intro.evaluate(node => {
    const guard = node.getAnimations().find(animation => animation.animationName === "intro-failsafe");
    guard.finish();
    return guard.effect.getTiming().delay;
  }), 12000);
  await intro.waitFor({ state: "hidden", timeout: 1000 });
  await page.close();
}

async function skipOpening() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.goto(origin, { waitUntil: "commit" });
  await page.waitForSelector('.showcase-intro[data-managed][data-phase="opening"]');
  assert.ok(await page.evaluate(() => !!document.elementFromPoint(12, 42)?.closest(".showcase-intro")));
  await page.touchscreen.tap(12, 42);
  await page.waitForSelector(".showcase-intro", { state: "detached", timeout: 1500 });
  assert.equal(new URL(page.url()).pathname, "/");
  await page.close();
}

async function anchoredHome() {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.turns = 0;
    document.addEventListener("animationstart", event => {
      if (event.animationName === "showcase-turn") window.turns++;
    });
  });
  await page.goto(origin + "/#catalog");
  await page.waitForSelector('[data-home-ready="true"]');
  assert.equal(await page.evaluate(() => window.turns), 0);
  assert.ok(await page.locator(".showcase-intro").isHidden());
  await page.close();
}

async function desktop() {
  const page = await openHome({ viewport: { width: 1440, height: 960 } });
  await fit(page);
  const { x, y, width } = await center(page);
  const initial = await transform(page);
  const front = page.locator(".pass-solid .pass-front");
  const back = page.locator(".pass-back");
  assert.ok(await front.isVisible() && !await back.isVisible());
  const grip = page.locator(".pass-grip");
  const side = () => grip.locator('[role="status"]').textContent();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width * 109 / 240, y, { steps: 6 });
  assert.notEqual(await transform(page), initial);
  // Leave the original hit area without releasing, then stop on the back.
  await page.mouse.move(x + width * 199 / 240, y, { steps: 6 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  assert.equal(await side(), "背面");
  assert.ok(await back.isVisible() && !await front.isVisible());
  await page.locator(".pass-tools button").click();
  await waitForReset(page, initial);

  await grip.press("ArrowUp");
  await page.waitForTimeout(420);
  assert.notEqual(await transform(page), initial);
  await grip.press("Enter");
  await grip.getByText("背面", { exact: true }).waitFor({ timeout: 3000 });
  assert.equal(await side(), "背面");
  const name = page.locator(".exhibit-info strong");
  const first = await name.textContent();
  await grip.press("PageDown");
  assert.notEqual(await name.textContent(), first);
  await page.locator(".exhibit-switch button").first().click();
  assert.equal(await name.textContent(), first);

  await page.getByRole("button", { name: "表格", exact: true }).click();
  await page.waitForSelector(".catalog-table");
  assert.equal(new URL(page.url()).searchParams.get("view"), "table");
  await page.reload();
  await page.waitForSelector(".catalog-table");
  await page.keyboard.press("Escape");
  await page.locator(".exhibit-info a").click();
  await page.waitForSelector(".product-stage");
  assert.equal(await page.locator("h1").textContent(), first);
  const detail = await center(page);
  await page.mouse.move(detail.x, detail.y);
  await page.mouse.down();
  await page.mouse.move(detail.x + detail.width * 0.8, detail.y + 15, { steps: 5 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  assert.equal(await side(), "背面");
  assert.ok(await back.isVisible() && !await front.isVisible());
  const turns = await page.evaluate(() => window.introStarts.length);
  await page.getByText("返回首页", { exact: true }).click();
  await page.waitForSelector(".catalog-table");
  assert.ok(await page.locator(".showcase-intro").isHidden());
  assert.equal(await page.evaluate(() => window.introStarts.length), turns);
  assert.equal(new URL(page.url()).searchParams.get("view"), "table");
  await page.close();
}

async function mobile() {
  const page = await openHome({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const session = await page.context().newCDPSession(page);
  const touch = (type, x, y) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: x === undefined ? [] : [{ x, y, id: 1 }],
  });
  const { x, y } = await center(page);
  const before = await transform(page);
  await touch("touchStart", x, y);
  await touch("touchMove", x + 54, y - 46);
  await touch("touchMove", x + 94, y - 68);
  await touch("touchEnd");
  await page.waitForTimeout(50);
  const released = await transform(page);
  assert.notEqual(released, before);
  await page.waitForTimeout(820);
  assert.notEqual(await transform(page), released, "expected inertia after release");
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.locator(".pass-tools button").tap();
  await waitForReset(page, before);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await touch("touchStart", x, y);
  await touch("touchMove", x - 72, y + 20);
  await touch("touchEnd");
  await page.waitForTimeout(80);
  const reduced = await transform(page);
  assert.notEqual(reduced, before);
  await page.waitForTimeout(300);
  assert.equal(await transform(page), reduced);
  await touch("touchStart", x, y);
  await touch("touchMove", x + 42, y);
  await touch("touchCancel");
  await page.waitForTimeout(100);
  assert.notEqual(await page.locator('.pass-grip [role="status"]').textContent(), "旋转中");
  const product = page.locator(".exhibit-info strong");
  const first = await product.textContent();
  // Swipe on the left wing. The floating chat assistant occupies the right edge.
  await touch("touchStart", 41, y);
  await touch("touchMove", 100, y);
  await touch("touchEnd");
  await page.waitForTimeout(120);
  assert.notEqual(await product.textContent(), first);
  await touch("touchStart", 41, y);
  await touch("touchMove", 41, y - 35);
  await touch("touchMove", 41, y - 140);
  await touch("touchEnd");
  await page.waitForTimeout(220);
  assert.ok(await page.evaluate(() => window.scrollY > 0), "scroll outside the grip");
  for (const width of [390, 320, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await fit(page);
  }
  await page.close();
}

try {
  await lifecycle(browser);
  await (await openHome({ reducedMotion: "reduce" })).close();
  await slowHome("**/api/offers?*", "/?scope=offers");
  await slowHome("**/pet/si.webp", "/");
  await failedOffers(false);
  await failedOffers(true);
  await noHydration();
  await skipOpening();
  await anchoredHome();
  await desktop();
  await mobile();
  assert.deepEqual(errors, []);
  console.log("Showcase checks passed");
} finally {
  await browser.close();
}
