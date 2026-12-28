import { ImageResponse } from "next/og";

import { OgAppIcon } from "@/components/brand/og-brand";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 40,
        backgroundColor: "#0c0e18",
        backgroundImage: "radial-gradient(circle at 62% 32%, rgba(255,138,76,0.22), rgba(12,14,24,0) 55%)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
        <OgAppIcon size={132} />
        <div style={{ fontSize: 96, fontWeight: 600, color: "#f5f3ee", letterSpacing: -2 }}>Cityfil</div>
      </div>
      <div style={{ fontSize: 34, color: "#a9a6ad", letterSpacing: 2 }}>Every street you&apos;ve run, on one map</div>
    </div>,
    { ...size },
  );
}
