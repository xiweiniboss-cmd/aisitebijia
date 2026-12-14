"use client";

import { MessageCircle, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { openFeedback, UnreadBadge } from "./FeedbackLink";
import styles from "./SiPet.module.css";

const positionKey = "aisitebijia.si.position.v1";
const minTop = 80; // Clear both sticky navigation bars.
const lines = [
  "博士，祀在这里。哪条报价和店里对不上？把链接也告诉我吧。",
  "博士，慢慢挑。下单前，别忘了再看一眼店里的库存和价格哦。",
  "博士，有想看的订阅还没收录吗？写在反馈里，祀会很高兴的。",
];

type Position = { side: "left" | "right"; bottom: number };
type Drag = { id: number; startX: number; startY: number; rect: DOMRect; moved: boolean };

function readPosition(): Position {
  try {
    const saved = JSON.parse(localStorage.getItem(positionKey) ?? "null");
    if ((saved?.side === "left" || saved?.side === "right") && Number.isFinite(saved.bottom)) return saved;
  } catch { /* Storage can be disabled. */ }
  return { side: "right", bottom: 16 };
}

// Keep the saved height independent of temporary adjustments for the page underneath.
function dock(pet: HTMLElement, { side, bottom }: Position) {
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
  const size = pet.offsetHeight;
  const maxTop = height - size - 12;
  const top = Math.max(minTop, Math.min(maxTop, height - size - bottom));
  const gap = (rect: DOMRect) => side === "left" ? rect.left : width - rect.right;

  // Only check section bounds, never every row in a long price list.
  const controls = document.querySelectorAll(
    ".explorer-search, .exhibit-switch, .pass-tools, .exhibit-info, .catalog-platforms, " +
    ".catalog-toolbar, .catalog-active, .catalog-filters, .quote-controls, .oos-section summary",
  );
  const obstacles = Array.from(controls, el => el.getBoundingClientRect())
    .filter(r => r.height && gap(r) < 72 && r.bottom > 0 && r.top < height);
  const candidates = [top, ...obstacles.flatMap(r => [r.top - size - 4, r.bottom + 4])];
  const freeTop = candidates.sort((a, b) => Math.abs(a - top) - Math.abs(b - top))
    .find(y => y >= minTop && y <= maxTop && obstacles.every(r => y + size <= r.top || y >= r.bottom));
  const y = freeTop ?? top;

  // On narrow screens fit the portrait into the outer gutter and card padding.
  let room = freeTop === undefined ? 16 : 72;
  for (const el of document.querySelectorAll(".catalog-grid, .catalog-table, .offer-table, .product-stage, .exhibit-wing")) {
    const rect = el.getBoundingClientRect();
    if (rect.top < y + size && rect.bottom > y) {
      room = Math.min(room, gap(rect) + (el.matches(".catalog-table:not(.catalog-offers)") ? 0 : 16));
    }
  }
  pet.dataset.side = side;
  pet.style.setProperty("--room", Math.max(16, room) + "px");
  pet.style.setProperty("--bottom", height - y - size + "px");
}

// Fit the prompt into a free vertical gap, without moving the saved pet position.
function placePrompt(prompt: HTMLElement, handle: HTMLElement) {
  const pet = handle.getBoundingClientRect();
  const box = prompt.getBoundingClientRect();
  const height = prompt.scrollHeight + 2;
  const targets = document.querySelectorAll(
    ".explorer-stats, .product-stats, .explorer-search, .explorer-suggestions, .pass-tools, " +
    ".exhibit-switch, .exhibit-info, .catalog-platforms, .catalog-toolbar, .catalog-active, .catalog-filters, " +
    ".quote-controls, .oos-section summary, .listing-price a, .offer-action a, .catalog-table a",
  );
  const blocks = [pet, ...Array.from(targets, el => el.getBoundingClientRect())]
    .filter(r => r.height && r.bottom > minTop && r.top < innerHeight && r.left < box.right && r.right > box.left)
    .sort((a, b) => a.top - b.top);
  let start = minTop;
  const gaps = [];
  for (const block of [...blocks, { top: innerHeight, bottom: innerHeight }]) {
    const space = block.top - 8 - start;
    if (space > 0) {
      const top = Math.max(start, Math.min(pet.bottom + 8, block.top - 8 - height));
      gaps.push({ top, space, distance: Math.min(Math.abs(top - pet.bottom), Math.abs(top + height - pet.top)) });
    }
    start = Math.max(start, block.bottom + 8);
  }
  const gap = gaps.sort((a, b) => Math.min(height, b.space) - Math.min(height, a.space) || a.distance - b.distance)[0];
  // Landscape phones may have room for only a single line of actions.
  if (!gap || gap.space < height) prompt.dataset.compact = "";
  if (gap && gap.space >= prompt.offsetHeight) {
    prompt.style.top = gap.top + "px";
    return;
  }

  // When controls fill a short viewport, use the free space in the sticky header.
  const nav = document.querySelector(".explorer-nav, .detail-nav");
  const brand = nav?.querySelector("a")?.getBoundingClientRect();
  const links = nav?.querySelector(".explorer-links, .detail-links")?.getBoundingClientRect();
  if (brand && links && links.left - brand.right >= 230) {
    const width = Math.min(box.width, links.left - brand.right - 10);
    prompt.dataset.nav = "";
    prompt.style.width = width + "px";
    prompt.style.left = (links.left + brand.right - width) / 2 + "px";
    prompt.style.top = (links.top + links.bottom - prompt.offsetHeight) / 2 + "px";
  } else if (gap) {
    prompt.style.top = gap.top + "px";
  }
}

export function SiPet() {
  const prompt = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const position = useRef<Position>({ side: "right", bottom: 16 });
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState(-1);
  const [image, setImage] = useState<"loading" | "ready" | "failed">("loading");
  // A cached image or a network error can finish before hydration.
  const checkImage = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete) setImage(img.naturalWidth ? "ready" : "failed");
  }, []);

  useEffect(() => {
    const pet = root.current;
    if (!pet || image !== "ready") return;
    position.current = readPosition();
    function update() {
      if (pet && !drag.current) dock(pet, position.current);
    }
    update();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(document.body);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
    };
  }, [image]);

  useLayoutEffect(() => {
    if (!open || !prompt.current || !button.current) return;
    placePrompt(prompt.current, button.current);
    const hide = () => setOpen(false);
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) hide();
    }
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", hide);
    window.addEventListener("resize", hide);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", hide);
      window.removeEventListener("resize", hide);
    };
  }, [open]);

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressClick.current = false;
    drag.current = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      rect: event.currentTarget.getBoundingClientRect(), moved: false,
    };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || event.pointerId !== d.id) return;
    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;
    if (!d.moved) {
      if (Math.abs(dx) + Math.abs(dy) <= 6) return;
      d.moved = true;
      setOpen(false);
    }
    const x = Math.max(-d.rect.left, Math.min(dx, document.documentElement.clientWidth - d.rect.right));
    const y = Math.max(minTop - d.rect.top, Math.min(dy, window.innerHeight - d.rect.bottom - 12));
    event.currentTarget.style.translate = x + "px " + y + "px";
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || event.pointerId !== d.id || !root.current) return;
    if (event.type === "pointerup") move(event);
    drag.current = null;
    if (!d.moved) return;
    suppressClick.current = true;
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.translate = "";
    position.current = {
      side: rect.left + rect.width / 2 < document.documentElement.clientWidth / 2 ? "left" : "right",
      bottom: Math.round(window.innerHeight - rect.bottom),
    };
    dock(root.current, position.current);
    try {
      localStorage.setItem(positionKey, JSON.stringify(position.current));
    } catch { /* Keep the position for this page even without storage. */ }
  }

  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  if (image === "failed") return null;
  return (
    <div ref={root} className={styles.pet} onKeyDown={e => {
      if (open && e.key === "Escape") close();
    }}>
      <button
        type="button"
        ref={button}
        className={styles.handle}
        aria-label="祀的提示"
        aria-expanded={open}
        title="点击祀查看提示，拖动可移动"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onClick={event => {
          if (suppressClick.current && event.detail !== 0) return;
          if (!open) setLine(i => (i + 1) % lines.length);
          setOpen(!open);
        }}
      >
        <picture>
          <source media="(prefers-reduced-motion: reduce)" srcSet="/pet/si-cutout.png" />
          <img ref={checkImage} src="/pet/si-idle.webp" width={354} height={640} alt="" draggable={false}
            fetchPriority="low" onLoad={() => setImage("ready")} onError={() => setImage("failed")} />
        </picture>
        <UnreadBadge />
      </button>
      {open && (
        <div ref={prompt} className={styles.prompt} role="dialog" aria-label="祀的提示">
          <div className="flex items-center justify-between">
            <strong className="text-[#54f2ce]">祀</strong>
            <button type="button" aria-label="收起提示" onClick={close}><X size={17} /></button>
          </div>
          <p aria-live="polite">{lines[line]}</p>
          <span>博士，请讲。</span>
          <button type="button" className={styles.chat} onClick={() => { close(); openFeedback(); }}>
            <MessageCircle size={15} /> 在线反馈
          </button>
        </div>
      )}
    </div>
  );
}
