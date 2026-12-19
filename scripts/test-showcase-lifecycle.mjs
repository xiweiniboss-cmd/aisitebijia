import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "vite";

export async function lifecycle(browser) {
  const entry = resolve("scripts/fixtures/showcase.jsx");
  const [{ output }] = await build({
    configFile: false, logLevel: "error",
    resolve: { alias: {
      "next/image": entry, "@/lib/data": entry, "@/components/PriceExplorer": entry, "@": resolve("src"),
    } },
    build: { write: false, lib: { entry, formats: ["es"] } },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const js = output.find(file => file.isEntry).code;
  const css = output.find(file => file.fileName.endsWith(".css")).source;

  const errors = [];
  async function mount(block) {
    const page = await browser.newPage({ viewport: { width: 320, height: 760 }, hasTouch: true });
    page.setDefaultTimeout(3000);
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.install({ time: new Date(2026, 0, 1) });
    await page.clock.pauseAt(new Date(2026, 0, 1, 0, 0, 1));
    await page.route("**/*", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/") return route.fulfill({ contentType: "text/html", body:
        '<html data-home-intro="pending"><body><div id="intro"></div><div id="home"></div>' +
        (block === "load" ? '<img src="/pending">' : "") + "</body></html>" });
      if (path === "/pending") return;
      if (path.startsWith("/api/")) errors.push(path);
      return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    });
    await page.goto("http://fixture.test/", { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: css });
    await page.evaluate(instrument, block);
    await page.addScriptTag({ type: "module", content: js });
    await page.waitForSelector(".showcase-intro[data-managed]");
    return page;
  }

  async function exited(page) {
    await page.waitForSelector(".showcase-intro", { state: "detached" });
    assert.equal(await page.locator("html[data-home-intro]").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.resources()), {
      timers: [], observers: 0, listeners: [], reads: 1,
    });
    assert.deepEqual(errors, []);
  }

  async function lateQuote(page) {
    await exited(page);
    assert.equal(await page.locator("#home").getByRole("status").textContent(), "正在加载最新报价…");
    await page.evaluate(() => window.quote());
    await page.waitForSelector(".exhibit .pass-grip");
    assert.equal(await page.locator(".exhibit .pass-back b").textContent(), "USD 23.45");
    await page.clock.runFor(13000);
    await exited(page);
    assert.deepEqual(await page.evaluate(() => [window.turns, window.landings]), [0, 0]);
    await page.close();
  }

  // CSS animations run on the compositor, independently of Playwright's clock.
  async function flip(page, mode) {
    await page.evaluate(mode => {
      window.quote(mode);
      document.querySelector(".intro-flight").getAnimations()[0].finish();
    }, mode);
    await page.waitForSelector('[data-quoted="true"]');
    await page.waitForSelector(".exhibit .pass-grip");
    const back = await page.locator(".intro-card .pass-back").textContent();
    assert.equal(back, await page.locator(".exhibit .pass-back").textContent());
    assert.match(back, mode === "out" ? /暂无价格有货 0/ : /USD 23\.45有货 3/);
    assert.match(back, /渠道 7最近更新　5分钟前/);
    await page.evaluate(() => document.querySelector(".intro-card").getAnimations()[0].finish());
  }

  for (const block of ["quote", "home", "load", "pet", "fonts", "decode"]) {
    const page = await mount(block);
    if (block !== "quote") await flip(page);
    await page.clock.runFor(11999);
    assert.ok(await page.locator('.showcase-intro[data-phase="opening"]').isVisible(), block);
    assert.ok(await page.evaluate(() => !!document.elementFromPoint(2, 2)?.closest(".showcase-intro")));
    await page.clock.runFor(1);
    if (block === "quote") await lateQuote(page);
    else {
      await exited(page);
      assert.ok(await page.locator(".exhibit .pass-grip").isVisible());
      await page.clock.runFor(1001);
      await exited(page);
      await page.close();
    }
  }

  for (const mode of ["empty", "failed", "reject"]) {
    const page = await mount();
    await page.evaluate(mode => window.quote(mode), mode);
    await exited(page);
    assert.deepEqual(await page.evaluate(() => [window.turns, window.landings]), [0, 0]);
    assert.equal(await page.locator(".pass-back").count(), 0);
    await page.close();
  }

  for (const action of ["keyboard", "wheel", "swipe", "motion", "unmount"]) {
    const page = await mount();
    const afterHint = action !== "keyboard";
    if (afterHint) {
      await page.clock.runFor(2700);
      await page.waitForSelector(".intro-wait");
    }
    const active = await page.evaluate(() => window.resources());
    assert.deepEqual(active.timers, [12000, afterHint ? 800 : 2700]);
    assert.equal(active.observers, 1);
    assert.ok(active.listeners.includes("wheel") && active.listeners.includes("change"));
    if (action === "keyboard") await page.keyboard.press("Escape");
    if (action === "wheel") await page.mouse.wheel(0, 100);
    if (action === "motion") await page.emulateMedia({ reducedMotion: "reduce" });
    if (action === "unmount") await page.evaluate(() => window.unmount());
    if (action === "swipe") {
      const session = await page.context().newCDPSession(page);
      for (const [type, y] of [["touchStart", 120], ["touchMove", 70], ["touchEnd"]]) {
        await session.send("Input.dispatchTouchEvent", { type, touchPoints: y ? [{ x: 10, y }] : [] });
      }
    }
    await lateQuote(page);
  }

  // Keep real CSS timing for a slow firstCard, including the visible back.
  const slow = await mount();
  await slow.clock.resume();
  await slow.waitForTimeout(5500);
  assert.ok(await slow.locator(".intro-wait").isVisible());
  assert.equal(await slow.locator(".intro-card .pass-back b").count(), 0);
  await slow.evaluate(() => window.quote());
  await slow.waitForFunction(() => {
    const card = document.querySelector(".intro-card");
    return card && new DOMMatrix(getComputedStyle(card).transform).m33 < -.95;
  });
  const price = await slow.locator(".intro-card .pass-back").textContent();
  assert.match(price, /USD 23\.45有货 3　渠道 7最近更新　5分钟前/);
  assert.equal(price, await slow.locator(".exhibit .pass-back").textContent());
  await exited(slow);
  assert.deepEqual(await slow.evaluate(() => [window.turns, window.landings]), [1, 1]);
  await slow.close();

  for (const step of ["lift", "turn", "land", "missing-end", "deadline", "out"]) {
    const page = await mount();
    if (step === "turn") {
      await page.evaluate(() => window.quote());
      await page.waitForSelector('[data-quoted="true"]');
    } else if (step !== "lift") {
      if (step === "deadline") await page.clock.runFor(11500);
      await flip(page, step);
      await page.waitForSelector('[data-phase="reveal"]');
    }
    if (step === "deadline") {
      await page.clock.runFor(500);
    } else if (step === "missing-end") {
      await page.evaluate(() => {
        document.addEventListener("animationend", e => e.stopImmediatePropagation(), true);
        document.querySelector(".intro-flight").getAnimations()[0].finish();
      });
      await page.clock.runFor(1499);
      assert.equal(await page.locator('[data-phase="reveal"]').count(), 1);
      await page.clock.runFor(1);
    } else if (step !== "out") {
      await page.evaluate(step => {
        const animation = document.getAnimations().find(a => a.animationName === "showcase-" + step);
        animation.cancel();
      }, step);
    }
    await exited(page);
    await page.close();
  }
  console.log("Showcase lifecycle checks passed");
}

