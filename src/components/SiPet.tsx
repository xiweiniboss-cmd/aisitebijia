import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { ChatStatus } from "./FeedbackChat";
import { SiIdle } from "./SiIdle";
import "./si-pet.css";

const storageKey = "si-pet:v1";
type Dock = { left: boolean; heightRatio: number; folded: boolean };
type Drag = { id: number; x: number; y: number; origin: DOMRect };

function readDock(): Dock {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (value && typeof value.left === "boolean" && typeof value.folded === "boolean"
      && Number.isFinite(value.heightRatio) && value.heightRatio >= 0 && value.heightRatio <= 1) {
      return value;
    }
  } catch {
    // Safari may deny access to storage.
  }
  return { left: false, heightRatio: 1, folded: false };
}

function clamp(value: number, max: number) {
  return Math.max(0, Math.min(value, max));
}

// Keep the full-size character between the search field and the first
// control or price list on the chosen edge. A wide screen may have room
// beside these elements, even when they fill the viewport vertically.
function dockSpace(rect: DOMRect, x: number, width: number, height: number) {
  const overlaps = (box: DOMRect) => box.right > x && box.left < x + width;
  let top = rect.top;
  let bottom = rect.bottom;
  const search = document.querySelector(".explorer-search")?.getBoundingClientRect();
  if (search && overlaps(search)) {
    if (rect.bottom - search.bottom < height + 8 && search.top - top >= height + 8) {
      bottom = search.top - 8;
    } else {
      top = Math.max(top, search.bottom + 8);
    }
  }
  // Keep the dock below the overview controls, even as its stage folds.
  const toggle = document.querySelector(".exhibit-toggle")?.getBoundingClientRect();
  if (toggle && overlaps(toggle)) top = Math.max(top, toggle.bottom + 8);
  for (const element of document.querySelectorAll(
    ".market-summary[data-collapsed=true], .exhibit-switch, .pass-tools, .exhibit-info a, .catalog-platforms, .catalog-toolbar, .product-stats > div:first-child, .quotes",
  )) {
    const box = element.getBoundingClientRect();
    if (overlaps(box)) bottom = Math.min(bottom, box.top - 8);
  }
  return { top, bottom };
}

const lines = [
  "管理员，别急着下单。多比两家，省下的茶钱归我。",
  "管理员，这报价不对劲？把截图给我，我去问个明白。",
  "管理员，渠道打不开就来找我。才没特意等你呢。",
  "管理员，又发现新渠道了？说来听听，兴许我会夸你。",
  "管理员，低价可不等于划算。看清是月卡还是周卡了吗？",
  "管理员，想找的订阅没上榜？写给我，别一个人翻到天黑。",
  "管理员，有货却买不了？报上渠道名，我替你跑一趟。",
];

function avoidActions(x: number, y: number, top: number, bottom: number) {
  // Probe only the column below the avatar, even on pages with many quotes.
  for (const dy of [2, 22, 42]) {
    const action = document.elementsFromPoint(x, y + dy)
      .find((el) => el.matches(".listing-price a, .offer-action a, .catalog-table a, .exhibit-info a, .catalog-toolbar button, .catalog-platforms button, .exhibit-toggle, .quote-actions select"));
    if (!action) continue;
    const box = action.getBoundingClientRect();
    return box.top - 50 >= top ? box.top - 50 : Math.min(box.bottom + 6, bottom - 44);
  }
  return y;
}

