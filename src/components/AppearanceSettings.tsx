"use client";

import { Check, ChevronDown, Leaf, Moon, Settings, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const skins = [
  { id: "light", label: "纯白", icon: Sun },
  { id: "dark", label: "深色", icon: Moon },
  { id: "si", label: "祀的画", icon: Leaf },
] as const;

export function AppearanceSettings() {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function choose(skin: (typeof skins)[number]["id"]) {
    document.documentElement.setAttribute("data-skin", skin);
    try {
      localStorage.setItem("kele-skin", skin);
    } catch { /* The current page still works without persistent storage. */ }
  }

  return (
    <div className="appearance" ref={root}>
      <button className="appearance-trigger" aria-label="设置" type="button" ref={trigger} aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <Settings size={17} aria-hidden /><span>设置</span><ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <fieldset className="skin-picker">
          <legend>网站皮肤</legend>
          {skins.map(({ id, label, icon: Icon }) => (
            <label key={id}>
              <input type="radio" name="skin" value={id}
                defaultChecked={(document.documentElement.dataset.skin || "light") === id}
                onChange={() => choose(id)} />
              <span className="skin-sample" data-sample={id}><Icon size={18} aria-hidden /></span>
              {label}{id === "light" && <small>默认</small>}
              <Check className="skin-check" size={18} aria-hidden />
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