// Track real registrations, without replacing the observer or timer behavior.
function instrument(block) {
  window.block = block;
  const pending = new Promise(() => {});
  if (block === "fonts") Object.defineProperty(document.fonts, "ready", { value: pending });
  if (block === "decode") HTMLImageElement.prototype.decode = () => pending;
  window.turns = 0;
  document.addEventListener("animationend", event => {
    if (event.animationName === "showcase-turn") window.turns++;
  });
  window.landings = 0;
  document.addEventListener("animationstart", event => {
    if (event.animationName === "showcase-land") window.landings++;
  });

  const timers = new Map();
  const schedule = window.setTimeout;
  const cancel = window.clearTimeout;
  window.setTimeout = (fn, ms, ...args) => {
    const id = schedule(() => {
      timers.delete(id);
      fn(...args);
    }, ms);
    timers.set(id, ms);
    return id;
  };
  window.clearTimeout = id => {
    timers.delete(id);
    cancel(id);
  };
  const observers = new Set();
  window.MutationObserver = class extends MutationObserver {
    observe(...args) {
      observers.add(this);
      super.observe(...args);
    }
    disconnect() {
      observers.delete(this);
      super.disconnect();
    }
  };
  const listeners = [];
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function(type, fn, options) {
    const globalInput = this === window && ["load", "keydown", "wheel"].includes(type);
    if (globalInput || this instanceof Animation || this instanceof MediaQueryList || this.classList?.contains("showcase-intro")) {
      listeners.push({ type, signal: options?.signal });
    }
    return add.call(this, type, fn, options);
  };
  window.resources = () => ({
    timers: [...timers.values()], observers: observers.size, reads: window.reads,
    listeners: listeners.filter(item => !item.signal?.aborted).map(item => item.type),
  });
}
