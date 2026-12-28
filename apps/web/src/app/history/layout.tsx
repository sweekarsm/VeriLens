import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Scan History & Side-by-Side Comparison",
  description:
    "Browse past image and video deepfake inspections, filter by verdict tier, and compare any two media analyses side by side.",
  alternates: { canonical: "/history" },
};

export default function HistoryLayout({ children }: { children: ReactNode }) {
  return children;
}
