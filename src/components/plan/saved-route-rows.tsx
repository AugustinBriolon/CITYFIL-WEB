import { Trash2 } from "lucide-react";
import type { ReactNode } from "react";

import { formatRunDate } from "@/lib/format";
import { routeKilometers, routeMinutes } from "@/lib/routes/route-draft";
import { outlinePath } from "@/lib/routes/route-outline";
import type { SavedRouteSummary } from "@/lib/routes/saved-route";
import { cn } from "@/lib/utils";

const THUMBNAIL_SIZE = 56;

export type SavedRouteRowsProps = {
  routes: SavedRouteSummary[];
  onDelete: (routeId: string) => void;
  /** Shows one route alone on the map. Left out where there is no map to show it on: the rows are then plain. */
  onOpen?: (routeId: string) => void;
  openRouteId?: string | null;
};

/** Saved routes, each told by its shape: default names only differ by a few hundred metres. */
export function SavedRouteRows({ routes, onDelete, onOpen, openRouteId }: SavedRouteRowsProps) {
  return (
    <ul className="flex flex-col gap-2">
      {routes.map((route) => {
        const isOpen = route.id === openRouteId;
        return (
          <li
            key={route.id}
            className={cn(
              "flex items-center gap-1 rounded-[1.375rem] bg-white/[0.07] pr-3 transition-colors duration-150 ease-out",
              isOpen && "bg-route/20",
              onOpen && "can-hover:hover:bg-white/[0.11]",
            )}
          >
            <Opener name={route.name} isOpen={isOpen} onOpen={onOpen && (() => onOpen(route.id))}>
              <svg
                viewBox={`0 0 ${THUMBNAIL_SIZE} ${THUMBNAIL_SIZE}`}
                className="size-14 shrink-0 rounded-2xl bg-black/30 text-route"
                aria-hidden="true"
              >
                <path
                  d={outlinePath(route.outline, THUMBNAIL_SIZE, 9)}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span title={route.name} className="truncate font-semibold">
                  {route.name}
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {routeKilometers(route.pathMeters)} km · {routeMinutes(route.pathMeters)} min
                </span>
                <span className="text-sm text-muted-foreground">
                  {route.loop ? "Loop" : "One way"} · {formatRunDate(route.createdAt)}
                </span>
              </span>
            </Opener>
            <button
              type="button"
              onClick={() => onDelete(route.id)}
              aria-label={`Delete ${route.name}`}
              className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-200 ease-out outline-none hover:bg-white/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type OpenerProps = { name: string; isOpen: boolean; onOpen?: () => void; children: ReactNode };

function Opener({ name, isOpen, onOpen, children }: OpenerProps) {
  const layout = "flex min-w-0 flex-1 items-center gap-3 rounded-[1.375rem] p-3 text-left";
  if (!onOpen) return <div className={layout}>{children}</div>;
  return (
    <button
      type="button"
      aria-pressed={isOpen}
      aria-label={`Show ${name} on the map`}
      onClick={onOpen}
      className={cn(layout, "outline-none focus-visible:ring-2 focus-visible:ring-ring")}
    >
      {children}
    </button>
  );
}
