import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Forensic Inspection Report",
  description:
    "Detailed AI vs Real media authenticity report with visual heatmaps, Error Level Analysis, 2D FFT spectrum, and calibrated detector scores.",
  robots: { index: false, follow: false },
};

export default function AnalysisLayout({ children }: { children: ReactNode }) {
  return children;
}
