import { useEffect, useState } from "react";
import "./si-idle.css";

const moliang = "/pet/moliang.webp";
type Act = "wink" | "sing" | "paint" | "ink";

// Draw on the original 243 × 448 canvas. Only the props mirror when 祀 changes sides.
export function SiIdle({ left }: { left: boolean }) {
  const [act, setAct] = useState<Act | null>(null);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const companion = new Image();
    let timer: number;
    let previous: Act | undefined;
    const bag: Act[] = [];

    function schedule(first: boolean) {
      if (!motion.matches || document.hidden || document.querySelector(".chat-sheet[open]")) return;
      if (!companion.src) companion.src = moliang;
      timer = window.setTimeout(play, first ? 2300 + Math.random() * 2000 : 6500 + Math.random() * 5500);
    }

    function play() {
      if (document.querySelector("dialog[open], .explorer-search:focus-within")) return schedule(false);
      // Play every act once and avoid a repeat across rounds.
      if (!bag.length) {
        bag.push("wink", "sing", "paint");
        if (companion.complete && companion.naturalWidth) bag.push("ink");
      }
      const choices = bag.filter((choice) => choice !== previous);
      const choice = choices[Math.floor(Math.random() * choices.length)];
      bag.splice(bag.indexOf(choice), 1);
      previous = choice;
      setAct(choice);
      timer = window.setTimeout(() => {
        setAct(null);
        schedule(false);
      }, choice === "wink" ? 1600 : 3600);
    }

    function reset() {
      window.clearTimeout(timer);
      setAct(null);
      schedule(true);
    }

    schedule(true);
    motion.addEventListener?.("change", reset);
    document.addEventListener("visibilitychange", reset);
    window.addEventListener("feedback-visibility", reset);
    return () => {
      window.clearTimeout(timer);
      motion.removeEventListener?.("change", reset);
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("feedback-visibility", reset);
    };
  }, []);

  return (
    <svg key={act} className="si-idle" data-act={act} viewBox="0 0 243 448" aria-hidden="true" focusable="false">
      <g className="si-lids">
        <path fill="#c3d6b0" d="M76 132 88 126 88 145Z" />
        <path fill="#ffe7e2" d="M87 133Q98 119 124 139L126 155Q105 160 88 154Z" />
        <path fill="#352937" d="M84 139Q103 153 121 146Q105 158 89 145L86 146 88 143Z" />
        {act !== "wink" && (
          <>
            <path fill="#c1d4b6" d="M164 141 185 158 166 164Z" />
            <path fill="#ffe7e2" d="M144 148Q159 135 172 152L168 163Q155 171 144 163Z" />
            <path fill="#352937" d="M146 153Q160 162 175 154L172 158 174 161 169 160Q155 164 146 153Z" />
          </>
        )}
        <path stroke="#fa9395" strokeWidth="2.5" strokeLinecap="round" d="m99 155-3 3m9-2-3 3m53 6-3 2m8-1-3 2" />
        {act && <path fill="#ffe7e2" stroke="#773d46" strokeWidth="2" d="M123 171q7 8 14 2" />}
      </g>
      {act === "sing" && (
        <g className="si-voice">
          <path fill="#873b48" d="M123 171q8-2 15 2c-2 13-16 10-15-2" />
          <path fill="#ff9591" d="M125 177q5-3 10 1-5 6-10-1" />
        </g>
      )}
      <g transform={left ? "translate(243 0) scale(-1 1)" : undefined}>
        {act === "wink" && (
          <g className="si-spark" fill="#ffe18a" stroke="#fff9d6" strokeWidth="3">
            <path d="M44 77Q48 100 66 104Q48 108 44 131Q40 108 22 104Q40 100 44 77" />
            <path fill="#72ffe0" d="m72 64 4 10 9 4-9 4-4 10-4-10-9-4 9-4Z" />
          </g>
        )}
        {act === "sing" && (
          <g stroke="#253542" strokeWidth="3" strokeLinejoin="round">
            {["#7afbe1", "#ffdc7a", "#ffa7b9"].map((color) => (
              <path key={color} className="si-note" fill={color}
                d="M0 0v-34q14 12 19 6-1 16-13 10V4C6 18-17 20-17 9Q-17-1 0 0Z" />
            ))}
          </g>
        )}
        {act === "paint" && <Painting />}
        {act === "ink" && (
          <g>
            <g className="si-inkpool" stroke="#8edecf" strokeWidth="3">
              <ellipse cx="56" cy="391" rx="48" ry="10" fill="#142138" />
              <ellipse cx="56" cy="390" rx="35" ry="5" fill="none" opacity=".5" />
            </g>
            <g className="si-moliang">
              <image href={moliang} x="-42" y="-75" width="84" height="151" />
            </g>
            <path className="si-love" fill="#ff8b99" stroke="#fff6dc" strokeWidth="3"
              d="M42 98C-3 73 27 51 42 71C57 51 87 73 42 98Z" />
          </g>
        )}
      </g>
    </svg>
  );
}

const heart = "M118 327C103 311 48 283 57 250C64 221 101 220 118 248C135 220 172 221 179 250C188 283 133 311 118 327Z";
const heartLength = 365.64; // SVG units, so the painted stroke follows the tip of the brush.

function Painting() {
  return (
    <g className="si-paint">
      <path d={heart} fill="#164847" fillOpacity=".72" stroke="#142e39" strokeWidth="15" strokeLinejoin="round"
        className="si-paper" />
      <path d={heart} fill="none" stroke="#74ffe2" strokeWidth="9" strokeLinecap="round" strokeDasharray={heartLength}
        strokeDashoffset={heartLength}>
        <animate attributeName="stroke-dashoffset" from={heartLength} to="0" begin=".35s" dur="1.85s" fill="freeze" />
      </path>
      <g>
        <animateMotion path={heart} begin=".35s" dur="1.85s" fill="freeze" />
        <g className="si-brush" stroke="#352937" strokeWidth="3" strokeLinejoin="round">
          <path fill="#294956" d="M-19-28-62-92q-5-7-11-2t-1 9l44 65Z" />
          <path stroke="#90f1d4" d="m-64-81 24 35" />
          <path fill="#ffce71" d="m-66-75 12-9 4 6-12 9Z" />
          <path fill="#344658" d="m-42-39 12-9 15 22-12 8Z" />
          <path fill="#fff5d4" d="M-27-21C-29-5-11-9 0 0C-8-9 1-29-15-31Z" />
          <path fill="#3fe6cf" d="M0 0Q-5-5-20-8L-14-16-11-13-5-21Z" />
          <path fill="#ffdd82" d="m-33-25 16-12 4 6-16 12Z" />
        </g>
      </g>
      <path className="si-shine" fill="#fff7a6" d="m118 252 7 17 15 6-15 6-7 18-7-18-15-6 15-6Z" />
    </g>
  );
}
