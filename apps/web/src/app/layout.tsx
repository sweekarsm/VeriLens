import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "./globals.css";
import { Providers } from "@/components/ui/Providers";
import { AppShell } from "@/components/ui/AppShell";

export const metadata: Metadata = {
  title: "VeriLens — Multimodal Deepfake & Synthetic Media Forensics",
  description:
    "Next-generation forensic workstation with C2PA provenance verification, calibrated ensembles, visual heatmaps, and dual-track video telemetry.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
