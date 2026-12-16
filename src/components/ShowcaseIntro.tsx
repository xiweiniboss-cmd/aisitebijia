"use client";

import { useEffect, useRef, useState } from "react";
import { CardFace } from "./ProductCard";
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

export function ShowcaseIntro() {
  const stage = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"opening" | "reveal" | "done">("opening");
  const done = phase === "done";

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const skip = () => setPhase("done");
    if (motion.matches || window.scrollY || location.hash) {
      queueMicrotask(skip);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    node.dataset.managed = "true";
    for (const type of ["pointerdown", "keydown", "scroll"]) {
      window.addEventListener(type, skip, { signal });
    }
    motion.addEventListener("change", skip, { signal });

    async function reveal(stage: HTMLDivElement) {
      const turn = stage.querySelector(".intro-card")?.getAnimations()[0];
      const home = await waitForHome(signal);
      if (signal.aborted) return;
      if (home.hasAttribute("data-home-error")) return skip();
      await Promise.all([turn?.finished.catch(() => {}), waitForArtwork(home, signal)]);
      if (signal.aborted) return;
      // Read the final geometry only once. Animate the transform, never layout.
      const grip = home.querySelector(".exhibit .pass-grip");
      const card = stage.querySelector(".intro-flight");
      if (grip && card) {
        const target = grip.getBoundingClientRect();
        const start = card.getBoundingClientRect();
        if (target.width && start.width) {
          stage.style.setProperty("--dx", (target.left + target.width / 2 - innerWidth / 2) + "px");
          stage.style.setProperty("--dy", (target.top + target.height / 2 - innerHeight / 2) + "px");
          stage.style.setProperty("--ratio", String(target.width / start.width));
        }
      }
      setPhase("reveal");
    }
    void reveal(node);
    return () => controller.abort();
  }, [done]);

  if (done) return null;
  return (
    <div ref={stage} className="showcase-intro" data-phase={phase} aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.animationName === "showcase-land") setPhase("done");
      }}>
      <div className="pass-view" data-platform="ChatGPT">
        <div className="intro-flight">
          <div className="intro-card">
            <CardFace product={{ platform: "ChatGPT", displayName: "ChatGPT Plus 正价代充" }} />
            <div className="pass-face pass-back">
              <strong>可乐AI比价</strong>
              <div>AI 订阅，一站比价</div>
            </div>
          </div>
        </div>
        {phase === "opening" && <span className="intro-wait">正在加载… 点击跳过</span>}
      </div>
    </div>
  );
}
