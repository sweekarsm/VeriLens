"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Cpu,
  HelpCircle,
  History,
  Layers,
  Moon,
  ScanSearch,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { fetchHealth } from "@/lib/api";
import { AmbientParticleSphere } from "./AmbientParticleSphere";
import { QuickGuideModal } from "./QuickGuideModal";

const NAV_LINKS = [
  { href: "/", label: "Check Media", icon: ScanSearch },
  { href: "/history", label: "History", icon: History },
  { href: "/batch", label: "Batch", icon: Layers },
  { href: "/models", label: "Detectors", icon: Cpu },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [lightMode, setLightMode] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const { data: health } = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    retry: 1,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("verilens_theme");
      if (saved === "light") setLightMode(true);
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

  const profileLabel = health?.compute_profile ?? "lite";
  const profileTitle =
    profileLabel === "mock"
      ? "Running in fast test/demo mode"
      : profileLabel === "standard"
      ? "Running full GPU ensemble mode"
      : "Running lightweight local mode";

  return (
    <div className="relative min-h-screen flex flex-col">
      <AmbientParticleSphere />

      <header
        className="sticky top-0 z-40 border-b backdrop-blur-xl transition-colors"
        style={{
          backgroundColor: "var(--vl-header-bg)",
          borderColor: "var(--vl-border)",
        }}
      >
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-5">
            <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 via-indigo-500 to-fuchsia-500 text-white shadow-md shadow-indigo-500/25">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <span className="text-base" style={{ color: "var(--vl-text)" }}>
                VeriLens
              </span>
              <span className="hidden sm:inline-block rounded-full border border-indigo-400/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-mono-tech uppercase tracking-wider text-indigo-400">
                Studio
              </span>
            </Link>

            <nav className="flex items-center gap-1">
              {NAV_LINKS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                      active ? "vl-nav-active shadow-sm" : "vl-nav-idle"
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
            <div
              title={profileTitle}
              className="vl-surface-subtle hidden sm:flex items-center gap-2 rounded-full px-3 py-1 text-xs font-mono-tech cursor-help"
            >
              <Activity
                className={`h-3 w-3 ${
                  health?.status === "ok" ? "text-emerald-500" : "text-amber-500"
                }`}
              />
              <span style={{ color: "var(--vl-muted)" }}>READY</span>
              <span className="text-sky-500 uppercase font-semibold">{profileLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              data-testid="open-guide-button"
              className="vl-surface-subtle flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:border-indigo-400/50 transition-colors"
              style={{ color: "var(--vl-text-secondary)" }}
            >
              <HelpCircle className="h-3.5 w-3.5 text-indigo-400" />
              <span className="hidden sm:inline">How to use</span>
            </button>

            <button
              type="button"
              onClick={() => setLightMode((v) => !v)}
              title={lightMode ? "Switch to Dark Mode" : "Switch to Light Mode"}
              aria-label="Toggle theme"
              className="vl-surface-subtle flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:border-indigo-400/50 transition-colors"
              style={{ color: "var(--vl-text-secondary)" }}
            >
              {lightMode ? (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
      <QuickGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
