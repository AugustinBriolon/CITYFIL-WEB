"use client";

import type { FeatureCollection } from "geojson";
import type { GeoJSONSource } from "maplibre-gl";
import { useEffect, useId } from "react";

import { useMap } from "@/components/ui/map";
import { globePalette } from "./globe-palette";

export type PlannedRouteLayerProps = {
  /** The route to draw, or several; null clears them. */
  streets: FeatureCollection | null;
  /** Where the runner asked to start, as [lng, lat]. */
  start?: [number, number] | null;
};

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
// The phone's route: a dark blue casing under a bright blue line.
const CASING = "#00388c";

/** A planned route in the phone's blue, over the streets, with the chosen start as a dot. */
export function PlannedRouteLayer({ streets, start = null }: PlannedRouteLayerProps) {
  const { map, isLoaded } = useMap();
  const id = useId();
  const routeSource = `planned-route-${id}`;
  const startSource = `planned-start-${id}`;

  useEffect(() => {
    if (!map || !isLoaded) return;
    const layout = { "line-cap": "round", "line-join": "round" } as const;

    map.addSource(routeSource, { type: "geojson", data: EMPTY });
    map.addSource(startSource, { type: "geojson", data: EMPTY });
    map.addLayer({
      id: `${routeSource}-casing`,
      type: "line",
      source: routeSource,
      layout,
      paint: { "line-color": CASING, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 4, 17, 10] },
    });
    map.addLayer({
      id: `${routeSource}-line`,
      type: "line",
      source: routeSource,
      layout,
      paint: { "line-color": globePalette.route, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2, 17, 6] },
    });
    map.addLayer({
      id: `${startSource}-dot`,
      type: "circle",
      source: startSource,
      paint: {
        "circle-radius": 7,
        "circle-color": "#34c759",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2.5,
      },
    });

    return () => {
      for (const layer of [`${startSource}-dot`, `${routeSource}-line`, `${routeSource}-casing`]) {
        if (map.getLayer(layer)) map.removeLayer(layer);
      }
      for (const source of [routeSource, startSource]) if (map.getSource(source)) map.removeSource(source);
    };
    // Layers are created once per map load; data is pushed by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, isLoaded]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    map.getSource<GeoJSONSource>(routeSource)?.setData(streets ?? EMPTY);
  }, [map, isLoaded, routeSource, streets]);

  useEffect(() => {
    if (!map || !isLoaded) return;
    const data = start
      ? { type: "Feature" as const, properties: {}, geometry: { type: "Point" as const, coordinates: start } }
      : EMPTY;
    map.getSource<GeoJSONSource>(startSource)?.setData(data);
  }, [map, isLoaded, startSource, start]);

  return null;
}
