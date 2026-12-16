"use client";

import { Route } from "lucide-react";
import Link from "next/link";

import { capsuleClassName } from "@/components/app/capsule";
import { SavedRouteRows } from "@/components/plan/saved-route-rows";
import { groupByCity } from "@/lib/routes/route-outline";
import type { SavedRouteSummary } from "@/lib/routes/saved-route";

import { SheetCloseButton } from "./sheet-close-button";

export type SavedRoutesPanelProps = {
  /** The routes on the map behind: all of them, or one city's. */
  routes: SavedRouteSummary[];
  /** The city they are limited to; null for every city. */
  city: { areaId: number; name: string } | null;
  openRouteId: string | null;
  onOpen: (routeId: string) => void;
  onDelete: (routeId: string) => void;
  onClose: () => void;
};

/** The routes kept to run later, drawn on the globe while this is open. */
export function SavedRoutesPanel({ routes, city, openRouteId, onOpen, onDelete, onClose }: SavedRoutesPanelProps) {
  const rows = { openRouteId, onOpen, onDelete };

  return (
    <section
      aria-label={city ? `Saved routes in ${city.name}` : "Saved routes"}
      className="glass-panel flex max-h-[55dvh] scroll-fade flex-col gap-4 overflow-y-auto rounded-[1.625rem] p-5 sm:max-h-[calc(100dvh-7rem)] sm:w-[23.4375rem]"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <h2 className="text-2xl font-bold tracking-tight">Saved routes</h2>
          {city ? <p className="truncate text-sm text-muted-foreground">{city.name}</p> : null}
        </div>
        <SheetCloseButton label="Close saved routes" onClick={onClose} />
      </header>

      {routes.length === 0 ? (
        <>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {city ? `No route saved in ${city.name} yet.` : "No route saved yet."} Plan one, save it, and find it here
            and on your iPhone, ready to run.
          </p>
          <Link href={city ? `/plan?city=${city.areaId}` : "/plan"} className={capsuleClassName()}>
            <Route className="size-5" aria-hidden="true" />
            Plan a route
          </Link>
        </>
      ) : city ? (
        <SavedRouteRows routes={routes} {...rows} />
      ) : (
        groupByCity(routes).map((group) => (
          <section key={group.areaId} aria-label={group.cityName} className="flex flex-col gap-2">
            <h3 className="truncate text-sm font-semibold text-muted-foreground">{group.cityName}</h3>
            <SavedRouteRows routes={group.routes} {...rows} />
          </section>
        ))
      )}

      {routes.length > 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          To run one, open Cityfil on your iPhone: it is under Saved routes.
        </p>
      ) : null}
    </section>
  );
}
