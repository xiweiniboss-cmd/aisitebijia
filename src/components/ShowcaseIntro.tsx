"use client";

import { useEffect, useRef, useState } from "react";
import { CardSurfaces } from "./ProductCard";
import "./showcase-intro.css";

// This sibling of Suspense starts with the page shell. Streaming in the
// quotes cannot restart the animation or replace the card mid-turn.
export function ShowcaseIntro() {
  const stage = useRef<HTMLDivElement>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const skip = () => setDone(true);
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches || window.scrollY || location.hash || !node.getAnimations().length) {
      queueMicrotask(skip);
      return;
    }

    // Aim at the actual showcase, including the space reserved for the pet.
    // If the data is still loading the card simply fades out in the centre.
    const observer = new ResizeObserver(aim);
    function aim() {
      if (!node) return;
      const grip = document.querySelector(".explorer .exhibit .pass-grip");
      if (!grip) return;
      observer.observe(grip);
      const box = grip.getBoundingClientRect();
      if (!box.width) return;
      node.style.setProperty("--stage-x", (box.left + box.width / 2) + "px");
      node.style.setProperty("--stage-y", (box.top + box.height / 2) + "px");
      node.style.setProperty("--stage-width", box.width + "px");
    }
    aim();
    observer.observe(document.body);
    window.addEventListener("resize", aim);
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    window.addEventListener("scroll", skip);
    motion.addEventListener("change", skip);
    const fallback = window.setTimeout(skip, 4000);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", aim);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("scroll", skip);
      motion.removeEventListener("change", skip);
      window.clearTimeout(fallback);
    };
  }, [done]);

  if (done) return null;
  return (
    <div className="showcase-intro exhibit" ref={stage} aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.animationName === "showcase-lifetime") setDone(true);
      }}>
      <div className="pass-view" data-platform="ChatGPT">
        <div className="intro-card">
          <div className="pass-solid">
            <CardSurfaces product={{ platform: "ChatGPT", displayName: "ChatGPT Plus 正价代充" }}>
              <strong>可乐AI比价</strong>
              <div>AI 订阅，一站比价</div>
            </CardSurfaces>
          </div>
        </div>
      </div>
    </div>
  );
}
