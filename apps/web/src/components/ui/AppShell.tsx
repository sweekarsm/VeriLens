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
    document.documentElement.setAttribute("data-theme", lightMode ? "light" : "dark");
  }, [lightMode]);

  const profileLabel = health?.compute_profile ?? "lite";
  const profileTitle =
    profileLabel === "mock"
      ? "Running in fast test/demo mode (synthetic detector outputs)"
      : profileLabel === "standard"
      ? "Running full GPU ensemble mode"
      : "Running lightweight local CPU mode";

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="sticky top-0 z-40 border-b backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--vl-bg) 88%, transparent)",
          borderColor: "var(--vl-border)",
        }}
      >
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <span className="text-base">VeriLens</span>
              <span className="hidden sm:inline-block rounded border px-1.5 py-0.5 text-[10px] font-mono-tech uppercase tracking-wider text-zinc-400 border-zinc-800">
                Forensic Lab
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
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-zinc-800 text-zinc-100 border border-zinc-700"
                        : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"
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
              className="hidden sm:flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/70 px-3 py-1 text-xs font-mono-tech cursor-help"
            >
              <Activity className={`h-3 w-3 ${health?.status === "ok" ? "text-emerald-400" : "text-amber-400"}`} />
              <span className="text-zinc-400">MODE:</span>
              <span className="text-emerald-400 uppercase">{profileLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              data-testid="open-guide-button"
              className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-300 transition-colors"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">How to use</span>
            </button>

            <button
              type="button"
              onClick={() => setLightMode((v) => !v)}
              title="Toggle high-contrast light/dark theme"
              aria-label="Toggle theme"
              className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-800 text-zinc-400 hover:text-zinc-100 hover:border-zinc-700 transition-colors"
            >
              {lightMode ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">{children}</main>
      <QuickGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
