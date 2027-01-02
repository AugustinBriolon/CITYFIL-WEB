"use client";

import { useState } from "react";

import { PRESSABLE } from "@/components/app/prose";
import { distanceKm } from "@/lib/coverage/nearest-city";
import type { CityCentre } from "@/server/cities/public-city-pages";

const FIELD =
  "w-full rounded-xl border border-border bg-card/40 px-4 py-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** Past this the nearest city is no answer to "around me". */
const AROUND_KM = 30;

const readPosition = () =>
  new Promise<[number, number]>((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("No geolocation"));
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve([coords.longitude, coords.latitude]), reject, {
      enableHighAccuracy: false,
      maximumAge: 10 * 60_000,
      timeout: 10_000,
    });
  });

/** The centre nearest a position, or null when none is around. */
export function nearestCentre(centres: readonly CityCentre[], position: [number, number]): string | null {
  let best: { slug: string; km: number } | null = null;
  for (const [slug, longitude, latitude] of centres) {
    const km = distanceKm(position, [longitude, latitude]);
    if (km <= AROUND_KM && (!best || km < best.km)) best = { slug, km };
  }
  return best?.slug ?? null;
}

/**
 * The generator's city: a plain select, which a button sets to the city nearest the visitor. The centres come to the
 * browser and are compared there: the visitor's position is never sent anywhere.
 */
export function CityField({ cities, centresHref }: { cities: { slug: string; name: string }[]; centresHref: string }) {
  const [slug, setSlug] = useState("");
  const [message, setMessage] = useState("");

  async function findNearest() {
    setMessage("Recherche de la ville la plus proche…");
    try {
      const position = await readPosition();
      const response = await fetch(centresHref);
      if (!response.ok) throw new Error(`Centres answered ${response.status}`);
      const nearest = nearestCentre((await response.json()) as CityCentre[], position);
      const city = cities.find((candidate) => candidate.slug === nearest);
      if (!city)
        return setMessage(`Aucune ville cartographiée à moins de ${AROUND_KM}\u00a0km. Choisis-en une dans la liste.`);
      setSlug(city.slug);
      setMessage(`Ville la plus proche\u00a0: ${city.name}.`);
    } catch {
      setMessage("Position indisponible. Choisis ta ville dans la liste.");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="ville" className="text-sm font-semibold">
        Ville
      </label>
      <select
        id="ville"
        name="ville"
        required
        value={slug}
        onChange={(event) => setSlug(event.target.value)}
        className={FIELD}
      >
        <option value="" disabled>
          Choisis une ville
        </option>
        {cities.map((city) => (
          <option key={city.slug} value={city.slug}>
            {city.name}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => void findNearest()}
        className={`self-start rounded-full border border-border px-4 py-2 text-sm font-semibold outline-none hover:border-ember focus-visible:ring-2 focus-visible:ring-ring ${PRESSABLE}`}
      >
        Autour de moi
      </button>
      <p role="status" className="min-h-4 text-xs text-muted-foreground">
        {message || "Ta position reste dans ton navigateur."}
      </p>
    </div>
  );
}
