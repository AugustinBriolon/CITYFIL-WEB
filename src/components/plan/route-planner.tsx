"use client";

import { useCallback, useMemo, useState, useTransition } from "react";

import type { PlanRouteRequest, PlanRouteResult, SaveRouteResult } from "@/app/(en)/plan/actions";
import { BackLink } from "@/components/app/back-link";
import { CityfilLogo } from "@/components/brand/cityfil-logo";
import { FlyToBounds } from "@/components/globe/fly-to-bounds";
import { PlannedRouteLayer } from "@/components/globe/planned-route-layer";
import { RunGlobe } from "@/components/globe/run-globe";
import { StartPointPicker } from "@/components/globe/start-point-picker";
import { useCurrentPosition } from "@/hooks/use-current-position";
import { useMediaQuery } from "@/hooks/use-media-query";
import { nearestPlannableCity } from "@/lib/coverage/nearest-city";
import type { CityCoverage } from "@/lib/coverage/street-coverage";
import { PANEL_FRAMING } from "@/lib/map/fit-padding";
import { planFailureMessage } from "@/lib/routes/plan-failure-message";
import { routeBounds } from "@/lib/routes/route-draft";
import type { NewSavedRoute, SavedRouteSummary } from "@/lib/routes/saved-route";

import { PlanControls } from "./plan-controls";
import { SavedRouteList } from "./saved-route-list";

export type RoutePlannerProps = {
  cities: CityCoverage[];
  routes: SavedRouteSummary[];
  /** A city asked for in the address (from the globe); it wins over where the runner stands. */
  initialAreaId: number | null;
  planAction: (request: PlanRouteRequest) => Promise<PlanRouteResult>;
  saveAction: (route: NewSavedRoute) => Promise<SaveRouteResult>;
  deleteAction: (routeId: string) => Promise<void>;
};

const SAVE_FAILURES: Record<Exclude<SaveRouteResult, { status: "saved" }>["reason"], string> = {
  "signed-out": "Your session ended. Sign in again to save this route.",
  invalid: "This route could not be saved. Generate another one.",
  full: "You already keep as many routes as fit. Delete one to save this one.",
};

/** Plan a route on a large screen and keep it for the phone. Holds the state; the pieces only render. */
export function RoutePlanner({
  cities,
  routes,
  initialAreaId,
  planAction,
  saveAction,
  deleteAction,
}: RoutePlannerProps) {
  const firstReady = cities.find((city) => city.status === "ready") ?? cities[0] ?? null;
  /** The city the runner picked; until then, where they stand, else their first ready city. */
  const [chosenAreaId, setAreaId] = useState<number | null>(initialAreaId);
  const [distanceKm, setDistanceKm] = useState(8);
  const [loop, setLoop] = useState(true);
  const [start, setStart] = useState<[number, number] | null>(null);
  const [salt, setSalt] = useState(0);
  const [draft, setDraft] = useState<NewSavedRoute | null>(null);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"planning" | "saving" | null>(null);
  const [, startTransition] = useTransition();
  const position = useCurrentPosition(cities.length > 0 && initialAreaId == null);

  const nearAreaId = useMemo(
    () => (position ? (nearestPlannableCity(cities, position)?.areaId ?? null) : null),
    [cities, position],
  );
  const areaId = chosenAreaId ?? nearAreaId ?? firstReady?.areaId ?? null;

  const isWide = useMediaQuery("(min-width: 640px)");
  const city = cities.find((entry) => entry.areaId === areaId) ?? null;
  const focusBounds = draft ? routeBounds(draft.plan.streets) : start ? null : (city?.bounds ?? null);

  /** Any change to what was asked makes the drawn route stale: it goes, as on the phone. */
  const forget = useCallback(() => {
    setDraft(null);
    setSaved(false);
    setMessage(null);
  }, []);

  const pickStart = useCallback(
    (point: [number, number]) => {
      // Pin the city: a late answer from the browser must not swap it under a chosen start.
      setAreaId(areaId);
      setStart(point);
      forget();
    },
    [areaId, forget],
  );

  function generate() {
    if (areaId == null) return;
    setAreaId(areaId);
    const nextSalt = draft ? salt + 1 : salt;
    setSalt(nextSalt);
    setBusy("planning");
    setSaved(false);
    setMessage(null);
    startTransition(async () => {
      const request = {
        areaId,
        distanceKm,
        loop,
        salt: nextSalt,
        start: start ? { lng: start[0], lat: start[1] } : undefined,
      };
      const result = await planAction(request);
      setBusy(null);
      if (result.status === "ready") setDraft(result.draft);
      else setMessage(planFailureMessage(result.reason));
    });
  }

  function save() {
    if (!draft) return;
    setBusy("saving");
    startTransition(async () => {
      const result = await saveAction(draft);
      setBusy(null);
      if (result.status === "saved") setSaved(true);
      else setMessage(SAVE_FAILURES[result.reason]);
    });
  }

  return (
    <main className="starfield relative h-dvh overflow-hidden">
      <RunGlobe className="absolute inset-0" initialCenter={[2.35, 48.86]} initialZoom={4}>
        <PlannedRouteLayer streets={draft?.plan.streets ?? null} start={start} />
        <StartPointPicker onPick={pickStart} />
        {/* With a start chosen and no route yet, the camera stays where the runner clicked. */}
        <FlyToBounds bounds={focusBounds} padding={PANEL_FRAMING[isWide ? "wide" : "narrow"]} maxZoom={15} />
      </RunGlobe>

      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top,0px))]">
        <BackLink href="/globe" label="Your cities" className="pointer-events-auto" />
        <CityfilLogo className="pointer-events-auto ml-auto text-base" />
      </header>

      <div className="glass-panel absolute inset-x-3 bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] flex max-h-[62dvh] scroll-fade flex-col gap-8 overflow-y-auto rounded-[1.625rem] p-5 sm:inset-x-auto sm:top-20 sm:bottom-4 sm:left-4 sm:max-h-none sm:w-[23.4375rem]">
        {cities.length === 0 ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            No city yet. Sync your runs from Strava first, then come back to plan a route.
          </p>
        ) : (
          <PlanControls
            cities={cities}
            areaId={areaId}
            distanceKm={distanceKm}
            loop={loop}
            hasStart={start != null}
            draft={draft}
            busy={busy}
            message={message}
            saved={saved}
            nearAreaId={nearAreaId}
            onCityChange={(next) => {
              setAreaId(next);
              setStart(null);
              forget();
            }}
            onDistanceChange={(next) => {
              setDistanceKm(next);
              forget();
            }}
            onLoopChange={(next) => {
              setLoop(next);
              forget();
            }}
            onClearStart={() => {
              setStart(null);
              forget();
            }}
            onGenerate={generate}
            onSave={save}
          />
        )}
        <SavedRouteList routes={routes} onDelete={(routeId) => startTransition(() => deleteAction(routeId))} />
      </div>
    </main>
  );
}
