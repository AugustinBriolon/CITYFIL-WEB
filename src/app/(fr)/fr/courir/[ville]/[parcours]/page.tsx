import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { routeCopy, routePath } from "@/components/city/route-copy";
import { RoutePage } from "@/components/city/route-page";
import { parseRouteSegment } from "@/lib/cities/city-routes";
import { appUrl } from "@/lib/hosts/host-routing";
import { loadCityRoutePage } from "@/server/cities/public-city-pages";

// A week, as the loop it shows (ROUTE_REVALIDATE_SECONDS, ADR 0056): segment config must be a literal.
export const revalidate = 604800;

export async function generateStaticParams() {
  return [];
}

async function load(params: PageProps<"/fr/courir/[ville]/[parcours]">["params"]) {
  const { ville, parcours } = await params;
  const kilometres = parseRouteSegment(parcours);
  return kilometres ? loadCityRoutePage(ville, kilometres) : null;
}

export async function generateMetadata({ params }: PageProps<"/fr/courir/[ville]/[parcours]">): Promise<Metadata> {
  const data = await load(params);
  if (!data) return {};
  const copy = routeCopy(data);
  return {
    title: copy.metaTitle,
    description: copy.metaDescription,
    alternates: { canonical: routePath(data.city.slug, data.kilometres) },
    openGraph: { title: copy.title, description: copy.metaDescription, locale: "fr_FR", type: "website" },
    twitter: { title: copy.title, description: copy.metaDescription },
    robots: data.city.indexable ? undefined : { index: false, follow: true },
  };
}

export default async function CityRouteRoute({ params }: PageProps<"/fr/courir/[ville]/[parcours]">) {
  const data = await load(params);
  if (!data) notFound();
  return <RoutePage data={data} webAppHref={appUrl("/plan", process.env.APP_HOST)} />;
}
