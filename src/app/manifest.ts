import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cityfil",
    short_name: "Cityfil",
    description: "Every street you've run, on one map.",
    start_url: "/",
    display: "standalone",
    background_color: "#0c0e18",
    theme_color: "#0c0e18",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // The crown and road sit inside Android's safe circle, so the same files can be cropped to any shape.
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
