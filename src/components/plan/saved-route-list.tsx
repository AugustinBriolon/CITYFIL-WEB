import type { SavedRouteSummary } from "@/lib/routes/saved-route";

import { SavedRouteRows } from "./saved-route-rows";

export type SavedRouteListProps = {
  routes: SavedRouteSummary[];
  onDelete: (routeId: string) => void;
};

/** The routes kept on the runner's profile: the same list the phone shows. */
export function SavedRouteList({ routes, onDelete }: SavedRouteListProps) {
  return (
    <section aria-labelledby="saved-routes" className="flex flex-col gap-3">
      <h2 id="saved-routes" className="text-lg font-semibold tracking-tight">
        Saved routes
      </h2>
      {routes.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Nothing saved yet. A route you save here shows up in Cityfil on your iPhone, ready to run.
        </p>
      ) : (
        <>
          <SavedRouteRows routes={routes} onDelete={onDelete} />
          <p className="text-sm leading-relaxed text-muted-foreground">
            Open Cityfil on your iPhone: these routes are under Saved routes, ready to run.
          </p>
        </>
      )}
    </section>
  );
}
