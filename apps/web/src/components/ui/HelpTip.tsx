"use client";

import { useEffect, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";

interface HelpTipProps {
  text: string;
  label?: string;
  align?: "left" | "center" | "right";
}

export function HelpTip({ text, label = "More info", align = "center" }: HelpTipProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const alignClass =
    align === "left"
      ? "left-0"
      : align === "right"
      ? "right-0"
      : "left-1/2 -translate-x-1/2";

  return (
    <span
      ref={ref}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-zinc-500 hover:text-[var(--cp-cyan)] focus:text-[var(--cp-cyan)] focus:outline-none transition-colors"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <span
          role="tooltip"
          className={`vl-card-elevated pointer-events-none absolute bottom-full z-50 mb-2 w-60 rounded-lg p-2.5 text-[11px] font-normal normal-case tracking-normal leading-relaxed shadow-xl ${alignClass}`}
          style={{ color: "var(--vl-text)" }}
        >
          {text}
        </span>
      )}
    </span>
  );
}
