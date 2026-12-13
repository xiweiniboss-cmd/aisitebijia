"use client";

import { Wifi } from "lucide-react";
import type { PointerEvent } from "react";
import { BrandIcon } from "@/components/BrandIcon";

function tiltCard(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType !== "mouse" || !window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
  const stage = event.currentTarget;
  const bounds = stage.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width - 0.5;
  const y = (event.clientY - bounds.top) / bounds.height - 0.5;
  stage.style.setProperty("--tilt-x", `${-y * 16}deg`);
  stage.style.setProperty("--tilt-y", `${x * 22}deg`);
}

function resetCard(event: PointerEvent<HTMLDivElement>) {
  event.currentTarget.style.removeProperty("--tilt-x");
  event.currentTarget.style.removeProperty("--tilt-y");
}

export function ProductCard({ platform, name }: { platform: string; name: string }) {
  return (
    <div className="card-space" aria-hidden="true" onPointerMove={tiltCard} onPointerLeave={resetCard} onPointerCancel={resetCard}>
      <div className="card-stack">
        <div className="card-face">
          <svg className="card-chip" viewBox="0 0 40 30" fill="none" stroke="currentColor">
            <path d="M0 10h12l6-10m4 0 6 10h12M0 20h12l6 10m4 0 6-10h12M12 10v10m16-10v10" />
          </svg>
          <Wifi className="card-nfc" />
          <BrandIcon platform={platform} className="card-emblem" />
          <span>{name}</span>
        </div>
      </div>
    </div>
  );
}
