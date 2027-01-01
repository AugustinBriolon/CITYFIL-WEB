import type { CityPlace } from "@/lib/cities/city-places";
import type { OverpassClient } from "@/server/osm/overpass-client";
import type { AreaStreet, TileBox } from "@/server/repositories/area-repository";
import type { CityPlaceRepository } from "@/server/repositories/city-place-repository";

type Dependencies = {
  cityPlaces: Pick<CityPlaceRepository, "archivedBox" | "measureArchived">;
  overpass: Pick<OverpassClient, "fetchPlaces" | "fetchStreetsInBox">;
};

/** Whether a street's own box meets the city's: the cells it comes from reach well past the city. */
function reaches({ coordinates }: AreaStreet, { west, south, east, north }: TileBox) {
  const longitudes = coordinates.map(([longitude]) => longitude!);
  const latitudes = coordinates.map(([, latitude]) => latitude!);
  return (
    Math.max(...longitudes) >= west &&
    Math.min(...longitudes) <= east &&
    Math.max(...latitudes) >= south &&
    Math.min(...latitudes) <= north
  );
}

/**
 * Parks and watersides of a city whose streets left the database (ADR 0117): they are measured on its streets, read
 * again from the bucket's cells for the time of the measure. Null when the city is not archived.
 */
export function createArchivedPlaceService({ cityPlaces, overpass }: Dependencies) {
  return {
    async measure(areaId: number, { write }: { write: boolean }): Promise<CityPlace[] | null> {
      const box = await cityPlaces.archivedBox(areaId);
      if (!box) return null;
      const streets = (await overpass.fetchStreetsInBox(box)).filter((street) => reaches(street, box));
      // Measured on no street, every park would be 0 m long: the very fault this repairs.
      if (streets.length === 0) throw new Error(`No street found for archived city ${areaId}`);
      return cityPlaces.measureArchived(areaId, await overpass.fetchPlaces(areaId), streets, { write });
    },
  };
}
