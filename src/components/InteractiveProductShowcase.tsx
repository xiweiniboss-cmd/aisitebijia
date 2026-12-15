"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { platformOptions } from "@/lib/offers";
import type { ExplorerProductSummary } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { BrandIcon } from "./BrandIcon";
import { CardFace, ProductCard } from "./ProductCard";
import { cardData, nextShowcaseTier } from "./cardData";
import "./showcase-intro.css";

// Start with one popular product per platform, then include the rest of the catalog.
function orderShowcase(products: ExplorerProductSummary[]) {
  const byCount = [...products].sort((a, b) => b.offerCount - a.offerCount);
  const plus = byCount.find((item) => item.id === "chatgpt-plus" && item.inStockCount > 0);
  const featured = platformOptions.flatMap((platform) => {
    if (platform === "ChatGPT" && plus) return [plus];
    return byCount.filter((item) => item.platform === platform).slice(0, 1);
  });
  const deck = [...featured, ...byCount.filter((item) => !featured.includes(item))];
  // Keep two different platforms on either side of the first selection.
  if (featured.length >= 3) {
    const [previous] = deck.splice(1, 1);
    deck.push(previous);
  }
  return deck;
}

export function InteractiveProductShowcase({ products, hrefFor, children }: {
  products: ExplorerProductSummary[];
  hrefFor: (slug: string) => string;
  children: ReactNode;
}) {
  const deck = useMemo(() => orderShowcase(products), [products]);
  const [index, setIndex] = useState(0);
  const [intro, setIntro] = useState(deck[0]?.platform === "ChatGPT" ? "playing" : "off");
  const scene = useRef<HTMLDivElement>(null);
  const start = useRef<{ id: number; x: number } | null>(null);
  const count = deck.length;
  const position = count ? index % count : 0;
  const current = deck[position];

  useEffect(() => {
    if (intro !== "playing") return;
    const skip = () => setIntro("done");
    // CSS also finishes without hydration. Don't replay on restored pages or deep links.
    if (window.scrollY || location.hash || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      queueMicrotask(skip);
      return;
    }
    window.addEventListener("pointerdown", skip);
    window.addEventListener("keydown", skip);
    window.addEventListener("scroll", skip);
    const fallback = window.setTimeout(skip, 4000);
    return () => {
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("scroll", skip);
      window.clearTimeout(fallback);
    };
  }, [intro]);

  if (!current) return <section className="explorer-hero">{children}</section>;

  const next = nextShowcaseTier(current, deck);
  function select(position: number) {
    setIntro("off");
    setIndex(position);
  }
  const change = (delta: number) => select((position + delta + count) % count);
  const nearby = (delta: number) => deck[(position + delta + count) % count];
  function focusCard() {
    requestAnimationFrame(() => scene.current?.querySelector<HTMLElement>(".pass-grip")?.focus({ preventScroll: true }));
  }
  function beginSwipe(e: PointerEvent<HTMLDivElement>) {
    if (intro === "playing" || !e.isPrimary || e.button !== 0 || (e.target as Element).closest(".pass-grip,button")) return;
    start.current = { id: e.pointerId, x: e.clientX };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function endSwipe(e: PointerEvent<HTMLDivElement>) {
    if (start.current?.id !== e.pointerId) return;
    const delta = e.clientX - start.current.x;
    start.current = null;
    if (Math.abs(delta) > 36) change(delta < 0 ? 1 : -1);
  }

  return (
    <section className="explorer-hero">
      {children}
      <div className="exhibit" role="group" aria-label="三维商品展台，两侧滑动或按 Page Up、Page Down 切换商品"
        onPointerDown={beginSwipe} onPointerUp={endSwipe} onPointerCancel={() => { start.current = null; }}
        onKeyDown={(e) => {
          if (e.key === "PageUp" || e.key === "PageDown") {
            e.preventDefault();
            change(e.key === "PageUp" ? -1 : 1);
            focusCard();
          }
        }}>
        <div className="exhibit-scene" ref={scene} data-intro={intro}
          onAnimationEnd={(event) => {
            if (event.animationName === "showcase-reveal") setIntro("done");
          }}>
          {count > 1 && [-1, 1].map((delta) => (
            <div key={delta} className={`exhibit-wing ${delta < 0 ? "left-wing" : "right-wing"}`}
              data-platform={nearby(delta).platform} aria-hidden="true">
              <CardFace product={cardData(nearby(delta))} />
            </div>
          ))}
          <ProductCard key={current.id} product={cardData(current)} nextTier={next ? {
            name: next.displayName,
            select: () => {
              select(deck.indexOf(next));
              focusCard();
            },
          } : null} />
        </div>
        {count > 1 && (
          <div className="exhibit-switch" aria-label="左右滑动切换商品" role="group">
            <button onClick={() => change(-1)} aria-label="上一件商品"><ChevronLeft size={19} /></button>
            <span>{String(position + 1).padStart(2, "0")}<i>/</i>{String(count).padStart(2, "0")}</span>
            <button onClick={() => change(1)} aria-label="下一件商品"><ChevronRight size={19} /></button>
          </div>
        )}
      </div>
      <div className="exhibit-info" aria-live="polite" aria-atomic="true">
        <div>
          <strong><BrandIcon platform={current.platform} />{current.displayName}</strong>
          <small>{current.productType} · {current.inStockCount ? "有货" : "缺货"} · {current.offerCount + current.outOfStockCount} 条报价</small>
        </div>
        <b><span className="sr-only">有货最低价</span>{formatCurrency(current.lowestPrice, current.lowestOffer?.currency)}</b>
        <Link href={hrefFor(current.slug)} prefetch={false}>查看报价 <ArrowUpRight size={17} /></Link>
      </div>
    </section>
  );
}
