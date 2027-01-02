import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { departmentPath } from "@/components/city/city-copy";
import { ALL_CITIES, CityListPage } from "@/components/city/city-list-page";
import { isDepartmentIndexable } from "@/lib/cities/city-page-model";
import { departmentBySlug } from "@/lib/cities/departments";
import { listCityPages } from "@/server/cities/public-city-pages";

export const revalidate = 86400;

export async function generateStaticParams() {
  return [];
}

async function load(slug: string) {
  const department = departmentBySlug(slug);
  if (!department) return null;
  const cities = (await listCityPages()).filter((city) => city.indexable && city.department?.code === department.code);
  return cities.length > 0 ? { department, cities } : null;
}

export async function generateMetadata({
  params,
}: PageProps<"/fr/courir/departement/[departement]">): Promise<Metadata> {
  const loaded = await load((await params).departement);
  if (!loaded) return {};
  const { department, cities } = loaded;
  return {
    title: `${department.name} (${department.code}) : courir dans ${cities.length} villes · Cityfil`,
    description: `${department.name} (${department.code}) : les rues de ${cities.length} villes, ville par ville. Kilomètres de rues, parcs et parcours de 5, 10 et 15 km avec leur GPX.`,
    alternates: { canonical: departmentPath(department.slug) },
    robots: isDepartmentIndexable(cities.length) ? undefined : { index: false, follow: true },
  };
}

export default async function DepartmentPage({ params }: PageProps<"/fr/courir/departement/[departement]">) {
  const loaded = await load((await params).departement);
  if (!loaded) notFound();
  const { department, cities } = loaded;
  return (
    <CityListPage
      title={`${department.name} : courir ville par ville`}
      intro={`Département ${department.code} : ${cities.length} villes cartographiées par Cityfil. Pour chacune : ses kilomètres de rues, combien de sorties pour toutes les courir, et des parcours prêts à suivre.`}
      groups={[{ title: `Les villes (${department.code})`, cities }]}
      back={ALL_CITIES}
    />
  );
}
