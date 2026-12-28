import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Batch Deepfake Scanner",
  description:
    "Upload up to 50 photos or video clips at once to detect AI-generated and manipulated media with CSV and JSON report exports.",
  alternates: { canonical: "/batch" },
};

export default function BatchLayout({ children }: { children: ReactNode }) {
  return children;
}
