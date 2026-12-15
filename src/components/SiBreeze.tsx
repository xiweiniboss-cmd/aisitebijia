import type { CSSProperties } from "react";

// Stagger the leaves deterministically so the first frame also works during SSR.
export function SiBreeze() {
  return (
    <div className="si-breeze" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <span key={i} style={{
          left: `${(i * 37) % 100}%`,
          "--fall": `${9 + i % 6}s`,
          "--delay": `-${i * 2.73}s`,
          "--size": `${11 + (i * 7) % 16}px`,
        } as CSSProperties} />
      ))}
    </div>
  );
}
