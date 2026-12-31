"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardFace, CardQuote, type CardProduct } from "./ProductCard";
import "./showcase-intro.css";

// Stop awaiting shared data and browser promises without cancelling their work.
// A late rejection is still handled, but cannot resume the intro.
function interruptible<T>(task: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    task.then(resolve, reject);
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

async function decodeBackground(src: string) {
  const image = new Image();
  image.src = src;
  return image.decode();
}

// The initial shell and window.load can both precede client-side filters,
// the all-offers request and the pet that changes the mobile card position.
function waitForHome(signal: AbortSignal) {
  return new Promise<HTMLElement>((resolve, reject) => {
    const observer = new MutationObserver(check);
    function check() {
      const home = document.querySelector<HTMLElement>('[data-home-ready="true"], [data-home-error]');
      if (!home) return;
      if (!home.hasAttribute("data-home-error") && document.readyState !== "complete") return;
      observer.disconnect();
      resolve(home);
    }
    observer.observe(document.body, {
      childList: true, subtree: true, attributeFilter: ["data-home-ready", "data-home-error"],
    });
    signal.addEventListener("abort", () => {
      observer.disconnect();
      reject(signal.reason);
    }, { once: true });
    window.addEventListener("load", check, { once: true, signal });
    check();
  });
}

async function waitForArtwork(home: HTMLElement, signal: AbortSignal) {
  const pet = new Promise<void>((resolve) => {
    const observer = new MutationObserver(check);
    function check() {
      if (home.querySelector('[data-pet-pending], .si-area[data-ready="false"]')) return;
      observer.disconnect();
      resolve();
    }
    observer.observe(home, { childList: true, subtree: true, attributeFilter: ["data-ready", "data-pet-pending"] });
    signal.addEventListener("abort", () => {
      observer.disconnect();
      resolve();
    }, { once: true });
    check();
  });
  const backgrounds = ["/card-etching.svg", "/showcase-orbit.svg"];
  if (document.documentElement.dataset.skin === "si") {
    backgrounds.push("/si-courtyard.webp", "/si-lake.webp", "/si-maple.svg");
  }
  const images = home.querySelectorAll<HTMLImageElement>(".explorer-nav img, .explorer-hero img");
  await interruptible(Promise.allSettled([
    pet, document.fonts.ready, ...backgrounds.map(decodeBackground),
    ...Array.from(images, async (image) => image.decode()),
  ]), signal);
}

export function ShowcaseIntro({ firstCard }: { firstCard: Promise<CardProduct | null> }) {
  const [product, setProduct] = useState<CardProduct | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"opening" | "reveal" | "done">("opening");
  const [waiting, setWaiting] = useState(false);
  const done = phase === "done";
  const landing = useRef<{ finish: () => void; signal: AbortSignal } | null>(null);

  // CSS animationcancel can be absent if the animation is cancelled before
  // its first frame. Listen to the actual animation as soon as React commits.
  useLayoutEffect(() => {
    if (phase !== "reveal" || !landing.current) return;
    const { finish, signal } = landing.current;
    // Keep a grace period for a slow compositor or a lost animationend.
    const timer = window.setTimeout(finish, 1500);
    signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    const animation = stage.current?.querySelector(".intro-flight")?.getAnimations()[0];
    animation?.addEventListener("cancel", finish, { signal });
  }, [phase]);

  useEffect(() => {
    const node = stage.current;
    const root = document.documentElement;
    if (!node || done) return;
    // Observe rejection even when the pre-paint gate skips this intro.
    const quote = Promise.resolve(firstCard).catch(() => null);

    const controller = new AbortController();
    const { signal } = controller;
    const finish = () => {
      if (signal.aborted) return;
      controller.abort();
      delete root.dataset.homeIntro;
      setPhase("done");
    };
    const cleanup = () => {
      controller.abort();
      if (!node.isConnected) delete root.dataset.homeIntro;
    };
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Don't revive a curtain that the pre-paint gate or CSS failsafe hid.
    if (motion.matches || !root.dataset.homeIntro || getComputedStyle(node).visibility === "hidden") {
      queueMicrotask(finish);
      return cleanup;
    }

    // One budget for the entire managed sequence, including the landing.
    const deadline = window.setTimeout(finish, 12_000);
    let hintTimer: number | undefined;
    signal.addEventListener("abort", () => {
      window.clearTimeout(deadline);
      window.clearTimeout(hintTimer);
      landing.current = null;
    }, { once: true });
    node.dataset.managed = "true";
    node.addEventListener("animationcancel", (event) => {
      if (["showcase-lift", "showcase-turn", "showcase-land"].includes(event.animationName)) finish();
    }, { signal });
    node.addEventListener("animationend", (event) => {
      if (event.animationName === "showcase-land") finish();
    }, { signal });
    // Scroll restoration and layout changes also fire scroll events. Only
    // intentional input should be able to interrupt a running sequence.
    node.addEventListener("click", finish, { signal });
    let touchY = 0;
    node.addEventListener("touchstart", (event) => {
      touchY = event.touches[0].clientY;
    }, { passive: true, signal });
    node.addEventListener("touchmove", (event) => {
      if (event.touches.length === 1 && Math.abs(event.touches[0].clientY - touchY) > 24) finish();
    }, { passive: true, signal });
    window.addEventListener("wheel", (event) => {
      if (Math.abs(event.deltaY) >= 8) finish();
    }, { passive: true, signal });
    window.addEventListener("keydown", (event) => {
      if (["Escape", "Enter", " ", "Tab", "PageDown", "ArrowDown"].includes(event.key) ||
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) finish();
    }, { signal });
    motion.addEventListener("change", finish, { signal });

    async function reveal(stage: HTMLDivElement) {
      const lift = stage.querySelector(".intro-flight")?.getAnimations()[0];
      const turn = stage.querySelector(".intro-card")?.getAnimations()[0];
      const lifted = lift && interruptible(lift.finished, signal).catch(finish);
      const ready = waitForHome(signal).then(async (home) => {
        if (signal.aborted) return home;
        if (home.hasAttribute("data-home-error")) finish();
        else await waitForArtwork(home, signal);
        return home;
      });

      // Keep the front in view until the same quote as the first live card
      // is available. React commits the price and resumes the turn together.
      const flip = interruptible(quote, signal).then(async (first) => {
        if (!first) return finish();
        await lifted;
        if (!signal.aborted) setProduct(first);
      });
      // Avoid mounting a one-frame loading message when the page is already
      // ready. Once shown, give it time to be read before fading it out.
      let minimum: Promise<void> | undefined;
      hintTimer = window.setTimeout(() => {
        setWaiting(true);
        minimum = new Promise(resolve => {
          const timer = window.setTimeout(resolve, 800);
          signal.addEventListener("abort", () => {
            window.clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      }, 2700);
      const [home] = await Promise.all([ready, flip, turn && interruptible(turn.finished, signal)]);
      window.clearTimeout(hintTimer);
      await minimum;
      if (signal.aborted) return;
      if (home.hasAttribute("data-home-error")) return finish();
      // Read the final geometry only once. Animate the transform, never layout.
      const grip = home.querySelector(".exhibit .pass-grip");
      const card = stage.querySelector(".intro-flight");
      if (grip && card) {
        const target = grip.getBoundingClientRect();
        const start = card.getBoundingClientRect();
        // A reload may restore the catalog halfway down the page. Fade in
        // place instead of sending the card to an off-screen destination.
        if (target.width && start.width && target.top >= 0 && target.bottom <= innerHeight) {
          stage.style.setProperty("--dx", (target.left + target.width / 2 - innerWidth / 2) + "px");
          stage.style.setProperty("--dy", (target.top + target.height / 2 - innerHeight / 2) + "px");
          stage.style.setProperty("--ratio", String(target.width / start.width));
        }
      }
      landing.current = { finish, signal };
      setPhase("reveal");
    }
    void reveal(node).catch(finish);
    return cleanup;
  }, [done, firstCard]);

  if (done) return null;
  return (
    <div ref={stage} className="showcase-intro" data-phase={phase} aria-hidden="true">
      <div className="pass-view" data-platform={product?.platform ?? "ChatGPT"}>
        <div className="intro-flight">
          <div className="intro-card" data-quoted={Boolean(product)}>
            <CardFace product={product ?? { platform: "ChatGPT", displayName: "可乐AI比价" }} />
            <div className="pass-face pass-back">
              {product && <CardQuote product={product} />}
            </div>
          </div>
        </div>
        {waiting && <span className="intro-wait">正在加载… 点击跳过</span>}
      </div>
    </div>
  );
}
