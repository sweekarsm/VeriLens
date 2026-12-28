import type { Metadata, Viewport } from "next";
import "@fontsource/silkscreen/400.css";
import "@fontsource/silkscreen/700.css";
import "@fontsource/chakra-petch/400.css";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "./globals.css";
import { Providers } from "@/components/ui/Providers";
import { AppShell } from "@/components/ui/AppShell";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#091326" },
    { media: "(prefers-color-scheme: light)", color: "#eaf2fb" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "VeriLens — Free AI & Deepfake Photo/Video Detector",
    template: "%s | VeriLens",
  },
  description:
    "Check instantly whether any photo or video is real or AI-generated. VeriLens combines C2PA camera credentials, multi-model deepfake detection, visual heatmaps, Error Level Analysis, and frame-by-frame video forensics.",
  keywords: [
    "AI image detector",
    "deepfake detector",
    "fake photo checker",
    "AI video detector",
    "synthetic media forensics",
    "C2PA content credentials",
    "error level analysis",
    "VeriLens",
  ],
  authors: [{ name: "VeriLens Lab" }],
  creator: "VeriLens Lab",
  publisher: "VeriLens Lab",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: "VeriLens",
    title: "VeriLens — Retro Cyber AI & Deepfake Detector",
    description:
      "Spot AI-generated photos, face swaps, and edited videos in seconds with heatmaps, camera verification, and clear Real vs AI verdicts.",
    images: [
      {
        url: "/images/retro-cyber-lab.jpg",
        width: 1280,
        height: 720,
        alt: "VeriLens Retro Cyberpunk Media Forensics Laboratory",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "VeriLens — AI & Deepfake Media Detector",
    description:
      "Upload a photo or video to get an instant Real vs AI verdict with visual heatmaps and C2PA provenance checks.",
    images: ["/images/retro-cyber-lab.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

const WEB_APP_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "VeriLens",
  url: SITE_URL,
  applicationCategory: "SecurityApplication",
  operatingSystem: "Any",
  description:
    "Multimodal deepfake and synthetic media forensics platform with C2PA provenance checks, calibrated ensemble scoring, heatmaps, ELA, 2D FFT, and dual-track video analysis.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(WEB_APP_JSON_LD) }}
        />
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
