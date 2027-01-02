import { loadCityCentres } from "@/server/cities/public-city-pages";

// Read at request time (the build has no database); the list itself is cached for a day.
export const dynamic = "force-dynamic";

/** The centre of every city of the generator, asked only by a visitor looking for the nearest (ADR 0118). */
export async function GET() {
  return Response.json(await loadCityCentres(), {
    headers: {
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=86400",
      "X-Robots-Tag": "noindex",
    },
  });
}
