"use client";

import dynamic from "next/dynamic";

/**
 * The globe and its layers, loaded in the browser only. A map draws nothing before its library runs, and rendered on
 * the server it put MapLibre (3.7 MB of source) in the Worker, whose startup went past Cloudflare's CPU limit.
 * Next wants each call's options written out as an object.
 */
export const RunGlobe = dynamic(() => import("./run-globe").then((module) => module.RunGlobe), { ssr: false });
export const CoveredStreetsLayer = dynamic(
  () => import("./covered-streets-layer").then((module) => module.CoveredStreetsLayer),
  { ssr: false },
);
export const FlyToBounds = dynamic(() => import("./fly-to-bounds").then((module) => module.FlyToBounds), {
  ssr: false,
});
export const GlobeAutoRotate = dynamic(() => import("./globe-auto-rotate").then((module) => module.GlobeAutoRotate), {
  ssr: false,
});
export const PlannedRouteLayer = dynamic(
  () => import("./planned-route-layer").then((module) => module.PlannedRouteLayer),
  { ssr: false },
);
export const RunHeatmapLayer = dynamic(() => import("./run-heatmap-layer").then((module) => module.RunHeatmapLayer), {
  ssr: false,
});
export const RunTracesLayer = dynamic(() => import("./run-traces-layer").then((module) => module.RunTracesLayer), {
  ssr: false,
});
export const UncoveredStreetsLayer = dynamic(
  () => import("./uncovered-streets-layer").then((module) => module.UncoveredStreetsLayer),
  { ssr: false },
);
export const StartPointPicker = dynamic(
  () => import("./start-point-picker").then((module) => module.StartPointPicker),
  { ssr: false },
);
