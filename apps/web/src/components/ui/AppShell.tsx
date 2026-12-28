"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Cpu,
  HelpCircle,
  History,
  Layers,
  Monitor,
  Moon,
  ScanSearch,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { fetchHealth } from "@/lib/api";
import { QuickGuideModal } from "./QuickGuideModal";
import { RetroCyberBackdrop } from "./RetroCyberBackdrop";

const NAV_LINKS = [
  { href: "/", label: "Scan", icon: ScanSearch },
  { href: "/history", label: "History", icon: History },
  { href: "/batch", label: "Batch", icon: Layers },
  { href: "/models", label: "Models", icon: Cpu },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [lightMode, setLightMode] = useState(false);
  const [crtFx, setCrtFx] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);

  const { data: health } = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    retry: 1,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    try {
      if (window.localStorage.getItem("verilens_theme") === "light") setLightMode(true);
      if (window.localStorage.getItem("verilens_crt_fx") === "0") setCrtFx(false);
    } catch {
      // ignore storage access issues
    }
  }, []);

  useEffect(() => {
    const theme = lightMode ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("verilens_theme", theme);
    } catch {
      // ignore storage access issues
    }
  }, [lightMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem("verilens_crt_fx", crtFx ? "1" : "0");
    } catch {
      // ignore storage access issues
    }
  }, [crtFx]);

  const profileLabel = (health?.compute_profile ?? "lite").toUpperCase();
  const isOnline = health?.status === "ok";

  return (
    <div className="relative min-h-screen flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:px-3 focus:py-2 focus:text-xs focus:font-mono-tech cp-btn-primary"
      >
        Skip to main content
      </a>

      <RetroCyberBackdrop crtEnabled={crtFx} />

      <header
        className="sticky top-0 z-40 border-b-2 backdrop-blur-md transition-colors"
        style={{
          backgroundColor: "var(--vl-header-bg)",
          borderColor: "var(--vl-border)",
        }}
      >
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-4 lg:gap-6">
            <Link href="/" className="flex items-center gap-2.5 group">
              <span
                className="flex h-9 w-9 items-center justify-center rounded-md border-2 transition-transform group-hover:scale-105"
                style={{
                  borderColor: "var(--cp-mint)",
                  backgroundColor: "rgba(94, 242, 182, 0.14)",
                  color: "var(--cp-mint)",
                  boxShadow: "0 0 14px rgba(94, 242, 182, 0.25)",
                }}
              >
                <ShieldCheck className="h-5 w-5" />
              </span>
              <span className="flex flex-col leading-none">
                <span className="font-pixel text-sm sm:text-base" style={{ color: "var(--vl-text)" }}>
                  VERILENS<span className="cp-cursor" style={{ color: "var(--cp-mint)" }}>_</span>
                </span>
                <span
                  className="text-[9px] font-mono-tech uppercase tracking-[0.2em] mt-1"
                  style={{ color: "var(--cp-cyan)" }}
                >
                  CYBER FORENSIC LAB
                </span>
              </span>
            </Link>

            <nav aria-label="Main navigation" className="flex items-center gap-1 sm:gap-1.5">
              {NAV_LINKS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold uppercase tracking-wide transition-all ${
                      active ? "vl-nav-active" : "vl-nav-idle"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Mini LED lab readout inspired by the reference 000000 counter */}
            <div
              title={`Engine status: ${isOnline ? "Online" : "Connecting"} · Profile: ${profileLabel}`}
              className="cp-led-box hidden lg:flex items-center gap-2 rounded-md px-2.5 py-1 text-[11px] font-mono-tech font-semibold cursor-help"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isOnline ? "bg-[#5ef2b6] shadow-[0_0_8px_#5ef2b6]" : "bg-[#ffb454]"
                }`}
              />
              <span>{isOnline ? "ONLINE" : "BOOT"}</span>
              <span className="opacity-50">|</span>
              <span>{profileLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setCrtFx((v) => !v)}
              title={crtFx ? "Turn off CRT scanlines" : "Turn on CRT scanlines"}
              aria-label="Toggle CRT scanlines"
              aria-pressed={crtFx}
              className={`vl-surface-subtle hidden sm:flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-mono-tech font-semibold uppercase transition-colors ${
                crtFx ? "border-[var(--cp-mint)]/60" : ""
              }`}
              style={{ color: crtFx ? "var(--cp-mint)" : "var(--vl-muted)" }}
            >
              <Monitor className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">CRT {crtFx ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              data-testid="open-guide-button"
              className="vl-surface-subtle flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide hover:border-[var(--cp-cyan)] transition-colors"
              style={{ color: "var(--vl-text-secondary)" }}
            >
              <HelpCircle className="h-3.5 w-3.5" style={{ color: "var(--cp-cyan)" }} />
              <span className="hidden sm:inline">Guide</span>
            </button>

            <button
              type="button"
              onClick={() => setLightMode((v) => !v)}
              title={lightMode ? "Switch to Night Lab (Dark)" : "Switch to Daylight Lab (Light)"}
              aria-label="Toggle color theme"
              className="vl-surface-subtle flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide hover:border-[var(--cp-amber)] transition-colors"
              style={{ color: "var(--vl-text-secondary)" }}
            >
              {lightMode ? (
                <>
                  <Moon className="h-3.5 w-3.5" style={{ color: "var(--cp-indigo)" }} />
                  <span className="hidden sm:inline">Night</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5" style={{ color: "var(--cp-amber)" }} />
                  <span className="hidden sm:inline">Day</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="relative z-10 mx-auto w-full max-w-[1440px] flex-1 px-4 py-7 sm:px-6"
      >
        {children}
      </main>

      <footer
        className="relative z-10 mt-10 border-t-2 backdrop-blur-md"
        style={{
          backgroundColor: "var(--vl-header-bg)",
          borderColor: "var(--vl-border)",
        }}
      >
        <div className="mx-auto flex max-w-[1440px] flex-col sm:flex-row items-center justify-between gap-3 px-4 py-5 sm:px-6 text-xs">
          <div className="flex items-center gap-2 font-mono-tech" style={{ color: "var(--vl-muted)" }}>
            <span className="font-pixel text-[11px]" style={{ color: "var(--cp-mint)" }}>
              VERILENS
            </span>
            <span>·</span>
            <span>AI &amp; Deepfake Media Verification Lab</span>
          </div>
          <nav aria-label="Footer navigation" className="flex items-center gap-4 font-mono-tech">
            <Link href="/" className="hover:underline" style={{ color: "var(--vl-text-secondary)" }}>
              Scan
            </Link>
            <Link href="/batch" className="hover:underline" style={{ color: "var(--vl-text-secondary)" }}>
              Batch
            </Link>
            <Link href="/history" className="hover:underline" style={{ color: "var(--vl-text-secondary)" }}>
              History
            </Link>
            <Link href="/models" className="hover:underline" style={{ color: "var(--vl-text-secondary)" }}>
              Models
            </Link>
          </nav>
        </div>
      </footer>

      <QuickGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
