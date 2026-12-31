"use client";

import { Move3d, RotateCcw, Wifi } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { BrandIcon } from "@/components/BrandIcon";
import type { cardData } from "./cardData";
import { formatCurrency, formatRelativeTime } from "@/lib/utils";
import "./product-card.css";

export type CardProduct = ReturnType<typeof cardData>;

const initial = { x: 10, y: -19 };
const tapDistance = 6;
const tapDuration = 300;
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const radians = Math.PI / 180;
const faceNormal = (x: number, y: number) => Math.cos(x * radians) * Math.cos(y * radians);
const shortest = (angle: number) => angle - 360 * Math.round(angle / 360);

type Drag = {
  id: number;
  canTap: boolean;
  left: number;
  top: number;
  time: number;
  vx: number;
  vy: number;
  scale: number;
};

function withinTapDistance(e: PointerEvent<HTMLDivElement>, d: Drag) {
  return Math.hypot(e.clientX - d.left, e.clientY - d.top) <= tapDistance;
}

type CardLabel = Pick<CardProduct, "platform" | "displayName">;

export function CardSurfaces({ product, children }: { product: CardLabel; children: ReactNode }) {
  return (
    <>
      <CardFace product={product} />
      {[-3, -2, -1, 0, 1, 2, 3].map((z) => (
        <i key={z} className="pass-layer" style={{ transform: `var(--pose) translateZ(${z}px)` }} />
      ))}
      <i className="pass-edge edge-left" /><i className="pass-edge edge-right" />
      <i className="pass-edge edge-top" /><i className="pass-edge edge-bottom" />
      <div className="pass-face pass-back">{children}</div>
    </>
  );
}

export function CardQuote({ product }: { product: CardProduct }) {
  return (
    <>
      <strong>{product.displayName}</strong>
      <div><span>有货最低价</span><b>{formatCurrency(product.lowestPrice, product.currency)}</b></div>
      <div>有货 {product.inStockCount}　渠道 {product.offerCount}</div>
      <small suppressHydrationWarning>最近更新　{formatRelativeTime(product.latestSeenAt)}</small>
    </>
  );
}

export function CardFace({ product }: { product: CardLabel }) {
  return (
    <div className="pass-face pass-front">
      <svg className="pass-chip" viewBox="0 0 40 30" fill="none" stroke="currentColor">
        <path d="M0 10h12l6-10m4 0 6 10h12M0 20h12l6 10m4 0 6-10h12M12 10v10m16-10v10" />
      </svg>
      <Wifi className="pass-wifi" />
      <BrandIcon platform={product.platform} className="pass-mark" />
      <strong>{product.displayName}</strong>
    </div>
  );
}

