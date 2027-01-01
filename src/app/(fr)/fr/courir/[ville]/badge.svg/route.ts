import { kilometres } from "@/components/city/city-copy";
import { cityBadgeSvg } from "@/lib/cities/city-badge";
import { loadCityFigures } from "@/server/cities/public-city-pages";

export const revalidate = 86400;

export async function generateStaticParams() {
  return [];
}

/** A badge clubs and blogs can embed, linking back to the city page (ADR 0040). */
export async function GET(_request: Request, { params }: RouteContext<"/fr/courir/[ville]/badge.svg">) {
  const page = await loadCityFigures((await params).ville);
  if (!page) return new Response("Not found", { status: 404 });
  const value = `${kilometres(page.city.streetLengthMeters)} km de rues`;
  return new Response(cityBadgeSvg({ label: page.city.name, value }), {
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=86400",
    },
  });
}
