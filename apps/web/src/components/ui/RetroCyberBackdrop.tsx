"use client";

import { useEffect, useState } from "react";

export function RetroCyberBackdrop({ crtEnabled }: { crtEnabled: boolean }) {
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [isLight, setIsLight] = useState(false);

  useEffect(() => {
    const syncTheme = () => {
      setIsLight(document.documentElement.getAttribute("data-theme") === "light");
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;

    const handleMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      setParallax({ x: -nx * 10, y: -ny * 7 });
    };

    window.addEventListener("pointermove", handleMove, { passive: true });
    return () => window.removeEventListener("pointermove", handleMove);
  }, []);

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none"
    >
      {/* Crisp cat-free pixel-art retro cyberpunk laboratory wallpaper */}
      <div
        className="absolute -inset-6 transition-transform duration-300 ease-out will-change-transform"
        style={{
          transform: `translate3d(${parallax.x}px, ${parallax.y}px, 0) scale(1.04)`,
        }}
      >
        <img
          src="/images/retro-cyber-lab.jpg"
          alt=""
          className={`h-full w-full object-cover object-center transition-all duration-500 ${
            isLight
              ? "opacity-22 brightness-125 saturate-90"
              : "opacity-85 brightness-[0.82] contrast-[1.06]"
          }`}
          style={{ imageRendering: "pixelated" }}
        />
      </div>

      {/* Atmosphere scrim for crisp foreground legibility */}
      <div
        className="absolute inset-0 transition-all duration-500"
        style={{
          background: isLight
            ? "linear-gradient(180deg, rgba(235, 244, 255, 0.80) 0%, rgba(226, 239, 255, 0.72) 55%, rgba(219, 234, 254, 0.84) 100%)"
            : "linear-gradient(180deg, rgba(6, 13, 27, 0.68) 0%, rgba(9, 19, 38, 0.56) 45%, rgba(6, 13, 27, 0.76) 100%)",
        }}
      />

      {/* Ambient phosphor aquarium & terminal glows matching the lab palette */}
      <div
        className="cp-glow-pulse absolute -bottom-24 -left-24 h-96 w-96 rounded-full"
        style={{
          background: isLight
            ? "radial-gradient(circle, rgba(14, 165, 233, 0.16) 0%, transparent 70%)"
            : "radial-gradient(circle, rgba(92, 200, 255, 0.22) 0%, transparent 70%)",
        }}
      />
      <div
        className="cp-glow-pulse-slow absolute -top-20 -right-16 h-[28rem] w-[28rem] rounded-full"
        style={{
          background: isLight
            ? "radial-gradient(circle, rgba(16, 185, 129, 0.14) 0%, transparent 70%)"
            : "radial-gradient(circle, rgba(94, 242, 182, 0.16) 0%, transparent 70%)",
        }}
      />
      <div
        className="absolute bottom-1/3 right-1/4 h-72 w-72 rounded-full"
        style={{
          background: isLight
            ? "radial-gradient(circle, rgba(244, 63, 94, 0.08) 0%, transparent 70%)"
            : "radial-gradient(circle, rgba(255, 93, 120, 0.08) 0%, transparent 70%)",
        }}
      />

      {/* Subtle retro cyber pixel grid overlay */}
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: isLight
            ? "linear-gradient(rgba(15, 23, 42, 0.45) 1px, transparent 1px), linear-gradient(90deg, rgba(15, 23, 42, 0.45) 1px, transparent 1px)"
            : "linear-gradient(rgba(94, 242, 182, 0.45) 1px, transparent 1px), linear-gradient(90deg, rgba(92, 200, 255, 0.45) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      {/* Optional CRT scanlines + vignette for full retro-cyberpunk feel */}
      {crtEnabled && !isLight && (
        <>
          <div className="cp-scanlines absolute inset-0" />
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 50%, transparent 48%, rgba(4, 9, 20, 0.58) 100%)",
            }}
          />
        </>
      )}

      {/* Subtle animated horizontal phosphor scan beam */}
      {crtEnabled && <div className="cp-sweep-beam absolute inset-x-0 h-28" />}
    </div>
  );
}
