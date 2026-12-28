import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VeriLens — Retro Cyber Deepfake & AI Media Detector",
    short_name: "VeriLens",
    description:
      "Check if a photo or video is real or AI-generated using C2PA provenance verification, calibrated neural detectors, heatmaps, and dual-track video analysis.",
    start_url: "/",
    display: "standalone",
    background_color: "#091326",
    theme_color: "#5ef2b6",
    icons: [
      {
        src: "/images/retro-cyber-lab.jpg",
        sizes: "1280x720",
        type: "image/jpeg",
      },
    ],
  };
}
