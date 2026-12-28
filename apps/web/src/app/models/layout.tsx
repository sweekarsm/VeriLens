import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Detector Models & Calibration Console",
  description:
    "Inspect VeriLens AI forensic detector health, AUROC/ECE calibration metrics, thresholds, and ensemble fusion modes.",
  alternates: { canonical: "/models" },
};

export default function ModelsLayout({ children }: { children: ReactNode }) {
  return children;
}
