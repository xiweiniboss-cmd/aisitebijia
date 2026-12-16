"use client";

import { useEffect, useRef, useState } from "react";
import { CardFace, CardQuote, type CardProduct } from "./ProductCard";
import "./showcase-intro.css";

function decodeBackground(src: string) {
  const image = new Image();
  image.src = src;
  return image.decode();
}

// The initial shell and window.load can both precede client-side filters,
// the all-offers request and the pet that changes the mobile card position.
function waitForHome(signal: AbortSignal) {
  return new Promise<HTMLElement>((resolve) => {
    const observer = new MutationObserver(check);
    function check() {
      const home = document.querySelector<HTMLElement>('[data-home-ready="true"], [data-home-error]');
      if (!home) return;
      if (!home.hasAttribute("data-home-error") && document.readyState !== "complete") return;
      observer.disconnect();
      resolve(home);
    }
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-home-ready"] });
    signal.addEventListener("abort", () => observer.disconnect());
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
    observer.observe(home, { childList: true, subtree: true, attributeFilter: ["data-ready"] });
    signal.addEventListener("abort", () => observer.disconnect());
    check();
  });
  const backgrounds = ["/card-etching.svg", "/showcase-orbit.svg"];
  if (document.documentElement.dataset.skin === "si") {
    backgrounds.push("/si-courtyard.webp", "/si-lake.webp", "/si-maple.svg");
  }
  const images = home.querySelectorAll<HTMLImageElement>(".explorer-nav img, .explorer-hero img");
  await Promise.allSettled([
    pet, document.fonts.ready, ...backgrounds.map(decodeBackground),
    ...Array.from(images, (image) => image.decode()),
  ]);
}

export function ShowcaseIntro({ firstCard }: { firstCard: Promise<CardProduct | null> }) {
  const [product, setProduct] = useState<CardProduct | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"opening" | "reveal" | "done">("opening");
  const [waiting, setWaiting] = useState(false);
  const done = phase === "done";

  useEffect(() => {
    const node = stage.current;
    const root = document.documentElement;
    if (!node) {
      delete root.dataset.homeIntro;
      return;
    }
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const skip = () => setPhase("done");
    // Don't revive a curtain that the pre-paint gate or CSS failsafe hid.
    if (motion.matches || !root.dataset.homeIntro || getComputedStyle(node).visibility === "hidden") {
      queueMicrotask(skip);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    node.dataset.managed = "true";
    // Scroll restoration and layout changes also fire scroll events. Only
    // intentional input should be able to interrupt a running sequence.
    node.addEventListener("click", skip, { signal });
    let touchY = 0;
    node.addEventListener("touchstart", (event) => {
      touchY = event.touches[0].clientY;
    }, { passive: true, signal });
    node.addEventListener("touchmove", (event) => {
      if (event.touches.length === 1 && Math.abs(event.touches[0].clientY - touchY) > 24) skip();
    }, { passive: true, signal });
    window.addEventListener("wheel", (event) => {
      if (Math.abs(event.deltaY) >= 8) skip();
    }, { passive: true, signal });
    window.addEventListener("keydown", (event) => {
      if (["Escape", "Enter", " ", "Tab", "PageDown", "ArrowDown"].includes(event.key)) skip();
    }, { signal });
    motion.addEventListener("change", skip, { signal });

    let hintTimer: number | undefined;
    async function reveal(stage: HTMLDivElement) {
      const lift = stage.querySelector(".intro-flight")?.getAnimations()[0];
      const turn = stage.querySelector(".intro-card")?.getAnimations()[0];
      const ready = waitForHome(signal).then(async (home) => {
        if (signal.aborted) return home;
        if (home.hasAttribute("data-home-error")) skip();
        else await waitForArtwork(home, signal);
        return home;
      });

      // Keep the front in view until the same quote as the first live card
      // is available. React commits the price and resumes the turn together.
      const flip = Promise.all([firstCard, lift?.finished.catch(() => {})]).then(async ([first]) => {
        if (signal.aborted) return;
        if (!first) return skip();
        setProduct(first);
        await turn?.finished.catch(() => {});
      });
      // Avoid mounting a one-frame loading message when the page is already
      // ready. Once shown, give it time to be read before fading it out.
      let minimum: Promise<void> | undefined;
      hintTimer = window.setTimeout(() => {
        setWaiting(true);
        minimum = new Promise(resolve => window.setTimeout(resolve, 800));
      }, 2700);
      const [home] = await Promise.all([ready, flip]);
      window.clearTimeout(hintTimer);
      await minimum;
      if (signal.aborted || home.hasAttribute("data-home-error")) return;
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
      setPhase("reveal");
    }
    void reveal(node);
    return () => {
      window.clearTimeout(hintTimer);
      controller.abort();
      if (!node.isConnected) delete root.dataset.homeIntro;
    };
  }, [done, firstCard]);

  if (done) return null;
  return (
    <div ref={stage} className="showcase-intro" data-phase={phase} aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.animationName === "showcase-land") setPhase("done");
      }}>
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