export function ProductCard({ product, nextTier }: {
  product: CardProduct;
  // The showcase passes null for a single tier. Standalone cards keep immediate rotation.
  nextTier?: { name: string; select: () => void } | null;
}) {
  const instructions = useId();
  const solid = useRef<HTMLDivElement>(null);
  const angle = useRef({ ...initial });
  const drag = useRef<Drag | null>(null);
  const frame = useRef(0);
  const [status, setStatus] = useState("正面");

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // Only the solid rotates. Its stationary hit area still works exactly edge-on.
  function paint(x: number, y: number) {
    angle.current = { x, y };
    const node = solid.current;
    if (!node) return;
    node.style.setProperty("--pose", `rotateX(${x}deg) rotateY(${y}deg) rotateZ(-8deg)`);
    // Cull the far face explicitly when the browser flattens preserve-3d layers.
    node.toggleAttribute("data-back", faceNormal(x, y) < 0);
    node.style.setProperty("--glint", `${48 + 44 * Math.sin(y * radians)}%`);
    node.style.setProperty("--light", `${48 - 45 * Math.sin(x * radians)}%`);
  }

  function finishRotation() {
    frame.current = 0;
    const { x, y } = angle.current;
    const normal = faceNormal(x, y);
    setStatus(Math.abs(normal) < 0.12 ? "侧面" : normal > 0 ? "正面" : "背面");
  }

  function turnTo(x: number, y: number) {
    cancelAnimationFrame(frame.current);
    const start = performance.now();
    const from = angle.current;
    function step(now: number) {
      const progress = reduced() ? 1 : Math.min(1, Math.max(0, now - start) / 330);
      const ease = 1 - (1 - progress) ** 3;
      paint(from.x + shortest(x - from.x) * ease, from.y + shortest(y - from.y) * ease);
      if (progress < 1) frame.current = requestAnimationFrame(step);
      else {
        paint(x, y);
        finishRotation();
      }
    }
    step(start);
  }

  function begin(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    // A press that stops a turn or inertia is never a tap.
    const canTap = nextTier !== undefined && !frame.current;
    cancelAnimationFrame(frame.current);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      canTap,
      id: e.pointerId, left: e.clientX, top: e.clientY, time: e.timeStamp, vx: 0, vy: 0,
      scale: 240 / e.currentTarget.clientWidth,
    };
    if (!canTap) {
      e.currentTarget.dataset.touched = "true";
      setStatus("旋转中");
    }
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    // Keep the original coordinates and time until the gesture becomes a drag.
    if (d.canTap) {
      if (withinTapDistance(e, d)) return;
      d.canTap = false;
      e.currentTarget.dataset.touched = "true";
      setStatus("旋转中");
    }
    const dt = Math.max(8, e.timeStamp - d.time);
    const dx = -(e.clientY - d.top) * d.scale;
    const dy = (e.clientX - d.left) * d.scale;
    d.vx = d.vx * 0.45 + dx / dt * 0.55;
    d.vy = d.vy * 0.45 + dy / dt * 0.55;
    d.time = e.timeStamp;
    d.left = e.clientX;
    d.top = e.clientY;
    paint(angle.current.x + dx, angle.current.y + dy);
  }

  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (d.canTap) {
      if (e.type === "pointerup" && e.timeStamp - d.time <= tapDuration && withinTapDistance(e, d)) {
        nextTier?.select();
      }
      return;
    }
    const { vx, vy } = d;
    const speed = Math.hypot(vx, vy);
    if (e.type !== "pointerup" || reduced() || e.timeStamp - d.time > 85 || speed < 0.02) {
      finishRotation();
      return;
    }
    // Integrate a damped velocity in elapsed time, capping travel even on a fast flick.
    const start = performance.now();
    const from = angle.current;
    const gain = Math.min(1, 0.46 / speed);
    function coast(now: number) {
      const elapsed = Math.max(0, now - start);
      const distance = gain * 150 * (1 - Math.exp(-elapsed / 150));
      paint(from.x + vx * distance, from.y + vy * distance);
      if (elapsed < 720 && !reduced()) frame.current = requestAnimationFrame(coast);
      else finishRotation();
    }
    frame.current = requestAnimationFrame(coast);
  }

  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (drag.current) return;
    if (e.key === "Enter" && e.shiftKey && nextTier !== undefined) {
      e.preventDefault();
      if (!e.repeat && !frame.current) nextTier?.select();
      return;
    }
    e.currentTarget.dataset.touched = "true";
    const { x, y } = angle.current;
    switch (e.key) {
      case "ArrowLeft": turnTo(x, y - 30); break;
      case "ArrowRight": turnTo(x, y + 30); break;
      case "ArrowUp": turnTo(x + 30, y); break;
      case "ArrowDown": turnTo(x - 30, y); break;
      case "Enter":
      case " ": turnTo(0, faceNormal(x, y) > 0 ? 180 : 0); break;
      case "Home": turnTo(initial.x, initial.y); break;
      default: return;
    }
    e.preventDefault();
  }

  return (
    <div className="pass-view" data-platform={product.platform}>
      <div
        className="pass-grip" tabIndex={0} role="group"
        aria-label={`${product.displayName} 三维商品卡${nextTier ? `，点击查看 ${nextTier.name}` : ""}`}
        aria-keyshortcuts={nextTier ? "Shift+Enter" : undefined}
        aria-describedby={instructions} onKeyDown={keyboard}
        onPointerDown={begin} onPointerMove={move} onPointerUp={finish}
        onPointerCancel={finish} onLostPointerCapture={finish}
      >
        <div className="pass-solid" ref={solid} aria-hidden="true">
          <CardSurfaces product={product}>
            <CardQuote product={product} />
          </CardSurfaces>
        </div>
        {nextTier && <span className="pass-next" aria-hidden="true">点击看 {nextTier.name}</span>}
        <span className="sr-only" id={instructions}>
          {nextTier && "按 Shift + Enter 查看同平台下一档。"}
          拖动或按方向键旋转，回车或空格翻面，Home 键复位。{product.productType}，
          有货最低价 {formatCurrency(product.lowestPrice, product.currency)}，有货 {product.inStockCount}，
          共 {product.offerCount} 个渠道。最近更新 <span suppressHydrationWarning>{formatRelativeTime(product.latestSeenAt)}</span>。
        </span>
        <span className="sr-only" role="status">{status}</span>
      </div>
      <div className="pass-tools">
        <span><Move3d size={16} />{status === "旋转中" ? status : "拖动旋转"}</span>
        <button type="button" onClick={() => turnTo(initial.x, initial.y)} aria-label="复位，恢复初始视角">
          <RotateCcw size={14} />复位
        </button>
      </div>
    </div>
  );
}