export default function SiPet() {
  const [line, setLine] = useState(lines[0]);
  const [unread, setUnread] = useState(0);
  const [presence, setPresence] = useState("正在连线…");
  const [dock, setDock] = useState(readDock);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [crowded, setCrowded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [held, setHeld] = useState(false);
  const folded = dock.folded || (crowded && !expanded);
  const area = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);

  // FeedbackChat owns the status poll (only once a visitor has written).
  // The pet just mirrors it and asks for fresh presence when its bubble opens.
  useEffect(() => {
    let previous = 0;
    function onStatus(event: Event) {
      const detail = (event as CustomEvent<ChatStatus>).detail;
      if (!detail) return;
      setPresence(detail.presence);
      setUnread(detail.unread);
      if (detail.unread > previous) {
        setLine("管理员，站长回复你啦！");
        setOpen(true);
      }
      previous = detail.unread;
    }
    function onChat() {
      setOpen(false);
      setUnread(0);
      previous = 0;
    }
    window.addEventListener("feedback-status", onStatus);
    window.addEventListener("feedback-visibility", onChat);
    return () => {
      window.removeEventListener("feedback-status", onStatus);
      window.removeEventListener("feedback-visibility", onChat);
    };
  }, []);

  useEffect(() => {
    if (open) window.dispatchEvent(new Event("feedback-status-refresh"));
  }, [open]);

  function save(next: Dock) {
    setDock(next);
    setOpen(false);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Keep the in-memory position when persistence is unavailable.
    }
  }

  useLayoutEffect(() => {
    const bounds = area.current;
    const pet = slot.current;
    if (!bounds || !pet) return;
    const bubble = pet.querySelector<HTMLElement>(".si-bubble");

    // Measure the expanded footprint even when folded, so the automatic
    // avatar doesn't oscillate between sizes as the price list scrolls by.
    function place() {
      if (!bounds || !pet || drag.current) return;
      const rect = bounds.getBoundingClientRect();
      const { offsetHeight: height, offsetWidth: width } = pet;
      const x = dock.left ? rect.left : rect.right - width;
      const { top, bottom } = dockSpace(rect, x, width, height);
      const tight = bottom - top < height;
      setCrowded(tight);
      const size = folded ? 44 : height;
      const limit = tight ? rect.bottom : bottom;

      const preferred = rect.top + (rect.height - size) * dock.heightRatio;
      let y = Math.min(limit - size, Math.max(top, preferred));
      if (folded) y = avoidActions(dock.left ? rect.left + 32 : rect.right - 32, y, rect.top, rect.bottom);
      pet.style.top = y - rect.top + "px";
      // Anchor to the viewport edge in CSS between resize events (notably on WebKit).
      pet.style.left = dock.left ? "0px" : folded ? "calc(100% - 44px)" : "auto";
      if (bubble) {
        // The scroll's rollers extend 12px beyond the paper on both ends.
        const edge = 12;
        const paperTop = Math.min(y + edge, rect.bottom - bubble.offsetHeight - edge);
        bubble.style.top = Math.max(rect.top + edge, paperTop) - y + "px";
      }
    }

    function scroll() {
      setExpanded(false);
      setOpen(false);
      place();
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(bounds);
    observer.observe(pet);
    // Reposition when folding the stage or when a long plan title wraps.
    const stage = document.querySelector(".market-summary, .product-stage");
    if (stage) observer.observe(stage);
    if (bubble) observer.observe(bubble);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", place);
    };
  }, [dock, folded, status, open]);

  function closeBubble() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") closeBubble();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !slot.current) return;
    moved.current = false;
    if (folded) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
      setHeld(true);
      drag.current = {
        id: event.pointerId, x: event.clientX, y: event.clientY, origin: slot.current.getBoundingClientRect(),
      };
    } catch {
      setStatus("failed");
    }
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const from = drag.current;
    if (from?.id !== event.pointerId || !area.current || !slot.current) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!moved.current && Math.hypot(dx, dy) < 6) return;
    moved.current = true;
    setOpen(false);
    const rect = area.current.getBoundingClientRect();
    slot.current.style.left = clamp(from.origin.left + dx - rect.left, rect.width - from.origin.width) + "px";
    slot.current.style.top = clamp(from.origin.top + dy - rect.top, rect.height - from.origin.height) + "px";
  }

  function finish(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId || !slot.current || !area.current) return;
    drag.current = null;
    setHeld(false);
    if (!moved.current) return;
    const rect = area.current.getBoundingClientRect();
    const box = slot.current.getBoundingClientRect();
    save({
      left: box.left + box.width / 2 < rect.left + rect.width / 2,
      heightRatio: clamp((box.top - rect.top) / Math.max(1, rect.height - box.height), 1),
      folded: false,
    });
  }

  if (status === "failed") return null;
  return (
    <div ref={area} className="si-area" data-ready={status === "ready"}>
      <div ref={slot} className="si-pet" data-left={dock.left} data-crowded={crowded} data-folded={folded}>
        <button ref={trigger} className="si-character" type="button"
          aria-label={folded ? "展开桌宠祀" : "和祀对话，可拖动到屏幕两侧"}
          aria-expanded={folded ? false : open}
          onPointerDown={start} onPointerMove={move} onPointerUp={finish}
          onLostPointerCapture={finish} onPointerCancel={finish}
          onClick={(event) => {
            if (event.detail && moved.current) return;
            if (folded) {
              setExpanded(true);
              save({ ...dock, folded: false });
            } else {
              if (!open) setLine(unread ? "管理员，站长回复你啦！" : lines[Math.floor(Math.random() * lines.length)]);
              setOpen(!open);
            }
          }}>
          <span className="si-figure">
            <picture>
              <source type="image/webp" srcSet="/pet/si.webp" />
              <img loading="lazy" src="/pet/si.png" alt="" width="243" height="448" draggable={false}
                onLoad={() => setStatus("ready")} onError={() => setStatus("failed")} />
            </picture>
            {status === "ready" && !folded && !open && !held && <SiIdle left={dock.left} />}
          </span>
        </button>
        {unread > 0 && <span className="si-unread" aria-label={unread + " 条未读消息"}>{Math.min(99, unread)}</span>}
        {!folded && (
          <button className="si-fold" type="button" aria-label="收起桌宠祀"
            onClick={() => {
              save({ ...dock, folded: true });
              trigger.current?.focus({ preventScroll: true });
            }}>收起</button>
        )}
        {open && (!folded || unread > 0) && (
          <div className="si-bubble si-scroll" role="dialog" aria-label="祀的提示">
            <span className="si-ink" aria-hidden="true" />
            <strong>祀</strong>
            <button type="button" aria-label="关闭提示" onClick={closeBubble}>×</button>
            <p>{line}</p>
            <div className="si-actions">
              <small>{presence}</small>
              <button className="si-chat" type="button" onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event("open-feedback-chat"));
              }}>我需要反馈</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
