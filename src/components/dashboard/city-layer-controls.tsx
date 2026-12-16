"use client";

import { Flag, Flame, Route } from "lucide-react";

import type { CityMapLayerFlags, CityMapLayerKey } from "@/lib/coverage/city-map-layers";
import { cn } from "@/lib/utils";

const LAYER_SPECS: readonly {
  key: CityMapLayerKey;
  label: string;
  showLabel: string;
  hideLabel: string;
  icon: typeof Flame;
  /** How the icon fills when the layer is on — route only fills its endpoint dots. */
  activeFill: "all" | "circles";
  activeClass: string;
}[] = [
  {
    key: "heatmap",
    label: "Heatmap",
    showLabel: "Show heatmap",
    hideLabel: "Hide heatmap",
    icon: Flame,
    activeFill: "all",
    activeClass: "bg-ember/15 text-ember can-hover:hover:bg-ember/25",
  },
  {
    key: "covered",
    label: "Covered",
    showLabel: "Show covered streets",
    hideLabel: "Hide covered streets",
    icon: Flag,
    activeFill: "all",
    activeClass: "bg-layer-covered/15 text-layer-covered can-hover:hover:bg-layer-covered/25",
  },
  {
    key: "remaining",
    label: "Remaining",
    showLabel: "Show remaining streets",
    hideLabel: "Hide remaining streets",
    icon: Route,
    activeFill: "circles",
    activeClass: "bg-layer-remaining/15 text-layer-remaining can-hover:hover:bg-layer-remaining/25",
  },
];

function activeIconClass(fill: "all" | "circles"): string {
  if (fill === "circles") return "[&_circle]:fill-current [&_path]:fill-none";
  return "fill-current";
}

export type CityLayerControlsProps = {
  layers: CityMapLayerFlags;
  onToggle: (key: CityMapLayerKey) => void;
  className?: string;
};

/** Global map-layer toggles: one glass capsule of pills, like the phone's map controls. */
export function CityLayerControls({ layers, onToggle, className }: CityLayerControlsProps) {
  return (
    <div
      className={cn("glass-panel flex items-center gap-1 rounded-full p-1", className)}
      role="group"
      aria-label="Map layers"
    >
      {LAYER_SPECS.map((spec) => {
        const active = layers[spec.key];
        const Icon = spec.icon;
        return (
          <button
            key={spec.key}
            type="button"
            aria-pressed={active}
            aria-label={active ? spec.hideLabel : spec.showLabel}
            onClick={() => onToggle(spec.key)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold transition-[color,background-color,scale] duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.96] sm:px-3.5 [&_svg]:size-4",
              active
                ? spec.activeClass
                : "text-muted-foreground can-hover:hover:bg-white/[0.08] can-hover:hover:text-foreground",
            )}
          >
            <Icon aria-hidden="true" className={cn(active && activeIconClass(spec.activeFill))} />
            <span className="max-sm:sr-only">{spec.label}</span>
          </button>
        );
      })}
    </div>
  );
}
